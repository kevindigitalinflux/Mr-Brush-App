-- TRIAL: runs the apply script, checks it with S0003's identity, then ends with an error on purpose so nothing is saved.
-- Expected last line: TRIAL FINISHED, NOTHING SAVED
begin;
create temp table trial_before(who text, live_n bigint, due_n bigint, extra_n bigint) on commit drop;
do $b$ begin
  perform set_config('request.jwt.claims', json_build_object('sub', (select id from public.profiles where display_id = 'S0003'), 'role', 'authenticated')::text, true);
  insert into pg_temp.trial_before select c.display_id, d.live_count, d.due_count, d.extra_count
    from public.recurring_duplicate_check() d join public.profiles c on c.id = d.cleaner_id;
end $b$;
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
do $trial$
declare r text := ''; n int; t record;
begin
  perform set_config('request.jwt.claims', json_build_object('sub', (select id from public.profiles where display_id = 'S0003'), 'role', 'authenticated')::text, true);
  r := r || E'BEFORE (live, due, extra): ' || coalesce((select string_agg(who || ' ' || live_n || ',' || due_n || ',' || extra_n, '; ') from pg_temp.trial_before), 'none') || E'\n';
  r := r || E'AFTER  (live, due, extra): ' || coalesce((select string_agg(c.display_id || ' ' || d.live_count || ',' || d.due_count || ',' || d.extra_count, '; ') from public.recurring_duplicate_check() d join public.profiles c on c.id = d.cleaner_id), 'none') || E'\n';
  r := r || (case when not exists (select 1 from public.recurring_duplicate_check() d where d.due_count = 0 and d.extra_count > 0) then 'PASS' else 'FAIL' end) || E' no warning when the schedule calls for nothing\n';
  r := r || (case when not exists (select 1 from pg_temp.trial_before b join public.profiles c on c.display_id = b.who join public.recurring_duplicate_check() d on d.cleaner_id = c.id where b.due_n > 0 and b.extra_n <> d.extra_count) then 'PASS' else 'FAIL' end) || E' where work is due, the extra count is unchanged\n';
  r := r || (case when has_function_privilege('authenticated', 'public.recurring_duplicate_check()', 'execute') and not has_function_privilege('anon', 'public.recurring_duplicate_check()', 'execute') then 'PASS' else 'FAIL' end) || E' permissions unchanged (authenticated yes, anon no)\n';
  raise exception E'TRIAL FINISHED, NOTHING SAVED\n%', r;
end $trial$;
