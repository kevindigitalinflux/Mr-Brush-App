begin;

create function public.rename_unstarted_recurring_tasks() returns trigger
language plpgsql security definer set search_path = ''
as $$
declare
  task record;
begin
  for task in
    select z.id, z.job_id::text || '::' || new.zone_name || '::' || z.cleaner_id::text as new_key
    from public.recurring_schedules s
    join public.jobs j on j.facility_id = s.facility_id and j.company_id = s.company_id
    join public.job_zones z on z.job_id = j.id
    where s.id = new.schedule_id and j.status <> 'cancelled'
      and j.scheduled_date >= (statement_timestamp() at time zone 'Europe/London')::date
      and z.status = 'not_started' and z.zone_name = old.zone_name
      and z.recurring_assignment_key = z.job_id::text || '::' || old.zone_name || '::' || z.cleaner_id::text
      and exists (select 1 from public.recurring_schedule_assignments a where a.schedule_id = new.schedule_id and a.cleaner_id = z.cleaner_id)
      and not exists (select 1 from public.cleaning_logs l where l.job_zone_id = z.id)
    order by z.id for update of z
  loop
    begin
      update public.job_zones z set zone_name = new.zone_name, recurring_assignment_key = task.new_key
      where z.id = task.id
        and not exists (select 1 from public.cleaning_logs l where l.job_zone_id = z.id)
        and not exists (select 1 from public.job_zones other where other.recurring_assignment_key = task.new_key);
    exception when unique_violation then
      raise warning 'Recurring task rename key conflict: %', sqlstate;
    end;
  end loop;
  return new;
exception when others then
  raise warning 'Recurring task rename could not be completed: %', sqlstate;
  return new;
end;
$$;

create trigger rename_unstarted_recurring_tasks after update of zone_name on public.recurring_zone_rules
  for each row when (old.zone_name is distinct from new.zone_name)
  execute function public.rename_unstarted_recurring_tasks();
revoke all on function public.rename_unstarted_recurring_tasks() from public, anon, authenticated, service_role;
commit;

-- Rollback. Previously renamed tasks retain their new name and key.
-- begin;
-- drop trigger rename_unstarted_recurring_tasks on public.recurring_zone_rules;
-- drop function public.rename_unstarted_recurring_tasks();
-- commit;
