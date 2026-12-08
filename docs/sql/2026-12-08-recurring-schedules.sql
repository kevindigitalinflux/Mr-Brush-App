begin;

create extension if not exists btree_gist with schema extensions;

create table public.recurring_schedules (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null,
  facility_id uuid not null references public.facilities(id),
  name text not null check (char_length(btrim(name)) between 1 and 80),
  active boolean not null default true,
  sort_order integer not null default 0,
  created_by uuid references public.profiles(id),
  created_at timestamptz not null default now(),
  unique (id, company_id, facility_id)
);
create index recurring_schedules_facility_idx on public.recurring_schedules (facility_id);

create table public.recurring_schedule_assignments (
  id uuid primary key default gen_random_uuid(),
  schedule_id uuid not null references public.recurring_schedules(id) on delete cascade,
  cleaner_id uuid not null references public.profiles(id),
  start_date date,
  end_date date,
  created_by uuid references public.profiles(id),
  created_at timestamptz not null default now(),
  check (start_date is null or end_date is null or end_date >= start_date),
  constraint recurring_schedule_assignments_no_overlap exclude using gist (
    schedule_id with =,
    daterange(coalesce(start_date, '-infinity'::date), coalesce(end_date, 'infinity'::date), '[]') with &&
  )
);
create index recurring_schedule_assignments_schedule_idx on public.recurring_schedule_assignments (schedule_id);

-- The composite FK also keeps each rule in the schedule's company and facility.
alter table public.recurring_zone_rules
  add column schedule_id uuid,
  add constraint recurring_zone_rules_schedule_fk foreign key (schedule_id, company_id, facility_id)
    references public.recurring_schedules (id, company_id, facility_id) on delete cascade,
  alter column cleaner_id drop not null;
create index recurring_zone_rules_schedule_idx on public.recurring_zone_rules (schedule_id);

create function public.can_manage_recurring_facility(p_company uuid, p_facility uuid)
returns boolean language sql stable security invoker set search_path = ''
as $$
  select auth.uid() is not null
    and coalesce(auth.jwt()->>'is_anonymous', 'false') <> 'true'
    and public.get_my_role() = 'supervisor'
    and p_company = public.get_my_company_id()
    and exists (
      select 1 from public.supervisor_facilities sf
      join public.facilities f on f.id = sf.facility_id
      where sf.profile_id = auth.uid() and f.id = p_facility and f.company_id = p_company
    );
$$;

alter table public.recurring_schedules enable row level security;
alter table public.recurring_schedule_assignments enable row level security;

revoke all on public.recurring_schedules, public.recurring_schedule_assignments from public, anon, authenticated;
grant select, delete on public.recurring_schedules, public.recurring_schedule_assignments to authenticated;
grant insert (company_id, facility_id, name, created_by), update (name, active)
  on public.recurring_schedules to authenticated;
grant insert (schedule_id, cleaner_id, start_date, end_date, created_by), update (end_date)
  on public.recurring_schedule_assignments to authenticated;
grant select, insert, update, delete on public.recurring_schedules, public.recurring_schedule_assignments to service_role;

create policy "recurring schedules select" on public.recurring_schedules for select to authenticated
  using (public.can_manage_recurring_facility(company_id, facility_id));
create policy "recurring schedules insert" on public.recurring_schedules for insert to authenticated
  with check (public.can_manage_recurring_facility(company_id, facility_id) and created_by = auth.uid());
create policy "recurring schedules update" on public.recurring_schedules for update to authenticated
  using (public.can_manage_recurring_facility(company_id, facility_id))
  with check (public.can_manage_recurring_facility(company_id, facility_id));
create policy "recurring schedules delete" on public.recurring_schedules for delete to authenticated
  using (public.can_manage_recurring_facility(company_id, facility_id));

-- Selecting the parent uses its facility and company RLS.
create policy "recurring assignments select" on public.recurring_schedule_assignments for select to authenticated
  using (exists (select 1 from public.recurring_schedules s where s.id = schedule_id));
create policy "recurring assignments insert" on public.recurring_schedule_assignments for insert to authenticated
  with check (exists (select 1 from public.recurring_schedules s where s.id = schedule_id) and created_by = auth.uid());
create policy "recurring assignments update" on public.recurring_schedule_assignments for update to authenticated
  using (exists (select 1 from public.recurring_schedules s where s.id = schedule_id))
  with check (exists (select 1 from public.recurring_schedules s where s.id = schedule_id));
create policy "recurring assignments delete" on public.recurring_schedule_assignments for delete to authenticated
  using (exists (select 1 from public.recurring_schedules s where s.id = schedule_id));

revoke all on public.recurring_zone_rules from public, anon;
grant select (schedule_id, sort_order), insert (schedule_id), update (sort_order) on public.recurring_zone_rules to authenticated;
drop policy "recurring_zone_rules: supervisor select" on public.recurring_zone_rules;
drop policy "recurring_zone_rules: supervisor insert" on public.recurring_zone_rules;
drop policy "recurring_zone_rules: supervisor update" on public.recurring_zone_rules;
drop policy "recurring_zone_rules: supervisor delete" on public.recurring_zone_rules;

create policy "recurring_zone_rules: supervisor select" on public.recurring_zone_rules for select to authenticated
  using (public.can_manage_recurring_facility(company_id, facility_id));
create policy "recurring_zone_rules: supervisor insert" on public.recurring_zone_rules for insert to authenticated
  with check (public.can_manage_recurring_facility(company_id, facility_id) and (
    cleaner_id is null or exists (
      select 1 from public.profiles p where p.id = cleaner_id and p.company_id = public.get_my_company_id() and p.role = 'cleaner'
    )
  ));
create policy "recurring_zone_rules: supervisor update" on public.recurring_zone_rules for update to authenticated
  using (public.can_manage_recurring_facility(company_id, facility_id))
  with check (public.can_manage_recurring_facility(company_id, facility_id) and (
    cleaner_id is null or exists (
      select 1 from public.profiles p where p.id = cleaner_id and p.company_id = public.get_my_company_id() and p.role = 'cleaner'
    )
  ));
create policy "recurring_zone_rules: supervisor delete" on public.recurring_zone_rules for delete to authenticated
  using (public.can_manage_recurring_facility(company_id, facility_id));

-- Also validates direct inserts and service-role backfill. P1001 is the app's cleaner mismatch code.
create function public.validate_recurring_assignment_cleaner()
returns trigger language plpgsql security invoker set search_path = ''
as $$
begin
  if not exists (
    select 1 from public.recurring_schedules s
    join public.profiles p on p.id = new.cleaner_id and p.company_id = s.company_id and p.role = 'cleaner'
    where s.id = new.schedule_id
  ) then
    raise exception using errcode = 'P1001', message = 'Choose a cleaner from the schedule company';
  end if;
  return new;
end;
$$;
create trigger validate_recurring_assignment_cleaner before insert or update of schedule_id, cleaner_id
on public.recurring_schedule_assignments for each row execute function public.validate_recurring_assignment_cleaner();

create function public.append_recurring_rule_order()
returns trigger language plpgsql security invoker set search_path = ''
as $$
begin
  if new.schedule_id is not null then
    perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(new.schedule_id::text, 20261209));
    if new.sort_order = 0 then
      select coalesce(max(r.sort_order), 0) + 1 into new.sort_order
      from public.recurring_zone_rules r where r.schedule_id = new.schedule_id;
    end if;
  end if;
  return new;
end;
$$;
create trigger append_recurring_rule_order before insert on public.recurring_zone_rules
for each row execute function public.append_recurring_rule_order();

create function public.create_recurring_schedule(p_facility uuid, p_name text)
returns uuid language plpgsql security invoker set search_path = ''
as $$
declare
  v_company uuid := public.get_my_company_id();
  v_id uuid;
begin
  if public.can_manage_recurring_facility(v_company, p_facility) is not true then
    raise exception using errcode = '42501', message = 'Schedule change is not permitted';
  end if;
  insert into public.recurring_schedules (company_id, facility_id, name, created_by)
  values (v_company, p_facility, btrim(p_name), auth.uid()) returning id into v_id;
  return v_id;
end;
$$;

create function public.rename_recurring_schedule(p_schedule uuid, p_name text)
returns void language plpgsql security invoker set search_path = ''
as $$
begin
  update public.recurring_schedules set name = btrim(p_name)
  where id = p_schedule and public.can_manage_recurring_facility(company_id, facility_id);
  if not found then raise exception using errcode = '42501', message = 'Schedule change is not permitted'; end if;
end;
$$;

create function public.set_recurring_schedule_active(p_schedule uuid, p_active boolean)
returns void language plpgsql security invoker set search_path = ''
as $$
begin
  update public.recurring_schedules set active = p_active
  where id = p_schedule and public.can_manage_recurring_facility(company_id, facility_id);
  if not found then raise exception using errcode = '42501', message = 'Schedule change is not permitted'; end if;
end;
$$;

create function public.delete_recurring_schedule(p_schedule uuid)
returns void language plpgsql security invoker set search_path = ''
as $$
begin
  delete from public.recurring_schedules
  where id = p_schedule and public.can_manage_recurring_facility(company_id, facility_id);
  if not found then raise exception using errcode = '42501', message = 'Schedule change is not permitted'; end if;
end;
$$;

create function public.add_schedule_assignment(p_schedule uuid, p_cleaner uuid, p_start date, p_end date)
returns uuid language plpgsql security invoker set search_path = ''
as $$
declare v_id uuid;
begin
  if not exists (
    select 1 from public.recurring_schedules s
    where s.id = p_schedule and public.can_manage_recurring_facility(s.company_id, s.facility_id)
  ) then
    raise exception using errcode = '42501', message = 'Schedule change is not permitted';
  end if;
  if p_start is not null and p_end is not null and p_end < p_start then
    raise exception using errcode = 'P1002', message = 'The end date must be on or after the start date';
  end if;
  insert into public.recurring_schedule_assignments (schedule_id, cleaner_id, start_date, end_date, created_by)
  values (p_schedule, p_cleaner, p_start, p_end, auth.uid()) returning id into v_id;
  return v_id;
exception when exclusion_violation then
  raise exception using errcode = '23P01', message = 'The dates overlap another assignment';
end;
$$;

create function public.end_schedule_assignment(p_id uuid, p_end date)
returns void language plpgsql security invoker set search_path = ''
as $$
declare v_start date;
begin
  if p_end is null then
    raise exception using errcode = 'P1002', message = 'An end date is required';
  end if;
  select a.start_date into v_start from public.recurring_schedule_assignments a
  join public.recurring_schedules s on s.id = a.schedule_id
  where a.id = p_id and public.can_manage_recurring_facility(s.company_id, s.facility_id)
  for update of a;
  if not found then raise exception using errcode = '42501', message = 'Assignment change is not permitted'; end if;

  if v_start > p_end then
    delete from public.recurring_schedule_assignments where id = p_id;
  else
    update public.recurring_schedule_assignments set end_date = least(end_date, p_end) where id = p_id;
  end if;
  if not found then raise exception using errcode = '42501', message = 'Assignment change is not permitted'; end if;
end;
$$;

create function public.delete_schedule_assignment(p_id uuid)
returns void language plpgsql security invoker set search_path = ''
as $$
begin
  delete from public.recurring_schedule_assignments a using public.recurring_schedules s
  where a.id = p_id and s.id = a.schedule_id and public.can_manage_recurring_facility(s.company_id, s.facility_id);
  if not found then raise exception using errcode = '42501', message = 'Assignment change is not permitted'; end if;
end;
$$;

create function public.reorder_schedule_rules(p_schedule uuid, p_expected uuid[], p_ids uuid[])
returns void language plpgsql security invoker set search_path = ''
as $$
declare
  v_current uuid[];
  v_changed integer;
  v_updated integer;
begin
  if not exists (
    select 1 from public.recurring_schedules s
    where s.id = p_schedule and public.can_manage_recurring_facility(s.company_id, s.facility_id)
  ) then
    raise exception using errcode = '42501', message = 'Schedule change is not permitted';
  end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_schedule::text, 20261209));
  select array_agg(r.id order by r.sort_order, r.created_at, r.zone_name, r.id) into v_current
  from public.recurring_zone_rules r where r.schedule_id = p_schedule;
  if v_current is null or v_current is distinct from p_expected
    or cardinality(p_ids) is distinct from cardinality(v_current)
    or not (v_current <@ p_ids and p_ids <@ v_current) then
    raise exception using errcode = '40001', message = 'The zone list changed. Reload it before sorting.';
  end if;

  select count(*) into v_changed from unnest(p_ids) with ordinality as requested(id, position)
  join public.recurring_zone_rules r on r.id = requested.id and r.schedule_id = p_schedule
  where r.sort_order <> requested.position;

  update public.recurring_zone_rules r set sort_order = requested.position::integer
  from unnest(p_ids) with ordinality as requested(id, position)
  where r.id = requested.id and r.schedule_id = p_schedule and r.sort_order <> requested.position;
  get diagnostics v_updated = row_count;
  if v_updated <> v_changed then
    raise exception using errcode = '40001', message = 'The zone list changed. Reload it before sorting.';
  end if;
end;
$$;

-- p_date is the London calendar date already resolved by the caller.
create function public.recurring_zones_due(p_date date)
returns table (
  facility_id uuid, company_id uuid, supervisor_id uuid, schedule_id uuid,
  zone_name text, notes text, cleaner_id uuid, sort_key integer
)
language sql stable security definer set search_path = ''
as $$
  with covering as (
    select a.schedule_id, (array_agg(a.cleaner_id))[1] as cleaner_id
    from public.recurring_schedule_assignments a
    where (a.start_date is null or p_date >= a.start_date)
      and (a.end_date is null or p_date <= a.end_date)
    group by a.schedule_id
    having count(*) = 1
  )
  select s.facility_id, s.company_id, s.created_by, s.id, r.zone_name::text, r.notes::text, a.cleaner_id,
    (row_number() over due_order)::integer as sort_key
  from public.recurring_schedules s
  join covering a on a.schedule_id = s.id
  join public.facilities f on f.id = s.facility_id and f.company_id = s.company_id
  join public.profiles p on p.id = a.cleaner_id and p.company_id = s.company_id and p.role = 'cleaner'
  join public.recurring_zone_rules r on r.schedule_id = s.id
  where s.active and r.active and extract(dow from p_date)::integer = any(r.days_of_week)
  window due_order as (order by s.sort_order, s.created_at, r.sort_order, r.created_at, r.zone_name, r.id)
  order by sort_key;
$$;

revoke all on function public.validate_recurring_assignment_cleaner(), public.append_recurring_rule_order()
  from public, anon, authenticated;
revoke all on function public.recurring_zones_due(date) from public, anon, authenticated, service_role;
grant execute on function public.recurring_zones_due(date) to service_role;
revoke all on function public.can_manage_recurring_facility(uuid, uuid),
  public.create_recurring_schedule(uuid, text), public.rename_recurring_schedule(uuid, text),
  public.set_recurring_schedule_active(uuid, boolean), public.delete_recurring_schedule(uuid),
  public.add_schedule_assignment(uuid, uuid, date, date), public.end_schedule_assignment(uuid, date),
  public.delete_schedule_assignment(uuid), public.reorder_schedule_rules(uuid, uuid[], uuid[])
  from public, anon, authenticated;
grant execute on function public.can_manage_recurring_facility(uuid, uuid),
  public.create_recurring_schedule(uuid, text), public.rename_recurring_schedule(uuid, text),
  public.set_recurring_schedule_active(uuid, boolean), public.delete_recurring_schedule(uuid),
  public.add_schedule_assignment(uuid, uuid, date, date), public.end_schedule_assignment(uuid, date),
  public.delete_schedule_assignment(uuid), public.reorder_schedule_rules(uuid, uuid[], uuid[])
  to authenticated;

commit;

-- Structural rollback. Reconcile null legacy cleaner IDs with the cutover owner before rollback.
-- SET NOT NULL intentionally fails if any such rows remain. Do not delete rules here.
-- begin;
-- alter table public.recurring_zone_rules alter column cleaner_id set not null;
-- drop function public.recurring_zones_due(date);
-- drop function public.reorder_schedule_rules(uuid, uuid[], uuid[]);
-- drop function public.delete_schedule_assignment(uuid);
-- drop function public.end_schedule_assignment(uuid, date);
-- drop function public.add_schedule_assignment(uuid, uuid, date, date);
-- drop function public.delete_recurring_schedule(uuid);
-- drop function public.set_recurring_schedule_active(uuid, boolean);
-- drop function public.rename_recurring_schedule(uuid, text);
-- drop function public.create_recurring_schedule(uuid, text);
-- drop trigger append_recurring_rule_order on public.recurring_zone_rules;
-- drop function public.append_recurring_rule_order();
-- drop trigger validate_recurring_assignment_cleaner on public.recurring_schedule_assignments;
-- drop function public.validate_recurring_assignment_cleaner();
-- drop policy "recurring_zone_rules: supervisor select" on public.recurring_zone_rules;
-- drop policy "recurring_zone_rules: supervisor insert" on public.recurring_zone_rules;
-- drop policy "recurring_zone_rules: supervisor update" on public.recurring_zone_rules;
-- drop policy "recurring_zone_rules: supervisor delete" on public.recurring_zone_rules;
-- create policy "recurring_zone_rules: supervisor select" on public.recurring_zone_rules for select to authenticated
--   using (public.get_my_role() = 'supervisor' and company_id = public.get_my_company_id());
-- create policy "recurring_zone_rules: supervisor insert" on public.recurring_zone_rules for insert to authenticated
--   with check (public.get_my_role() = 'supervisor' and company_id = public.get_my_company_id()
--     and exists (select 1 from public.facilities f where f.id = facility_id and f.company_id = public.get_my_company_id())
--     and exists (select 1 from public.profiles p where p.id = cleaner_id and p.company_id = public.get_my_company_id()));
-- create policy "recurring_zone_rules: supervisor update" on public.recurring_zone_rules for update to authenticated
--   using (public.get_my_role() = 'supervisor' and company_id = public.get_my_company_id())
--   with check (public.get_my_role() = 'supervisor' and company_id = public.get_my_company_id()
--     and exists (select 1 from public.facilities f where f.id = facility_id and f.company_id = public.get_my_company_id())
--     and exists (select 1 from public.profiles p where p.id = cleaner_id and p.company_id = public.get_my_company_id()));
-- create policy "recurring_zone_rules: supervisor delete" on public.recurring_zone_rules for delete to authenticated
--   using (public.get_my_role() = 'supervisor' and company_id = public.get_my_company_id());
-- revoke update (sort_order) on public.recurring_zone_rules from authenticated;
-- alter table public.recurring_zone_rules drop column schedule_id;
-- drop table public.recurring_schedule_assignments;
-- drop table public.recurring_schedules;
-- drop function public.can_manage_recurring_facility(uuid, uuid);
-- Keep the shared btree_gist extension installed.
-- commit;
