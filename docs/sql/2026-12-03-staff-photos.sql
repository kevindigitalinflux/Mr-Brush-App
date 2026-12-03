-- Run as the migration owner with RLS bypass on the source tables. Requires the
-- Stage 1 worker_details table and Supabase Storage operation helpers.
begin;

insert into storage.buckets (id, name, public, allowed_mime_types)
values ('profile-photos', 'profile-photos', false, array['image/jpeg'])
on conflict (id) do update set public = false, allowed_mime_types = excluded.allowed_mime_types;

alter table public.worker_details
  add column photo_consent_at timestamptz,
  add column photo_set_by uuid references public.profiles(id) on delete set null,
  add column photo_object_version text;

-- Both the roster and photo policy use the same membership and schedule rules.
create function public.client_staff_shifts()
returns table (profile_id uuid, scheduled_date date)
language sql stable security definer
set search_path = ''
set row_security = off
as $$
  select distinct p.id, j.scheduled_date
  from public.client_org_members m
  join public.profiles caller on caller.id = m.profile_id and caller.role = 'client'
  join public.facilities f on f.org_id = m.org_id
  join public.jobs j on j.facility_id = f.id
  join public.job_zones z on z.job_id = j.id
  join public.profiles p on p.id = z.cleaner_id and p.company_id = f.company_id
  where m.profile_id = auth.uid()
    and coalesce(auth.jwt()->>'is_anonymous', 'false') <> 'true'
    and p.role = 'cleaner'
    and j.status <> 'cancelled' and z.status <> 'deleted'
    and j.scheduled_date between (now() at time zone 'Europe/London')::date - 7
                             and (now() at time zone 'Europe/London')::date + 14;
$$;

create function public.can_edit_staff_photo(object_name text)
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
      and p.role = 'cleaner'
      and (caller.id = p.id or caller.role = 'supervisor')
      and p.id::text || '.jpg' = split_part(object_name, '/', 2)
      and object_name = p.company_id::text || '/' || p.id::text || '.jpg'
  );
$$;

create function public.set_profile_photo(p_profile_id uuid, p_path text, p_consent boolean)
returns void language plpgsql security definer
set search_path = ''
set row_security = off
as $$
declare
  v_company uuid;
  v_version text;
begin
  select p.company_id into v_company
  from public.profiles p where p.id = p_profile_id and p.role = 'cleaner';

  if p_consent is distinct from true or v_company is null
    or p_path is distinct from (v_company::text || '/' || p_profile_id::text || '.jpg')
    or not public.can_edit_staff_photo(p_path) then
    raise exception using errcode = '42501', message = 'Photo update is not permitted';
  end if;

  -- An overwrite has a new Storage version and is hidden until separately
  -- consented to. Only the uploader can attest to the bytes they uploaded.
  select o.version into v_version from storage.objects o
  where o.bucket_id = 'profile-photos' and o.name = p_path
    and o.owner_id = auth.uid()::text
    and to_jsonb(o)->>'archived_at' is null
  for share;
  if v_version is null then
    raise exception using errcode = '42501', message = 'Upload the photo before recording consent';
  end if;

  insert into public.worker_details (profile_id, company_id, photo_path, photo_consent_at, photo_set_by, photo_object_version)
    values (p_profile_id, v_company, p_path, now(), auth.uid(), v_version)
  on conflict (profile_id) do update set
    photo_path = excluded.photo_path,
    photo_consent_at = excluded.photo_consent_at,
    photo_set_by = excluded.photo_set_by,
    photo_object_version = excluded.photo_object_version,
    updated_at = now()
  where worker_details.company_id = excluded.company_id;
  if not found then
    raise exception using errcode = '42501', message = 'Photo update is not permitted';
  end if;
end;
$$;

create function public.can_view_staff_photo(object_name text)
returns boolean language sql stable security definer
set search_path = ''
set row_security = off
as $$
  select public.can_edit_staff_photo(object_name)
    or exists (
      select 1
      from public.client_staff_shifts() s
      join public.worker_details wd on wd.profile_id = s.profile_id
      join public.profiles p on p.id = s.profile_id and p.company_id = wd.company_id
      join storage.objects o on o.bucket_id = 'profile-photos' and o.name = wd.photo_path
        and o.version = wd.photo_object_version
        and to_jsonb(o)->>'archived_at' is null
      where wd.photo_consent_at is not null and o.name = object_name
        and o.name = p.company_id::text || '/' || p.id::text || '.jpg'
    );
$$;

create function public.client_facility_team()
returns table (profile_id uuid, full_name text, photo_path text, is_cover boolean, next_shift_date date, on_site_today boolean)
language plpgsql stable security definer
set search_path = ''
set row_security = off
as $$
declare
  v_today date := (now() at time zone 'Europe/London')::date;
begin
  if coalesce(auth.jwt()->>'is_anonymous', 'false') = 'true'
    or not exists (select 1 from public.profiles caller where caller.id = auth.uid() and caller.role = 'client') then
    raise exception using errcode = '42501', message = 'Client account required';
  end if;

  return query
  select p.id, p.full_name::text, o.name, coalesce(p.contract_type = 'replacement', false),
    min(s.scheduled_date) filter (where s.scheduled_date >= v_today), bool_or(s.scheduled_date = v_today)
  from public.client_staff_shifts() s
  join public.profiles p on p.id = s.profile_id
  left join public.worker_details wd on wd.profile_id = p.id and wd.company_id = p.company_id
    and wd.photo_consent_at is not null
  left join storage.objects o on o.bucket_id = 'profile-photos' and o.name = wd.photo_path
    and o.version = wd.photo_object_version
    and to_jsonb(o)->>'archived_at' is null
    and o.name = p.company_id::text || '/' || p.id::text || '.jpg'
  group by p.id, p.full_name, o.name, p.contract_type
  order by lower(p.full_name), p.id;
end;
$$;

revoke all on function public.client_staff_shifts(), public.can_edit_staff_photo(text),
  public.can_view_staff_photo(text), public.set_profile_photo(uuid, text, boolean),
  public.client_facility_team() from public, anon, authenticated;
grant execute on function public.can_edit_staff_photo(text), public.can_view_staff_photo(text),
  public.set_profile_photo(uuid, text, boolean), public.client_facility_team() to authenticated;

drop policy if exists "profile photos rollback quarantine" on storage.objects;

create policy "profile photos select" on storage.objects for select to authenticated
  using (bucket_id = 'profile-photos');
create policy "profile photos insert" on storage.objects for insert to authenticated
  with check (bucket_id = 'profile-photos');
create policy "profile photos update" on storage.objects for update to authenticated
  using (bucket_id = 'profile-photos') with check (bucket_id = 'profile-photos');

-- This guard also covers any broader existing policies. Downloads check current
-- consent and assignments on every request. Signing, listing, moving and deletion
-- are denied. Storage needs SELECT permission during an upsert.
create policy "profile photos scope" on storage.objects as restrictive for all to authenticated, anon
  using (case
    when bucket_id <> 'profile-photos' then true
    when auth.uid() is null then false
    when storage.allow_only_operation('storage.object.get_authenticated')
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

commit;

-- Rollback leaves stored JPEGs in a private, quarantined bucket. Remove objects
-- via the Storage API only if an administrator separately approves disposal.
-- begin;
-- drop policy "profile photos scope" on storage.objects;
-- drop policy "profile photos update" on storage.objects;
-- drop policy "profile photos insert" on storage.objects;
-- drop policy "profile photos select" on storage.objects;
-- create policy "profile photos rollback quarantine" on storage.objects as restrictive for all
--   to authenticated, anon using (bucket_id <> 'profile-photos') with check (bucket_id <> 'profile-photos');
-- drop function public.client_facility_team();
-- drop function public.can_view_staff_photo(text);
-- drop function public.set_profile_photo(uuid, text, boolean);
-- drop function public.can_edit_staff_photo(text);
-- drop function public.client_staff_shifts();
-- update public.worker_details set photo_path = null where photo_consent_at is not null;
-- alter table public.worker_details drop column photo_object_version, drop column photo_set_by, drop column photo_consent_at;
-- commit;
