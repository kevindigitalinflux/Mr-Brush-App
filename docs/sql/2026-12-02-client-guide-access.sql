-- Allow clients to read guides for facilities owned by their organisations.
begin;

create or replace function public.can_view_facility_guide(fac text)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select case
    -- A client must qualify through membership, even with an old staff assignment.
    when exists (select 1 from public.profiles p
                  where p.id = auth.uid() and p.role = 'client')
    then coalesce(auth.jwt() ->> 'is_anonymous', 'false') <> 'true'
      and exists (select 1 from public.client_org_members m
                    join public.facilities f on f.org_id = m.org_id
                   where m.profile_id = auth.uid() and f.id::text = fac)
    else exists (select 1 from public.supervisor_facilities sf
                  where sf.profile_id = auth.uid() and sf.facility_id::text = fac)
      or exists (select 1 from public.cleaner_facility_hours h
                  where h.cleaner_id = auth.uid() and h.facility_id::text = fac)
      or exists (select 1 from public.job_zones z join public.jobs j on j.id = z.job_id
                  where z.cleaner_id = auth.uid() and j.facility_id::text = fac
                    and j.scheduled_date >= current_date - 14)
  end;
$$;

revoke all on function public.can_view_facility_guide(text) from public, anon;
grant execute on function public.can_view_facility_guide(text) to authenticated;

commit;

-- Rollback: run this section by itself to restore the original staff-only function.
-- begin;
--
-- create or replace function public.can_view_facility_guide(fac text)
-- returns boolean
-- language sql
-- stable
-- security definer
-- set search_path = public
-- as $$
--   select exists (select 1 from public.supervisor_facilities sf
--                   where sf.profile_id = auth.uid() and sf.facility_id::text = fac)
--       or exists (select 1 from public.cleaner_facility_hours h
--                   where h.cleaner_id = auth.uid() and h.facility_id::text = fac)
--       or exists (select 1 from public.job_zones z join public.jobs j on j.id = z.job_id
--                   where z.cleaner_id = auth.uid() and j.facility_id::text = fac
--                     and j.scheduled_date >= current_date - 14);
-- $$;
--
-- revoke all on function public.can_view_facility_guide(text) from public, anon;
-- grant execute on function public.can_view_facility_guide(text) to authenticated;
--
-- commit;
