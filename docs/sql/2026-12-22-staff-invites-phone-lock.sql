-- 2026-12-22 Fix found by Codex review: two sign-ups with different invites could both pass the
-- duplicate-phone check at the same moment. Adds (1) a transaction lock on the phone number so
-- sign-ups queue, and (2) a unique index on worker_details.phone_e164 as the hard backstop.
-- A unique violation on that index is reported as the same generic staff_signup_duplicate.
-- Live data checked first: 0 duplicate phone_e164 values in worker_details.
-- ROLLBACK: drop index public.worker_details_phone_e164_unique; then recreate staff_signup_complete
-- from docs/sql/2026-12-22-staff-invites.sql.

create unique index worker_details_phone_e164_unique on public.worker_details (phone_e164) where phone_e164 is not null;

create or replace function public.staff_signup_complete(
  p_signup_id uuid, p_user_id uuid, p_full_name text, p_phone text, p_language text, p_contact_email text,
  p_area_label text, p_area_latitude double precision, p_area_longitude double precision,
  p_station_id text, p_english_level integer, p_consent boolean) returns jsonb
language plpgsql volatile security definer set search_path = ''
as $$
declare
  v_signup public.staff_signups%rowtype;
  v_invite public.staff_invites%rowtype;
  v_name text := btrim(coalesce(p_full_name, ''));
  v_phone text;
  v_digits text;
  v_email text := nullif(btrim(coalesce(p_contact_email, '')), '');
  v_area text := nullif(btrim(coalesce(p_area_label, '')), '');
  v_pool_phone text;
  v_differs boolean := false;
begin
  select * into v_signup from public.staff_signups where id = p_signup_id for update;
  if not found or v_signup.status <> 'reserved' then
    raise exception using errcode = 'P0001', message = 'staff_signup_not_reserved';
  end if;
  select * into v_invite from public.staff_invites where id = v_signup.invite_id;
  if length(v_name) not between 2 and 80 or v_name ~ '[[:cntrl:]]' then
    raise exception using errcode = '22023', message = 'staff_signup_name';
  end if;
  if p_language is null or p_language not in ('en', 'es', 'pt') then
    raise exception using errcode = '22023', message = 'staff_signup_language';
  end if;
  if p_english_level is null or p_english_level not between 1 and 5 then
    raise exception using errcode = '22023', message = 'staff_signup_english';
  end if;
  if p_consent is distinct from true then
    raise exception using errcode = '22023', message = 'staff_signup_consent';
  end if;
  if v_area is not null and length(v_area) > 80 then
    raise exception using errcode = '22023', message = 'staff_signup_area';
  end if;
  v_phone := public.cover_normalize_phone(p_phone);
  if v_phone is null then
    raise exception using errcode = '22023', message = 'staff_signup_phone';
  end if;
  v_digits := regexp_replace(v_phone, '[^0-9]', '', 'g');
  perform pg_advisory_xact_lock(hashtext('mr-brush-staff-phone:' || v_digits));
  if exists (select 1 from public.profiles pr where regexp_replace(coalesce(pr.phone, ''), '[^0-9]', '', 'g') in (v_digits, '0' || substr(v_digits, 3)))
     or exists (select 1 from public.worker_details wd where wd.phone_e164 = v_phone)
     or exists (select 1 from public.cover_pool cp where cp.phone_e164 = v_phone and cp.id is distinct from v_invite.pool_id) then
    raise exception using errcode = 'P0001', message = 'staff_signup_duplicate';
  end if;

  begin
    insert into public.profiles (id, display_id, role, full_name, phone, language_preference, company_id, is_active,
                                 contract_type, contact_email)
    values (p_user_id, v_signup.display_id, 'cleaner', v_name, v_phone, p_language, v_invite.company_id, true,
            case v_invite.staff_type when 'replacement' then 'replacement' else 'contracted' end, v_email);

    insert into public.worker_details (profile_id, company_id, phone_e164, nearest_station_id, area_label,
                                       area_latitude, area_longitude, english_level, english_level_source,
                                       preferred_sms_language, sms_consent_at)
    values (p_user_id, v_invite.company_id, v_phone, nullif(btrim(coalesce(p_station_id, '')), ''), v_area,
            p_area_latitude, p_area_longitude, p_english_level, 'self', p_language, now());
  exception when unique_violation then
    raise exception using errcode = 'P0001', message = 'staff_signup_duplicate';
  end;

  if v_invite.pool_id is not null then
    select cp.phone_e164 into v_pool_phone from public.cover_pool cp where cp.id = v_invite.pool_id;
    v_differs := v_pool_phone is not null and v_pool_phone <> v_phone;
    update public.cover_pool set profile_id = p_user_id, phone_e164 = null
      where id = v_invite.pool_id and profile_id is null;
  end if;

  update public.staff_signups set status = 'completed', profile_id = p_user_id, completed_at = now(),
    phone_differs_from_pool = v_differs where id = p_signup_id;
  perform public.staff_bell(v_invite.company_id, false, null, 'staff_signup', p_user_id, v_signup.display_id, v_name);
  return jsonb_build_object('ok', true, 'display_id', v_signup.display_id);
end;
$$;

revoke all on function public.staff_signup_complete(uuid, uuid, text, text, text, text, text, double precision, double precision, text, integer, boolean) from public, anon, authenticated;
grant execute on function public.staff_signup_complete(uuid, uuid, text, text, text, text, text, double precision, double precision, text, integer, boolean) to service_role;
