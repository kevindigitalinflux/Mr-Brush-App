-- Structure only. Claude applies after trial and configures Vault and the allow-list.
begin;
set local search_path = '';

create table public.notification_settings (
  singleton boolean primary key default true check (singleton),
  test_mode boolean not null default true,
  test_allow_list uuid[] not null default '{}',
  quiet_start time not null default '22:00',
  quiet_end time not null default '06:00',
  extra_recipient_ids uuid[] not null default '{}',
  health_viewer_id uuid references public.profiles(id) on delete set null,
  last_tick_at timestamptz
);
insert into public.notification_settings default values;

create table public.notification_queue (
  id uuid primary key default gen_random_uuid(),
  kind text not null check (kind in ('complaint', 'reclean', 'evening', 'payroll')),
  recipient_id uuid not null references public.profiles(id) on delete cascade,
  channel text not null default 'push' check (channel in ('push', 'email')),
  params jsonb not null check (jsonb_typeof(params) = 'object'),
  send_after timestamptz not null,
  dedupe_key text not null unique,
  status text not null check (status in ('pending', 'sending', 'sent', 'failed', 'dropped')),
  attempts int not null default 0 check (attempts between 0 and 3),
  last_error text,
  created_at timestamptz not null default now(),
  sent_at timestamptz,
  finished_at timestamptz,
  claim_token uuid,
  claimed_at timestamptz,
  bell_written boolean not null default false,
  url text not null check (url in ('/supervisor/issues', '/supervisor/pay-records', '/cleaner/notifications', '/cleaner/home'))
);
create index notification_queue_due on public.notification_queue(send_after, id) where status = 'pending';
create index notification_queue_terminal on public.notification_queue(finished_at)
  where status in ('sent', 'dropped', 'failed');
create index notification_queue_recipient on public.notification_queue(recipient_id);

-- Preserve the exact legacy RPC for rollback. No API role can read its definition here.
create table public.notification_stage2_rollback (legacy_definition text not null);
alter table public.notification_stage2_rollback enable row level security;
alter table public.notification_settings enable row level security;
alter table public.notification_queue enable row level security;
revoke all on public.notification_settings, public.notification_queue, public.notification_stage2_rollback
  from public, anon, authenticated, service_role;

-- Equal start/end disables quiet hours. Convert the local end back to a real instant only once.
create function public.notification_send_after(p_when timestamptz, p_start time, p_end time)
returns timestamptz language sql stable set search_path = ''
as $$
  with local_clock as (select p_when at time zone 'Europe/London' as local_at)
  select case
    when p_start < p_end and local_at::time >= p_start and local_at::time < p_end
      then (local_at::date + p_end) at time zone 'Europe/London'
    when p_start > p_end and (local_at::time >= p_start or local_at::time < p_end)
      then ((local_at::date + (local_at::time >= p_start)::int) + p_end) at time zone 'Europe/London'
    else p_when
  end
  from local_clock;
$$;

create function public.enqueue_notification(
  p_kind text, p_recipient uuid, p_params jsonb, p_key text, p_url text, p_when timestamptz
) returns uuid language plpgsql security definer set search_path = ''
as $$
declare
  settings public.notification_settings%rowtype;
  blocked boolean;
  pending_id uuid;
begin
  select * into strict settings from public.notification_settings;
  blocked := settings.test_mode and not coalesce(p_recipient = any(settings.test_allow_list), false);
  insert into public.notification_queue(kind, recipient_id, params, send_after, dedupe_key, status, last_error, finished_at, url)
  values (p_kind, p_recipient, p_params, public.notification_send_after(p_when, settings.quiet_start, settings.quiet_end),
    p_key, case when blocked then 'dropped' else 'pending' end,
    case when blocked then 'test_mode' end, case when blocked then p_when end, p_url)
  on conflict (dedupe_key) do nothing
  returning id into pending_id;
  return case when not blocked then pending_id end;
end;
$$;

create function public.enqueue_filed_complaint() returns trigger
language plpgsql security definer set search_path = ''
as $$
declare
  recipient record;
  queue_id uuid;
  facility_name text;
  subject text := left(new.title, 80);
  headline text;
  body text;
begin
  -- A notification fault must never stop a complaint from being filed.
  begin
  select f.name into strict facility_name from public.facilities f
  where f.id = new.facility_id and f.company_id = new.company_id;

  for recipient in
    select p.id, p.language_preference from public.profiles p
    cross join public.notification_settings s
    where p.role = 'supervisor' and p.is_active and p.company_id = new.company_id
      and (p.id = any(s.extra_recipient_ids) or exists (
        select 1 from public.supervisor_facilities sf where sf.profile_id = p.id and sf.facility_id = new.facility_id
      ))
  loop
    queue_id := public.enqueue_notification('complaint', recipient.id,
      jsonb_build_object('complaint_id', new.id, 'facility', facility_name, 'title', subject),
      'complaint:' || new.id || ':' || recipient.id, '/supervisor/issues', statement_timestamp());
    if queue_id is not null then
      headline := case recipient.language_preference
        when 'es' then 'Nueva queja: ' when 'pt' then 'Nova reclamação: ' else 'New complaint: ' end || subject;
      body := case recipient.language_preference
        when 'es' then 'Nueva queja en ' when 'pt' then 'Nova reclamação em ' else 'New complaint at ' end
        || facility_name || ': ' || subject;
      insert into public.notifications(user_id, title, message, is_read, metadata)
      values (recipient.id, headline, body, false,
        jsonb_build_object('type', 'complaint', 'url', '/supervisor/issues', 'complaint_id', new.id));
      update public.notification_queue set bell_written = true where id = queue_id;
    end if;
  end loop;
  exception when others then
    raise warning 'complaint notification not queued: %', sqlerrm;
  end;
  return new;
end;
$$;

create function public.enqueue_reclean_notification() returns trigger
language plpgsql security definer set search_path = ''
as $$
declare
  event_at timestamptz := coalesce(
    nullif(to_jsonb(new)->>'updated_at', to_jsonb(old)->>'updated_at')::timestamptz, clock_timestamp());
begin
  begin
  -- Invalidate an earlier held reclean if the same log is requested again.
  update public.notification_queue
  set status = 'dropped', last_error = 'superseded_reclean', finished_at = event_at
  where kind = 'reclean' and recipient_id = new.cleaner_id and status in ('pending', 'sending')
    and params->>'log_id' = new.id::text;

  perform public.enqueue_notification('reclean', p.id,
    jsonb_build_object('log_id', new.id, 'zone', coalesce(z.zone_name, ''),
      'facility', f.name, 'event_at', event_at),
    'reclean:' || new.id || ':' || extract(epoch from event_at), '/cleaner/notifications', event_at)
  from public.profiles p
  join public.jobs j on j.id = new.job_id and j.company_id = p.company_id
  join public.facilities f on f.id = j.facility_id
  left join public.job_zones z on z.id = new.job_zone_id
  where p.id = new.cleaner_id and p.role = 'cleaner' and p.is_active;
  exception when others then
    raise warning 'reclean notification not queued: %', sqlerrm;
  end;
  return new;
end;
$$;

create trigger notify_stage2_complaint after insert on public.complaints
  for each row execute function public.enqueue_filed_complaint();
create trigger notify_stage2_reclean after update on public.cleaning_logs
  for each row when (old.status is distinct from new.status and new.status = 'reclean_requested')
  execute function public.enqueue_reclean_notification();

-- Keep the existing RPC signature, owner, grants, attributes and withdrawal logic.
-- Fail the trial if the production RPC has a different language or return shape.
do $migration$
declare
  target record;
  definition text;
  guarded_body text;
begin
  select p.oid, p.prosrc, p.prorettype, p.proretset, l.lanname into strict target
  from pg_proc p join pg_namespace n on n.oid = p.pronamespace
  join pg_language l on l.oid = p.prolang
  where n.nspname = 'public' and p.proname = 'notify_complaint_event' and p.pronargs = 3
    and p.proargnames @> array['p_facility_id', 'p_event', 'p_title']::text[];
  if target.lanname <> 'plpgsql' or target.prorettype <> 'void'::regtype or target.proretset
     or target.prosrc = '' or right(rtrim(target.prosrc, E' \t\n\r'), 1) <> ';'
  then
    raise exception 'Review the existing complaint notification RPC before applying stage 2';
  end if;
  definition := pg_get_functiondef(target.oid);
  insert into public.notification_stage2_rollback values (definition);
  guarded_body := E'\nbegin\n  if p_event = ''filed'' then return; end if;\n' || target.prosrc || E'\nend;\n';
  execute replace(definition, target.prosrc, guarded_body);
end;
$migration$;

create function public.notification_payroll_drafts(p_supervisor uuid, p_month date)
returns bigint language sql stable security definer set search_path = ''
as $$
  select count(*)
  from public.profiles p
  join public.pay_records pr on pr.company_id = p.company_id
  cross join public.notification_settings s
  where p.id = p_supervisor and p.role = 'supervisor' and p.is_active
    and pr.status = 'draft' and pr.shift_date >= p_month
    and pr.shift_date < p_month + interval '1 month'
    and (p.id = any(s.extra_recipient_ids) or exists (
      select 1 from public.supervisor_facilities sf where sf.profile_id = p.id and sf.facility_id = pr.facility_id
    ));
$$;

create function public.notification_evening_facilities(p_cleaner uuid, p_date date)
returns text language sql stable security definer set search_path = ''
as $$
  select string_agg(distinct f.name, ', ' order by f.name)
  from public.job_zones z
  join public.jobs j on j.id = z.job_id
  join public.facilities f on f.id = j.facility_id
  join public.profiles p on p.id = z.cleaner_id and p.company_id = j.company_id
  where p.id = p_cleaner and p.role = 'cleaner' and p.is_active
    and j.scheduled_date = p_date and j.status <> 'cancelled' and z.status <> 'deleted';
$$;

create function public.enqueue_timed_notifications(p_when timestamptz) returns void
language plpgsql security definer set search_path = ''
as $$
declare
  london_now timestamp := p_when at time zone 'Europe/London';
  tomorrow date := london_now::date + 1;
  month_start date := date_trunc('month', london_now)::date;
  payroll_monday date := date_trunc('week', month_start + interval '1 month' - interval '1 day')::date;
begin
  if london_now::time >= time '18:00' and london_now::time < time '19:00' then
    perform public.enqueue_notification('evening', shifts.id,
      jsonb_build_object('shift_date', tomorrow, 'facility', shifts.facilities),
      'evening:' || shifts.id || ':' || to_char(tomorrow, 'YYYY-MM-DD'), '/cleaner/home', p_when)
    from (
      select p.id, public.notification_evening_facilities(p.id, tomorrow) as facilities
      from public.profiles p where p.role = 'cleaner' and p.is_active
    ) shifts where shifts.facilities is not null;
  end if;
  if london_now::date = payroll_monday and london_now::time >= time '09:00' and london_now::time < time '12:00' then
    perform public.enqueue_notification('payroll', payroll.id,
      jsonb_build_object('month', to_char(month_start, 'YYYY-MM'), 'count', payroll.drafts),
      'payroll:' || to_char(month_start, 'YYYY-MM') || ':' || payroll.id, '/supervisor/pay-records', p_when)
    from (
      select p.id, public.notification_payroll_drafts(p.id, month_start) as drafts
      from public.profiles p where p.role = 'supervisor' and p.is_active
    ) payroll where payroll.drafts > 0;
  end if;
end;
$$;

create function public.claim_notification_queue(p_limit int default 10)
returns table(id uuid, claim_token uuid) language sql volatile security definer set search_path = ''
as $$
  with due as (
    select q.id from public.notification_queue q
    where q.status = 'pending' and q.send_after <= statement_timestamp() and q.attempts < 3
    order by q.send_after, q.id limit least(greatest(coalesce(p_limit, 10), 1), 10)
    for update skip locked
  )
  update public.notification_queue q
  set status = 'sending', claim_token = gen_random_uuid(), claimed_at = statement_timestamp(), attempts = attempts + 1
  from due where due.id = q.id returning q.id, q.claim_token;
$$;

-- Revalidate the event, profile, recipient scope and quiet hours just before sending.
create function public.prepare_notification(p_id uuid, p_claim uuid)
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare
  item public.notification_queue%rowtype;
  recipient public.profiles%rowtype;
  settings public.notification_settings%rowtype;
  reason text;
  run_at timestamptz := statement_timestamp();
  release_at timestamptz;
  updated_params jsonb;
  details text;
  drafts bigint;
begin
  select * into item from public.notification_queue q
  where q.id = p_id and q.claim_token = p_claim and q.status = 'sending' for update;
  if not found then return null; end if;
  select * into strict settings from public.notification_settings;
  select * into recipient from public.profiles p where p.id = item.recipient_id;
  updated_params := item.params;

  if settings.test_mode and not coalesce(item.recipient_id = any(settings.test_allow_list), false) then
    reason := 'test_mode';
  elsif recipient.is_active is distinct from true
     or recipient.role::text is distinct from (case when item.kind in ('complaint', 'payroll') then 'supervisor' else 'cleaner' end)
  then
    reason := 'inactive_recipient';
  elsif item.kind = 'complaint' then
    if not exists (
      select 1 from public.complaints c where c.id = (item.params->>'complaint_id')::uuid
        and c.company_id = recipient.company_id
        and (recipient.id = any(settings.extra_recipient_ids) or exists (
          select 1 from public.supervisor_facilities sf where sf.profile_id = recipient.id and sf.facility_id = c.facility_id
        ))
    ) then reason := 'complaint_withdrawn_or_out_of_scope'; end if;
  elsif item.kind = 'reclean' then
    if not exists (
      select 1 from public.cleaning_logs l where l.id = (item.params->>'log_id')::uuid
        and l.cleaner_id = recipient.id and l.status = 'reclean_requested'
    ) then reason := 'reclean_no_longer_requested'; end if;
  elsif item.kind = 'evening' then
    if (item.params->>'shift_date')::date <> (run_at at time zone 'Europe/London')::date + 1 then
      reason := 'shift_not_tomorrow';
    else
      details := public.notification_evening_facilities(recipient.id, (item.params->>'shift_date')::date);
      if details is null then reason := 'no_shift_tomorrow';
      else updated_params := jsonb_set(updated_params, '{facility}', to_jsonb(details)); end if;
    end if;
  elsif item.kind = 'payroll' then
    drafts := public.notification_payroll_drafts(recipient.id, ((item.params->>'month') || '-01')::date);
    if drafts = 0 then reason := 'no_drafts_remaining';
    else updated_params := jsonb_set(updated_params, '{count}', to_jsonb(drafts)); end if;
  end if;

  if reason is not null then
    update public.notification_queue set status = 'dropped', last_error = reason,
      finished_at = run_at, claim_token = null where id = p_id;
    return null;
  end if;
  release_at := public.notification_send_after(run_at, settings.quiet_start, settings.quiet_end);
  if release_at > run_at then
    update public.notification_queue set status = 'pending', send_after = release_at, attempts = attempts - 1,
      claim_token = null where id = p_id;
    return null;
  end if;
  return jsonb_build_object('id', item.id, 'kind', item.kind, 'recipient_id', item.recipient_id,
    'role', recipient.role, 'language', recipient.language_preference,
    'email', case when item.kind = 'complaint' then recipient.contact_email end,
    'url', item.url, 'params', updated_params);
end;
$$;

create function public.record_notification_reminder(p_id uuid, p_claim uuid, p_title text, p_message text)
returns void language sql volatile security definer set search_path = ''
as $$
  with once as (
    update public.notification_queue q set bell_written = true
    where q.id = p_id and q.claim_token = p_claim and q.status = 'sending' and not q.bell_written
      and q.kind in ('evening', 'payroll') and exists (
        select 1 from public.notification_settings s
        where not s.test_mode or coalesce(q.recipient_id = any(s.test_allow_list), false)
      )
    returning q.recipient_id, q.kind, q.url
  )
  insert into public.notifications(user_id, title, message, is_read, metadata)
  select recipient_id, p_title, p_message, false, jsonb_build_object('type', kind, 'url', url) from once;
$$;

create function public.finish_notification(p_id uuid, p_claim uuid, p_outcome text, p_channel text, p_error text)
returns void language plpgsql security definer set search_path = ''
as $$
begin
  if p_outcome not in ('sent', 'retry', 'failed', 'dropped') or p_channel not in ('push', 'email')
    or (p_error is not null and p_error !~ '^[a-z0-9_]{1,48}$')
  then raise exception 'Invalid notification outcome'; end if;
  update public.notification_queue q
  set status = case when p_outcome = 'retry' then case when q.attempts < 3 then 'pending' else 'failed' end else p_outcome end,
    channel = p_channel, last_error = p_error, claim_token = null,
    send_after = case when p_outcome = 'retry' and q.attempts < 3 then statement_timestamp()
      + case q.attempts when 1 then interval '1 minute' else interval '5 minutes' end else q.send_after end,
    sent_at = case when p_outcome = 'sent' then statement_timestamp() end,
    finished_at = case when p_outcome <> 'retry' or q.attempts = 3 then statement_timestamp() end
  where q.id = p_id and q.claim_token = p_claim and q.status = 'sending';
end;
$$;

create function public.notification_secret() returns text
language sql stable security definer set search_path = ''
as $$
  select decrypted_secret from vault.decrypted_secrets where name = 'NOTIFY_SECRET';
$$;

create function public.notification_queue_health() returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare
  result jsonb;
begin
  if coalesce(auth.role(), '') <> 'service_role' and not exists (
    select 1 from public.notification_settings s join public.profiles p on p.id = s.health_viewer_id
    where p.id = auth.uid() and p.role = 'supervisor' and p.is_active
      and coalesce(auth.jwt()->>'is_anonymous', 'false') <> 'true'
  ) then return null; end if;
  select jsonb_build_object('pending', count(*) filter (where status = 'pending' and recent),
    'sending', count(*) filter (where status = 'sending' and recent),
    'sent', count(*) filter (where status = 'sent' and recent),
    'dropped', count(*) filter (where status = 'dropped' and recent),
    'failed', count(*) filter (where status = 'failed' and recent),
    'oldest_pending_seconds', extract(epoch from now() - min(created_at) filter (where status = 'pending'))::bigint,
    'oldest_due_seconds', extract(epoch from now() - min(send_after) filter (where status = 'pending' and send_after <= now()))::bigint,
    'last_tick_seconds', (select extract(epoch from now() - s.last_tick_at)::bigint from public.notification_settings s))
  into result from (
    select q.*, coalesce(q.finished_at, q.created_at) >= now() - interval '24 hours' as recent
    from public.notification_queue q where q.status in ('pending', 'sending') or q.finished_at >= now() - interval '24 hours'
  ) current_queue;
  return result;
end;
$$;

create function public.notification_cron_tick() returns void
language plpgsql security definer set search_path = ''
as $$
declare
  secret text;
begin
  begin
    perform public.enqueue_timed_notifications(statement_timestamp());
  exception when others then
    raise warning 'timed notifications not queued: %', sqlerrm;
  end;
  -- An interrupted provider call may already have been accepted. Never reclaim it automatically.
  update public.notification_queue set status = 'failed', last_error = 'send_outcome_unknown',
    finished_at = now(), claim_token = null
  where status = 'sending' and claimed_at < now() - interval '15 minutes';
  delete from public.notification_queue where status in ('sent', 'failed', 'dropped')
    and finished_at < now() - interval '30 days';
  if exists (select 1 from public.notification_queue where status = 'pending' and send_after <= now()) then
    secret := public.notification_secret();
    if secret is not null then
      perform net.http_post(
        url := 'https://bstohwxzufebufbybxtd.supabase.co/functions/v1/send-notifications',
        headers := jsonb_build_object('Content-Type', 'application/json', 'x-notify-secret', secret),
        body := '{}'::jsonb, timeout_milliseconds := 55000);
    end if;
  end if;
  update public.notification_settings set last_tick_at = statement_timestamp();
end;
$$;

revoke all on function public.notification_send_after(timestamptz, time, time),
  public.enqueue_notification(text, uuid, jsonb, text, text, timestamptz),
  public.enqueue_filed_complaint(), public.enqueue_reclean_notification(),
  public.notification_payroll_drafts(uuid, date), public.notification_evening_facilities(uuid, date),
  public.enqueue_timed_notifications(timestamptz), public.claim_notification_queue(int),
  public.prepare_notification(uuid, uuid), public.record_notification_reminder(uuid, uuid, text, text),
  public.finish_notification(uuid, uuid, text, text, text), public.notification_secret(),
  public.notification_queue_health(), public.notification_cron_tick() from public, anon, authenticated, service_role;
grant execute on function public.claim_notification_queue(int), public.prepare_notification(uuid, uuid),
  public.record_notification_reminder(uuid, uuid, text, text),
  public.finish_notification(uuid, uuid, text, text, text), public.notification_secret(),
  public.notification_queue_health() to service_role;
grant execute on function public.notification_queue_health() to authenticated;
select cron.schedule('notifications-stage2', '* * * * *', 'select public.notification_cron_tick()');
commit;

-- Reviewed release: set test_allow_list, extra_recipient_ids and health_viewer_id to Kevin's
-- profile UUID. Keep test_mode true. Create Vault NOTIFY_SECRET only after the sender is deployed.
--
-- Rollback: revert the app before restoring the filed RPC. Existing bell rows are preserved.
-- begin;
-- select cron.unschedule('notifications-stage2');
-- drop trigger notify_stage2_complaint on public.complaints;
-- drop trigger notify_stage2_reclean on public.cleaning_logs;
-- do $rollback$
-- declare definition text;
-- begin
--   select legacy_definition into strict definition from public.notification_stage2_rollback;
--   execute definition;
-- end;
-- $rollback$;
-- drop function public.notification_cron_tick(), public.notification_queue_health(), public.notification_secret(),
--   public.finish_notification(uuid, uuid, text, text, text), public.record_notification_reminder(uuid, uuid, text, text),
--   public.prepare_notification(uuid, uuid), public.claim_notification_queue(int), public.enqueue_timed_notifications(timestamptz),
--   public.notification_evening_facilities(uuid, date), public.notification_payroll_drafts(uuid, date),
--   public.enqueue_reclean_notification(), public.enqueue_filed_complaint(),
--   public.enqueue_notification(text, uuid, jsonb, text, text, timestamptz), public.notification_send_after(timestamptz, time, time);
-- drop table public.notification_stage2_rollback, public.notification_queue, public.notification_settings;
-- commit;
