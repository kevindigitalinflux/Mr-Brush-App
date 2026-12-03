-- Apply the core schema before releasing the app that selects purged_at.
begin;

alter table public.evidence_files add column purged_at timestamptz;
grant select (purged_at) on public.evidence_files to authenticated;

create table public.storage_purge_settings (
  id boolean primary key default true check (id),
  enabled boolean not null default false,
  retention_days int not null default 90 check (retention_days between 1 and 3650),
  max_files_per_run int not null default 400 check (max_files_per_run > 0)
);
insert into public.storage_purge_settings default values;

create table public.storage_purge_log (
  id uuid primary key default gen_random_uuid(),
  run_at timestamptz not null default now(),
  mode text not null check (mode in ('orphans', 'retention', 'invalid')),
  dry_run boolean not null,
  days int,
  files int not null default 0,
  bytes bigint not null default 0,
  errors jsonb not null default '[]',
  status text not null default 'started'
    check (status in ('started', 'deleting', 'succeeded', 'failed', 'needs_review')),
  manifest_hash text,
  pending jsonb not null default '[]',
  removed jsonb not null default '[]'
);
-- One destructive run at a time. An uncertain batch blocks further deletes.
create unique index storage_purge_one_active_run on public.storage_purge_log ((true))
  where status in ('deleting', 'needs_review');

alter table public.storage_purge_log enable row level security;
alter table public.storage_purge_settings enable row level security;
revoke all on public.storage_purge_log, public.storage_purge_settings from public, anon, authenticated, service_role;
grant select, insert, update on public.storage_purge_log to service_role;
grant select on public.storage_purge_settings to service_role;

-- Use the bucket in the public URL. Some historic video rows stored the full URL
-- in storage_path. Raw paths still protect objects from orphan deletion.
create function public.purge_evidence_key(object_url text)
returns text language sql immutable
set search_path = ''
as $$
  select substring(split_part(object_url, '?', 1)
    from '^https?://[^/]+/storage/v1/object/public/(evidence-(?:photos|videos)/.+)$');
$$;

create function public.purge_candidates(mode text, days int)
returns table (bucket text, path text, bytes bigint, created_at timestamptz, object_id uuid, updated_at timestamptz)
language plpgsql stable security definer
set search_path = ''
as $$
begin
  if mode is null or mode not in ('orphans', 'retention') or days is null or days not between 1 and 3650 then
    raise exception 'Invalid purge mode or days' using errcode = '22023';
  end if;

  return query
  with refs as materialized (
    select e.storage_path, coalesce(public.purge_evidence_key(e.public_url),
                                   public.purge_evidence_key(e.storage_path)) as object_key,
           e.purged_at,
           greatest(l.submitted_at, l.created_at) as evidence_at,
           l.status,
           j.facility_id,
           exists (
             select 1 from public.complaints c
             cross join lateral (
               select nullif(to_jsonb(c)->>'job_zone_id', '') as zone_id
             ) link
             where link.zone_id = l.job_zone_id::text
                or (link.zone_id is null and c.facility_id = j.facility_id)
           ) as has_complaint
    from public.evidence_files e
    left join public.cleaning_logs l on l.id = e.cleaning_log_id
    left join public.jobs j on j.id = l.job_id
  )
  select o.bucket_id::text, o.name, (o.metadata->>'size')::bigint, o.created_at, o.id, o.updated_at
  from storage.objects o
  cross join lateral (select o.bucket_id || '/' || o.name as key) target
  cross join lateral (
    select count(*) as references_count,
           bool_and(r.object_key = target.key and r.purged_at is null
             and r.evidence_at is not null and r.evidence_at < now() - make_interval(days => days)
             and r.facility_id is not null and not r.has_complaint
             and r.status is not null and r.status not in ('reclean_requested', 'needs_attention')
             and r.object_key is not null) as all_retained_past_cutoff
    from refs r
    where r.object_key = target.key or r.storage_path = o.name
  ) linked
  where o.bucket_id in ('evidence-photos', 'evidence-videos')
    and o.name is not null
    and (
      (mode = 'orphans' and linked.references_count = 0
        -- WF-5 can write the evidence row after the upload. Ignore recent uploads and retries.
        and greatest(o.created_at, o.updated_at) < now() - interval '24 hours')
      or (mode = 'retention' and linked.all_retained_past_cutoff
        and greatest(o.created_at, o.updated_at) < now() - make_interval(days => days))
    );
end;
$$;

-- A scalar manifest bypasses the Data API's row limit. The Edge Function refuses
-- the whole destructive run above its configured cap.
create function public.purge_manifest(mode text, days int, keys text[] default null)
returns jsonb language sql stable
set search_path = ''
as $$
  select coalesce(jsonb_agg(to_jsonb(c) order by c.bucket, c.path), '[]'::jsonb)
  from public.purge_candidates(mode, days) c
  where keys is null or (c.bucket || '/' || c.path) = any(keys);
$$;

-- Called only for bucket-qualified keys confirmed by the Storage API.
create function public.purge_mark_done(paths text[])
returns text[] language sql security definer
set search_path = ''
as $$
  with marked as (
    update public.evidence_files e
       set purged_at = now()
     where e.purged_at is null
       and coalesce(public.purge_evidence_key(e.public_url),
                    public.purge_evidence_key(e.storage_path)) = any(paths)
       and not exists (
         select 1 from storage.objects o
         where o.bucket_id || '/' || o.name =
           coalesce(public.purge_evidence_key(e.public_url), public.purge_evidence_key(e.storage_path))
       )
     returning coalesce(public.purge_evidence_key(e.public_url), public.purge_evidence_key(e.storage_path)) as key
  )
  select coalesce(array_agg(distinct key), '{}'::text[]) from marked;
$$;

create function public.purge_secret()
returns text language sql stable security definer
set search_path = ''
as $$
  select decrypted_secret from vault.decrypted_secrets where name = 'purge_secret';
$$;

revoke all on function public.purge_evidence_key(text), public.purge_candidates(text, int),
  public.purge_manifest(text, int, text[]), public.purge_mark_done(text[]), public.purge_secret()
  from public, anon, authenticated;
grant execute on function public.purge_candidates(text, int), public.purge_manifest(text, int, text[]),
  public.purge_mark_done(text[]), public.purge_secret() to service_role;

commit;

-- APPLY LAST. Run this transaction separately after the function is deployed.
-- Creating the schedule leaves enabled=false. The schedule also waits for a
-- successful real orphan run. The project URL is public configuration.
/*
begin;
create extension if not exists pg_cron;
create extension if not exists pg_net;

do $setup$
begin
  if coalesce(current_setting('cron.timezone', true), 'GMT') not in ('GMT', 'UTC', 'Etc/UTC', 'Etc/GMT') then
    raise exception 'Storage purge scheduling expects UTC pg_cron';
  end if;
  if not exists (select 1 from vault.secrets where name = 'purge_secret') then
    perform vault.create_secret(gen_random_uuid()::text, 'purge_secret', 'Evidence storage purge function authentication');
  end if;
end;
$setup$;

-- Test both possible UTC slots; only the 03:30 London slot dispatches.
select cron.schedule('storage-purge-weekly', '30 2,3 * * 0', $job$
  select net.http_post(
    url := 'https://bstohwxzufebufbybxtd.supabase.co/functions/v1/purge-storage',
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-purge-secret', public.purge_secret()),
    body := '{"mode":"retention","dry_run":false,"confirm":true}'::jsonb,
    timeout_milliseconds := 120000
  )
  where (now() at time zone 'Europe/London')::time >= time '03:30'
    and (now() at time zone 'Europe/London')::time < time '04:00'
    and (select enabled from public.storage_purge_settings)
    and exists (
      select 1 from public.storage_purge_log
      where mode = 'orphans' and not dry_run and status = 'succeeded'
    );
$job$);
commit;
*/

-- Manual dry run, after the apply-last section. Review the response in the
-- dashboard, not in chat. Change the body to explicitly confirm a real run
-- only after approval and after enabling the settings row.
/*
select net.http_post(
  url := 'https://bstohwxzufebufbybxtd.supabase.co/functions/v1/purge-storage',
  headers := jsonb_build_object('Content-Type', 'application/json', 'x-purge-secret', public.purge_secret()),
  body := '{"mode":"orphans"}'::jsonb,
  timeout_milliseconds := 120000
) as request_id;
-- After pg_net returns a result, inspect status_code and content for that
-- request id in net._http_response. Use mode "retention" for a retention preview.
*/

-- ROLLBACK. First stop the job and disable deletion. Keep the markers and audit
-- after any real deletion. SQL rollback cannot restore deleted objects.
/*
begin;
update public.storage_purge_settings set enabled = false;
do $rollback$
begin
  if to_regclass('cron.job') is not null then
    perform cron.unschedule(jobid) from cron.job where jobname = 'storage-purge-weekly';
  end if;
end;
$rollback$;
delete from vault.secrets where name = 'purge_secret';
commit;
*/

-- Full schema rollback, only after reverting the app and exporting the audit
-- and markers if any deletion occurred. Shared extensions remain installed.
/*
begin;
drop function public.purge_manifest(text, int, text[]);
drop function public.purge_candidates(text, int);
drop function public.purge_mark_done(text[]);
drop function public.purge_evidence_key(text);
drop function public.purge_secret();
drop table public.storage_purge_settings, public.storage_purge_log;
alter table public.evidence_files drop column purged_at;
commit;
*/
