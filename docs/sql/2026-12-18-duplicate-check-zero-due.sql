-- Duplicate check: stop warning when the schedule calls for nothing for that cleaner today.
-- Starts from the live function (docs/sql/2026-12-16-recurring-duplicate-check.sql, verified identical on 2026-12-18);
-- only the extra_count expression changes. Same signature and grants (execute for authenticated only).
begin;
create or replace function public.recurring_duplicate_check()
returns table (facility_id uuid, cleaner_id uuid, cleaner_name text, live_count bigint, due_count bigint, extra_count bigint)
language sql stable security definer set search_path = ''
as $$
  with caller as (
    select p.id, p.company_id, (statement_timestamp() at time zone 'Europe/London')::date as today
    from public.profiles p
    where p.id = auth.uid() and p.role = 'supervisor' and p.is_active
      and coalesce(auth.jwt()->>'is_anonymous', 'false') <> 'true'
  ), sites as (
    select distinct f.id, f.company_id, c.today
    from caller c join public.supervisor_facilities sf on sf.profile_id = c.id
    join public.facilities f on f.id = sf.facility_id and f.company_id = c.company_id
  ), live as (
    select s.id as facility_id, z.cleaner_id, count(*) as total
    from sites s join public.jobs j on j.facility_id = s.id and j.company_id = s.company_id and j.scheduled_date = s.today
    join public.job_zones z on z.job_id = j.id
    where j.status <> 'cancelled' and z.status <> 'deleted'
    group by s.id, z.cleaner_id
  ), due as (
    select d.facility_id, d.cleaner_id, count(*) as total
    from caller c cross join lateral public.recurring_zones_due(c.today) d
    join sites s on s.id = d.facility_id and s.company_id = d.company_id
    group by d.facility_id, d.cleaner_id
  )
  select coalesce(l.facility_id, d.facility_id), p.id, coalesce(nullif(btrim(p.full_name), ''), p.display_id),
    coalesce(l.total, 0), coalesce(d.total, 0),
    -- Compare only where the schedule calls for work today. A cleaner whose schedule no longer covers today
    -- (dates edited, ended or paused after the tasks were made) or who has only hand-made tasks has nothing to duplicate.
    case when coalesce(d.total, 0) = 0 then 0 else greatest(coalesce(l.total, 0) - coalesce(d.total, 0), 0) end
  from live l full join due d using (facility_id, cleaner_id)
  join sites s on s.id = coalesce(l.facility_id, d.facility_id)
  join public.profiles p on p.id = coalesce(l.cleaner_id, d.cleaner_id) and p.company_id = s.company_id and p.role = 'cleaner'
  order by p.full_name, p.id, s.id;
$$;
revoke all on function public.recurring_duplicate_check() from public, anon, authenticated, service_role;
grant execute on function public.recurring_duplicate_check() to authenticated;
commit;

-- Rollback: run the create function statement from docs/sql/2026-12-16-recurring-duplicate-check.sql as create or replace.
