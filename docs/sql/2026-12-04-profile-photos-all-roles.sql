-- Requires 2026-12-03-staff-photos.sql. Run as the migration owner.
begin;

-- Reproduce the live correction. Storage looks up object info before downloading.
drop policy "profile photos scope" on storage.objects;
create policy "profile photos scope" on storage.objects as restrictive for all to authenticated, anon
  using (case
    when bucket_id <> 'profile-photos' then true
    when auth.uid() is null then false
    when storage.allow_any_operation(array['storage.object.get_authenticated', 'storage.object.get_authenticated_info'])
      then to_jsonb(objects)->>'archived_at' is null and public.can_view_staff_photo(name)
    when storage.allow_any_operation(array['storage.object.upload', 'storage.object.upload_update'])
      then public.can_edit_staff_photo(name)
    else false
  end)
  with check (case
    when bucket_id <> 'profile-photos' then true
    when auth.uid() is null then false
    when storage.allow_any_operation(array['storage.object.upload', 'storage.object.upload_update'])
      then public.can_edit_staff_photo(name)
    else false
  end);

create or replace function public.can_edit_staff_photo(object_name text)
returns boolean language sql stable security definer
set search_path = ''
set row_security = off
as $$
  select exists (
    select 1
    from public.profiles caller
    join public.profiles p on p.company_id = caller.company_id
    where caller.id = auth.uid() and caller.is_active
      and coalesce(auth.jwt()->>'is_anonymous', 'false') <> 'true'
      and (caller.id = p.id or (caller.role = 'supervisor' and p.role = 'cleaner'))
      and p.id::text || '.jpg' = split_part(object_name, '/', 2)
      and object_name = p.company_id::text || '/' || p.id::text || '.jpg'
  );
$$;

create or replace function public.set_profile_photo(p_profile_id uuid, p_path text)
returns void language plpgsql security definer
set search_path = ''
set row_security = off
as $$
declare
  v_company uuid;
  v_version text;
begin
  select p.company_id into v_company
  from public.profiles p where p.id = p_profile_id;

  if v_company is null
    or p_path is distinct from (v_company::text || '/' || p_profile_id::text || '.jpg')
    or not public.can_edit_staff_photo(p_path) then
    raise exception using errcode = '42501', message = 'Photo update is not permitted';
  end if;

  -- An overwrite gets a new Storage version and stays hidden from clients until
  -- registered. Only the uploader can register that version.
  select o.version into v_version from storage.objects o
  where o.bucket_id = 'profile-photos' and o.name = p_path
    and o.owner_id = auth.uid()::text
    and to_jsonb(o)->>'archived_at' is null
  for share;
  if v_version is null then
    raise exception using errcode = '42501', message = 'Upload the photo before registering it';
  end if;

  insert into public.worker_details (profile_id, company_id, photo_path, photo_set_by, photo_object_version)
    values (p_profile_id, v_company, p_path, auth.uid(), v_version)
  on conflict (profile_id) do update set
    photo_path = excluded.photo_path,
    photo_set_by = excluded.photo_set_by,
    photo_object_version = excluded.photo_object_version,
    updated_at = now()
  where worker_details.company_id = excluded.company_id;
  if not found then
    raise exception using errcode = '42501', message = 'Photo update is not permitted';
  end if;
end;
$$;

create function public.get_my_profile_photo()
returns text
language sql stable security definer
set search_path = ''
set row_security = off
as $$
  select wd.photo_path
  from public.profiles p
  join public.worker_details wd on wd.profile_id = p.id and wd.company_id = p.company_id
  join storage.objects o on o.bucket_id = 'profile-photos' and o.name = wd.photo_path
    and o.version = wd.photo_object_version
    and to_jsonb(o)->>'archived_at' is null
  where p.id = auth.uid() and p.is_active
    and coalesce(auth.jwt()->>'is_anonymous', 'false') <> 'true'
    and o.name = p.company_id::text || '/' || p.id::text || '.jpg';
$$;

revoke all on function public.get_my_profile_photo() from public, anon, authenticated;
grant execute on function public.get_my_profile_photo() to authenticated;

commit;

-- Rollback restores cleaner-only photo registration and keeps the live Storage
-- info correction. Existing photos and their registrations are retained.
-- begin;
--
-- drop function public.get_my_profile_photo();
--
-- create or replace function public.can_edit_staff_photo(object_name text)
-- returns boolean language sql stable security definer
-- set search_path = ''
-- set row_security = off
-- as $$
--   select exists (
--     select 1
--     from public.profiles caller
--     join public.profiles p on p.company_id = caller.company_id
--     where caller.id = auth.uid() and caller.is_active
--       and coalesce(auth.jwt()->>'is_anonymous', 'false') <> 'true'
--       and p.role = 'cleaner'
--       and (caller.id = p.id or caller.role = 'supervisor')
--       and p.id::text || '.jpg' = split_part(object_name, '/', 2)
--       and object_name = p.company_id::text || '/' || p.id::text || '.jpg'
--   );
-- $$;
--
-- create or replace function public.set_profile_photo(p_profile_id uuid, p_path text)
-- returns void language plpgsql security definer
-- set search_path = ''
-- set row_security = off
-- as $$
-- declare
--   v_company uuid;
--   v_version text;
-- begin
--   select p.company_id into v_company
--   from public.profiles p where p.id = p_profile_id and p.role = 'cleaner';
--
--   if v_company is null
--     or p_path is distinct from (v_company::text || '/' || p_profile_id::text || '.jpg')
--     or not public.can_edit_staff_photo(p_path) then
--     raise exception using errcode = '42501', message = 'Photo update is not permitted';
--   end if;
--
--   -- An overwrite gets a new Storage version and stays hidden from clients until
--   -- registered. Only the uploader can register that version.
--   select o.version into v_version from storage.objects o
--   where o.bucket_id = 'profile-photos' and o.name = p_path
--     and o.owner_id = auth.uid()::text
--     and to_jsonb(o)->>'archived_at' is null
--   for share;
--   if v_version is null then
--     raise exception using errcode = '42501', message = 'Upload the photo before registering it';
--   end if;
--
--   insert into public.worker_details (profile_id, company_id, photo_path, photo_set_by, photo_object_version)
--     values (p_profile_id, v_company, p_path, auth.uid(), v_version)
--   on conflict (profile_id) do update set
--     photo_path = excluded.photo_path,
--     photo_set_by = excluded.photo_set_by,
--     photo_object_version = excluded.photo_object_version,
--     updated_at = now()
--   where worker_details.company_id = excluded.company_id;
--   if not found then
--     raise exception using errcode = '42501', message = 'Photo update is not permitted';
--   end if;
-- end;
-- $$;
--
-- commit;
