-- APPLIED to the live project by Kevin on 2026-12-04 after a rolled-back trial.
-- Before: any client in the company could read every cleaner's profile row.
-- After: a client can read a cleaner's row only if that cleaner has a job zone at a
-- facility owned by the client's organisation. Supervisors, cleaners and anon unchanged.
begin;

create function public.client_can_see_cleaner(p_profile_id uuid)
returns boolean
language sql stable security definer
set search_path = ''
set row_security = off
as $$
  select exists (
    select 1
    from public.client_org_members m
    join public.profiles caller on caller.id = m.profile_id and caller.role = 'client'
    join public.facilities f on f.org_id = m.org_id
    join public.jobs j on j.facility_id = f.id
    join public.job_zones z on z.job_id = j.id
    where m.profile_id = auth.uid()
      and coalesce(auth.jwt()->>'is_anonymous', 'false') <> 'true'
      and z.cleaner_id = p_profile_id
  );
$$;

revoke all on function public.client_can_see_cleaner(uuid) from public, anon, authenticated;
grant execute on function public.client_can_see_cleaner(uuid) to authenticated;

drop policy "profiles: client reads cleaner names" on public.profiles;
create policy "profiles: client reads cleaner names" on public.profiles for select
  using (
    public.get_my_role() = 'client'
    and role = 'cleaner'
    and company_id = public.get_my_company_id()
    and public.client_can_see_cleaner(id)
  );

commit;

-- Rollback (restores the previous, broader rule):
-- begin;
-- drop policy "profiles: client reads cleaner names" on public.profiles;
-- create policy "profiles: client reads cleaner names" on public.profiles for select
--   using (public.get_my_role() = 'client' and role = 'cleaner' and company_id = public.get_my_company_id());
-- drop function public.client_can_see_cleaner(uuid);
-- commit;
