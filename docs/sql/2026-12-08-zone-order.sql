begin;

alter table public.job_zones add column sort_order integer not null default 0;
alter table public.recurring_zone_rules add column sort_order integer not null default 0;

with titles as (
  select id, job_id, created_at, zone_name,
    substring(zone_name from '^\s*([0-9]{1,9})\s+Â?·')::integer as prefix_order
  from public.job_zones
), ranks as (
  select id, coalesce(prefix_order,
    coalesce(max(prefix_order) over (partition by job_id), 0)
      + row_number() over (partition by job_id, (prefix_order is null) order by created_at, zone_name, id)
  )::integer as position
  from titles
)
update public.job_zones z set sort_order = r.position
from ranks r where r.id = z.id;

create index job_zones_job_sort_order_idx on public.job_zones (job_id, sort_order);
grant select (sort_order) on public.job_zones, public.recurring_zone_rules to authenticated;
grant update (sort_order) on public.job_zones to authenticated;

-- The insert trigger also covers existing WF-16 and SQL inserts that omit the field.
-- An explicit positive order lets a future WF-16 revision copy a recurring rule's order.
create function public.append_job_zone_order()
returns trigger language plpgsql security definer set search_path = ''
as $$
begin
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(new.job_id::text, 20261208));
  if new.sort_order = 0 then
    select coalesce(max(z.sort_order), 0) + 1 into new.sort_order
    from public.job_zones z where z.job_id = new.job_id;
  end if;
  return new;
end;
$$;
revoke all on function public.append_job_zone_order() from public, anon, authenticated;

create trigger append_job_zone_order before insert on public.job_zones
for each row execute function public.append_job_zone_order();

-- Run as the caller so the existing job_zones UPDATE policy still decides who can edit.
create function public.supervisor_reorder_job_zones(
  p_job_id uuid, p_expected_zone_ids uuid[], p_zone_ids uuid[]
)
returns void language plpgsql security invoker set search_path = ''
as $$
declare
  v_current uuid[];
  v_changed integer;
  v_updated integer;
begin
  if auth.uid() is null
    or coalesce(auth.jwt()->>'is_anonymous', 'false') = 'true'
    or public.get_my_role() is distinct from 'supervisor'
    or not exists (
      select 1 from public.jobs j
      where j.id = p_job_id and j.company_id = public.get_my_company_id()
    )
  then
    raise exception using errcode = '42501', message = 'Zone order change is not permitted';
  end if;

  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_job_id::text, 20261208));
  select array_agg(z.id order by z.sort_order, z.created_at, z.zone_name, z.id) into v_current
  from public.job_zones z
  where z.job_id = p_job_id and z.status is distinct from 'deleted';

  if v_current is null or v_current is distinct from p_expected_zone_ids
    or cardinality(p_zone_ids) is distinct from cardinality(v_current)
    or not (v_current <@ p_zone_ids and p_zone_ids <@ v_current)
  then
    raise exception using errcode = '40001', message = 'The zone list changed. Reload it before sorting.';
  end if;

  select count(*) into v_changed from unnest(p_zone_ids) with ordinality as requested(id, position)
  join public.job_zones z on z.id = requested.id and z.job_id = p_job_id
  where z.sort_order <> requested.position;

  update public.job_zones z set sort_order = requested.position::integer
  from unnest(p_zone_ids) with ordinality as requested(id, position)
  where z.id = requested.id and z.job_id = p_job_id
    and z.status is distinct from 'deleted' and z.sort_order <> requested.position;
  get diagnostics v_updated = row_count;
  if v_updated <> v_changed then
    raise exception using errcode = '42501', message = 'The zone order could not be saved';
  end if;
end;
$$;
revoke all on function public.supervisor_reorder_job_zones(uuid, uuid[], uuid[]) from public, anon;
grant execute on function public.supervisor_reorder_job_zones(uuid, uuid[], uuid[]) to authenticated;

commit;

-- Rollback. Dropping the columns also removes their column grants.
-- begin;
-- drop function public.supervisor_reorder_job_zones(uuid, uuid[], uuid[]);
-- drop trigger append_job_zone_order on public.job_zones;
-- drop function public.append_job_zone_order();
-- drop index public.job_zones_job_sort_order_idx;
-- alter table public.recurring_zone_rules drop column sort_order;
-- alter table public.job_zones drop column sort_order;
-- commit;
