-- Cutover data step. Run AFTER 2026-12-08-recurring-schedules.sql, in the same sitting as the WF-16 switch,
-- never near the 05:00 run. Written by Claude; proven first by a rolled-back trial.
begin;

-- 1. Existing rules become one schedule per (facility, cleaner), assigned open-ended: same behaviour as today.
do $$
declare g record; v_schedule uuid;
begin
  for g in
    select r.facility_id, r.company_id, r.cleaner_id, p.display_id, (array_agg(r.created_by order by r.created_at))[1] as creator
    from public.recurring_zone_rules r join public.profiles p on p.id = r.cleaner_id
    where r.schedule_id is null
    group by r.facility_id, r.company_id, r.cleaner_id, p.display_id
  loop
    insert into public.recurring_schedules (company_id, facility_id, name, created_by)
    values (g.company_id, g.facility_id,
      case g.display_id when 'C0007' then 'Part time Wed/Thu' when 'C0005' then 'Demo test' else 'Schedule ' || g.display_id end,
      g.creator)
    returning id into v_schedule;

    update public.recurring_zone_rules r set schedule_id = v_schedule, sort_order = o.position
    from (
      select id, row_number() over (order by created_at, zone_name, id)::integer as position
      from public.recurring_zone_rules
      where facility_id = g.facility_id and cleaner_id = g.cleaner_id and schedule_id is null
    ) o
    where r.id = o.id;

    insert into public.recurring_schedule_assignments (schedule_id, cleaner_id, created_by)
    values (v_schedule, g.cleaner_id, g.creator);
  end loop;
end $$;

-- 2. Roberto's cover. Names and weekdays come from his real zones, so the duplicate keys match.
--    Left out on purpose: the fruit task (client says he does no fruit tasks), the two ad hoc
--    "kitchen" zones, deleted zones, and 18 Dec (a separate day outside the assignment).
do $$
declare v_cleaner uuid; v_company uuid; v_facility uuid := 'f9155a38-2d1f-422a-894d-bd0db6503fb3';
  v_supervisor uuid; v_schedule uuid;
begin
  select id, company_id into v_cleaner, v_company from public.profiles where display_id = 'R001';
  select id into v_supervisor from public.profiles where display_id = 'S0003';
  if v_cleaner is null or v_supervisor is null then raise exception 'R001 or S0003 not found'; end if;

  insert into public.recurring_schedules (company_id, facility_id, name, sort_order, created_by)
  values (v_company, v_facility, 'Full time cover', 1, v_supervisor) returning id into v_schedule;

  insert into public.recurring_zone_rules
    (facility_id, company_id, zone_name, cleaner_id, days_of_week, notes, active, created_by, schedule_id, sort_order)
  select v_facility, v_company, z.zone_name, v_cleaner,
    array_agg(distinct extract(dow from j.scheduled_date)::integer order by extract(dow from j.scheduled_date)::integer),
    max(z.notes), true, v_supervisor, v_schedule, substring(z.zone_name from '^([0-9]{2})')::integer
  from public.job_zones z join public.jobs j on j.id = z.job_id
  where z.cleaner_id = v_cleaner and j.facility_id = v_facility and z.status is distinct from 'deleted'
    and j.scheduled_date <> date '2026-12-18'
    and z.zone_name ~ '^[0-9]{2} ' and z.zone_name !~* 'fruit'
  group by z.zone_name;

  insert into public.recurring_schedule_assignments (schedule_id, cleaner_id, start_date, end_date, created_by)
  values (v_schedule, v_cleaner, date '2026-12-07', date '2026-12-17', v_supervisor),
         (v_schedule, v_cleaner, date '2027-01-04', date '2027-01-15', v_supervisor);
end $$;

-- 3. Every rule now belongs to a schedule; a rule without one would silently never run.
alter table public.recurring_zone_rules alter column schedule_id set not null;

-- 4. Cover planning projects future shifts from assignments instead of the old per-rule person.
create or replace function public.cover_scheduled_zones(p_request_id uuid)
returns table(zone_id uuid, job_id uuid, facility_id uuid, cleaner_id uuid, scheduled_date date, zone_name text)
language plpgsql stable security definer set search_path to 'public', 'pg_temp'
as $function$
declare
  v_request public.absence_requests := public.cover_request_for_supervisor(p_request_id);
  v_first_projected_date date := greatest(v_request.start_date, (now() at time zone 'Europe/London')::date);
begin
  return query
  with assigned_zones as (
    select z.id, j.id as job_id, j.facility_id, z.cleaner_id, j.scheduled_date, z.zone_name, z.status
    from public.jobs j join public.job_zones z on z.job_id = j.id
    where j.company_id = v_request.company_id and j.status is distinct from 'cancelled'
      and j.scheduled_date between v_request.start_date and v_request.end_date
  ), requested_days as (
    select v_first_projected_date + i.day_offset as shift_date
    from generate_series(0, v_request.end_date - v_first_projected_date) as i(day_offset)
  )
  select z.id, z.job_id, z.facility_id, z.cleaner_id, z.scheduled_date, z.zone_name
  from assigned_zones z
  where z.status is distinct from 'deleted'
  union all
  select r.id, null::uuid, r.facility_id, a.cleaner_id, d.shift_date, r.zone_name::text
  from public.recurring_zone_rules r
  join public.recurring_schedules s on s.id = r.schedule_id and s.active
  join public.facilities f on f.id = r.facility_id and f.company_id = v_request.company_id
  -- EXTRACT(DOW) follows the app and WF-16 convention: Sunday = 0.
  join requested_days d on extract(dow from d.shift_date)::smallint = any(r.days_of_week)
  join public.recurring_schedule_assignments a on a.schedule_id = s.id
    and (a.start_date is null or d.shift_date >= a.start_date)
    and (a.end_date is null or d.shift_date <= a.end_date)
  where r.company_id = v_request.company_id and r.active
    -- Even a deleted zone suppresses projection for its assigned cleaner only.
    and not exists (select 1 from assigned_zones z
      where z.facility_id = r.facility_id and z.scheduled_date = d.shift_date
        and z.cleaner_id = a.cleaner_id);
end;
$function$;

-- 5. The client confirmed Roberto does no fruit tasks: retire the ones not yet started (history is kept).
update public.job_zones z set status = 'deleted'
from public.jobs j
where j.id = z.job_id and j.scheduled_date >= (now() at time zone 'Europe/London')::date
  and z.cleaner_id = (select id from public.profiles where display_id = 'R001')
  and z.zone_name ~* 'fruit' and z.status = 'not_started';

commit;

-- Rollback of the data step (before the structural rollback):
-- begin;
-- restore the previous cover_scheduled_zones from docs/sql/2026-11-27-cover-stage1.sql;
-- alter table public.recurring_zone_rules alter column schedule_id drop not null;
-- delete from public.recurring_zone_rules where schedule_id in (select id from public.recurring_schedules where name = 'Full time cover');
-- update public.recurring_zone_rules set schedule_id = null;
-- delete from public.recurring_schedules;
-- commit;
