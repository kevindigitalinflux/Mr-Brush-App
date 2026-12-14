-- Apply before releasing the app that calls these RPCs.
begin;

alter table public.facility_guide_sections add column updated_at timestamptz;

update public.facility_guide_sections set updated_at = created_at;

alter table public.facility_guide_sections
  alter column updated_at set default now(),
  alter column updated_at set not null;

create function public.touch_facility_guide_section_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

create trigger facility_guide_section_updated_at
  before update on public.facility_guide_sections
  for each row execute function public.touch_facility_guide_section_updated_at();
revoke all on function public.touch_facility_guide_section_updated_at() from public, anon, authenticated;

create table public.guide_device_status (
  profile_id uuid not null references public.profiles(id) on delete cascade,
  facility_id uuid not null references public.facilities(id) on delete cascade,
  saved_at timestamptz not null default now(),
  primary key (profile_id, facility_id)
);

alter table public.guide_device_status enable row level security;
revoke all on public.guide_device_status from public, anon, authenticated;

create function public.report_guide_saved(p_facility_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if p_facility_id is null
    or coalesce(auth.jwt()->>'is_anonymous', 'false') = 'true'
    or not exists (
      select 1 from public.profiles p
      join public.facilities f on f.id = p_facility_id and f.company_id = p.company_id
      where p.id = auth.uid() and p.role = 'cleaner' and p.is_active
    )
    or not coalesce(public.can_view_facility_guide(p_facility_id::text), false)
    or not exists (
      select 1 from public.facility_guide_sections g where g.facility_id = p_facility_id
    )
  then
    raise exception using errcode = '42501', message = 'Guide save report is not permitted';
  end if;

  insert into public.guide_device_status (profile_id, facility_id, saved_at)
  values (auth.uid(), p_facility_id, now())
  on conflict (profile_id, facility_id) do update set saved_at = excluded.saved_at;
end;
$$;

create function public.supervisor_guide_readiness()
returns table (
  profile_id uuid,
  full_name text,
  facility_id uuid,
  facility_name text,
  next_shift_date date,
  guide_saved_at timestamptz,
  guide_updated_at timestamptz,
  up_to_date boolean,
  is_starting boolean
)
language sql stable
security definer
set search_path = ''
as $$
  with london as (
    select (now() at time zone 'Europe/London')::date as today
  ),
  sites as (
    select f.id, f.company_id, f.name, max(g.updated_at) as last_updated
    from public.facilities f
    join public.facility_guide_sections g on g.facility_id = f.id
    where coalesce(auth.jwt()->>'is_anonymous', 'false') <> 'true'
      and exists (
        select 1 from public.supervisor_facilities sf
        join public.profiles caller on caller.id = sf.profile_id
        where sf.facility_id = f.id and caller.id = auth.uid()
          and caller.role = 'supervisor' and caller.is_active and caller.company_id = f.company_id
      )
    group by f.id, f.company_id, f.name
  ),
  shifts as (
    select j.facility_id, z.cleaner_id,
      min(j.scheduled_date) filter (where j.scheduled_date >= l.today) as next_shift,
      bool_or(j.scheduled_date < l.today) as has_recent_shift
    from sites s
    join public.jobs j on j.facility_id = s.id and j.company_id = s.company_id
    join public.job_zones z on z.job_id = j.id
    cross join london l
    where j.status <> 'cancelled' and z.status <> 'deleted'
      and j.scheduled_date between l.today - 7 and l.today + 14
    group by j.facility_id, z.cleaner_id
  ),
  assignments as (
    select h.facility_id, h.cleaner_id
    from public.cleaner_facility_hours h join sites s on s.id = h.facility_id
    union
    select sh.facility_id, sh.cleaner_id from shifts sh
  )
  select p.id, p.full_name::text, s.id, s.name::text, sh.next_shift, ds.saved_at, s.last_updated,
    coalesce(ds.saved_at >= s.last_updated and ds.saved_at > now() - interval '1440 hours', false),
    sh.next_shift is not null and not coalesce(sh.has_recent_shift, false)
  from assignments a
  join sites s on s.id = a.facility_id
  join public.profiles p on p.id = a.cleaner_id and p.role = 'cleaner' and p.company_id = s.company_id
  left join shifts sh on sh.facility_id = s.id and sh.cleaner_id = p.id
  left join public.guide_device_status ds on ds.facility_id = s.id and ds.profile_id = p.id;
$$;

revoke all on function public.report_guide_saved(uuid), public.supervisor_guide_readiness()
  from public, anon, authenticated;
grant execute on function public.report_guide_saved(uuid), public.supervisor_guide_readiness()
  to authenticated;

commit;

-- Rollback (removes readiness reports and timestamps).
-- begin;
-- drop function public.supervisor_guide_readiness();
-- drop function public.report_guide_saved(uuid);
-- drop table public.guide_device_status;
-- drop trigger facility_guide_section_updated_at on public.facility_guide_sections;
-- drop function public.touch_facility_guide_section_updated_at();
-- alter table public.facility_guide_sections drop column updated_at;
-- commit;
