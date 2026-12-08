begin;

create table public.zone_title_translations (
  company_id uuid not null,
  source_text text not null check (char_length(source_text) between 1 and 200),
  target_lang text not null check (target_lang in ('en', 'es', 'pt')),
  translated_text text not null,
  detected_lang text,
  created_at timestamptz not null default now(),
  primary key (company_id, source_text, target_lang)
);
alter table public.zone_title_translations enable row level security;
revoke all on public.zone_title_translations from public, anon, authenticated;
grant select on public.zone_title_translations to authenticated;
grant select, insert on public.zone_title_translations to service_role;
create policy "Read own company title translations" on public.zone_title_translations
for select to authenticated using (
  company_id = (select public.get_my_company_id())
  and (select coalesce(auth.jwt()->>'is_anonymous', 'false')) <> 'true'
);

-- A short lease avoids paying twice when concurrent Edge requests miss the same title.
create table public.zone_title_translation_leases (
  company_id uuid not null,
  source_text text not null,
  target_lang text not null,
  lease_id uuid not null,
  expires_at timestamptz not null,
  primary key (company_id, source_text, target_lang)
);
alter table public.zone_title_translation_leases enable row level security;
revoke all on public.zone_title_translation_leases from public, anon, authenticated;
grant select, insert, update, delete on public.zone_title_translation_leases to service_role;
create index zone_title_translation_leases_id_idx on public.zone_title_translation_leases (lease_id);

-- Only real titles on the authenticated cleaner's zones are eligible for paid translation.
create function public.claim_zone_title_translations(
  p_user_id uuid, p_company_id uuid, p_titles text[], p_target text, p_lease_id uuid
)
returns setof text language plpgsql security invoker set search_path = ''
as $$
begin
  if coalesce(cardinality(p_titles), 0) not between 1 and 40
    or p_target is null or p_target not in ('en', 'es', 'pt')
    or p_lease_id is null
    or not exists (
      select 1 from public.profiles p where p.id = p_user_id and p.company_id = p_company_id
        and p.role = 'cleaner' and p.is_active
    )
  then
    return;
  end if;

  insert into public.zone_title_translation_leases as lease
    (company_id, source_text, target_lang, lease_id, expires_at)
  select p_company_id, title.source_text, p_target, p_lease_id, now() + interval '2 minutes'
  from (select distinct unnest(p_titles) as source_text) title
  where char_length(title.source_text) between 1 and 200
    and exists (
      select 1 from public.job_zones z join public.jobs j on j.id = z.job_id
      where j.company_id = p_company_id and z.cleaner_id = p_user_id
        and z.status is distinct from 'deleted' and btrim(z.zone_name) = title.source_text
    )
    and not exists (
      select 1 from public.zone_title_translations t
      where t.company_id = p_company_id and t.source_text = title.source_text and t.target_lang = p_target
    )
  order by title.source_text
  on conflict (company_id, source_text, target_lang) do update
    set lease_id = excluded.lease_id, expires_at = excluded.expires_at
    where lease.expires_at < now();

  -- Check again after the insert in case a prior worker saved just before releasing its lease.
  return query select l.source_text
  from public.zone_title_translation_leases l
  where l.lease_id = p_lease_id and not exists (
    select 1 from public.zone_title_translations t
    where t.company_id = l.company_id and t.source_text = l.source_text and t.target_lang = l.target_lang
  );
end;
$$;
revoke all on function public.claim_zone_title_translations(uuid, uuid, text[], text, uuid)
from public, anon, authenticated;
grant execute on function public.claim_zone_title_translations(uuid, uuid, text[], text, uuid) to service_role;

commit;

-- Rollback. Remove the app and Edge Function callers first.
-- begin;
-- drop function public.claim_zone_title_translations(uuid, uuid, text[], text, uuid);
-- drop table public.zone_title_translation_leases;
-- drop table public.zone_title_translations;
-- commit;
