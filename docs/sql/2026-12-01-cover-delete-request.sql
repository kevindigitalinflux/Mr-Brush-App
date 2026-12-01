-- Deletion is limited to early-stage requests at an assigned facility.
begin;

create function public.supervisor_delete_absence_request(p_request_id uuid)
returns void
language plpgsql security definer
set search_path = public, pg_temp
as $$
begin
  -- Check status in the delete so a concurrent transition cannot bypass it.
  delete from public.absence_requests r
  where r.id = p_request_id
    and r.company_id = public.get_my_company_id()
    and public.cover_supervises_facility(r.facility_id)
    and r.status in ('reported', 'drafting');

  if not found then
    raise exception using errcode = '42501', message = 'Cover request cannot be deleted';
  end if;
end;
$$;

-- Existing foreign key cascades the request's candidate choices.
revoke all on function public.supervisor_delete_absence_request(uuid) from public, anon;
grant execute on function public.supervisor_delete_absence_request(uuid) to authenticated;

commit;

-- Rollback removes the RPC. It cannot recover previously deleted requests.
-- begin;
-- drop function public.supervisor_delete_absence_request(uuid);
-- commit;
