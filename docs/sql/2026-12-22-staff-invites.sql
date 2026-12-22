-- 2026-12-22 Staff invite links and password reset links: database layer.
-- Written by Claude (Sonnet 5.5), reviewed against the live schema on 2026-12-22.
-- Brief: docs/briefs/2026-12-22-staff-invite-links.md
--
-- What this adds (nothing existing is changed except two new columns on worker_details):
--   staff_invites, staff_signups, staff_signup_attempts   (private tables, RLS on, no policies)
--   service-role functions called by the staff-signup edge function (anon and authenticated cannot run them)
--   supervisor functions called by the app (authenticated only, supervisors of the company only)
-- The raw link token exists only in the response to the supervisor who creates the link and in the link
-- itself. The database stores only its sha256 (hex). Passwords never touch the database layer here: the
-- edge function sets them through the Supabase Auth admin API.
--
-- Apply as one script. To undo, run the ROLLBACK block at the end of this file.

-- ---------------------------------------------------------------------------------------------------
-- 1. New columns on worker_details
-- ---------------------------------------------------------------------------------------------------
alter table public.worker_details
  add column if not exists english_level_source text,
  add column if not exists sms_consent_at timestamptz;

alter table public.worker_details
  add constraint worker_details_english_level_source_check
  check (english_level_source is null or english_level_source in ('self', 'supervisor'));

-- The table uses column-level grants: new columns need their own grant.
grant select (english_level_source, sms_consent_at) on public.worker_details to authenticated;

-- ---------------------------------------------------------------------------------------------------
-- 2. Tables
-- ---------------------------------------------------------------------------------------------------
create table public.staff_invites (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id),
  kind text not null check (kind in ('personal', 'shared', 'reset')),
  staff_type text check (staff_type in ('permanent', 'replacement')),
  language text not null default 'en' check (language in ('en', 'es', 'pt')),
  label text check (label is null or length(label) <= 60),
  pool_id uuid references public.cover_pool(id) on delete set null,
  profile_id uuid references public.profiles(id) on delete cascade,
  token_hash text not null unique check (token_hash ~ '^[0-9a-f]{64}$'),
  expires_at timestamptz not null,
  max_uses integer not null check (max_uses between 1 and 10),
  uses integer not null default 0,
  status text not null default 'active' check (status in ('active', 'cancelled')),
  created_by uuid not null references public.profiles(id),
  created_at timestamptz not null default now(),
  constraint staff_invites_uses_check check (uses >= 0 and uses <= max_uses),
  constraint staff_invites_life_check check (expires_at > created_at and expires_at <= created_at + interval '7 days'),
  constraint staff_invites_shape_check check (
    (kind = 'reset' and profile_id is not null and staff_type is null and pool_id is null and max_uses = 1)
    or (kind in ('personal', 'shared') and profile_id is null and staff_type is not null)),
  constraint staff_invites_personal_check check (kind <> 'personal' or max_uses = 1),
  constraint staff_invites_pool_check check (pool_id is null or kind = 'personal')
);
create index staff_invites_company_idx on public.staff_invites (company_id, created_at desc);
create index staff_invites_pool_idx on public.staff_invites (pool_id) where pool_id is not null;
create index staff_invites_profile_idx on public.staff_invites (profile_id) where profile_id is not null;

create table public.staff_signups (
  id uuid primary key default gen_random_uuid(),
  invite_id uuid not null references public.staff_invites(id) on delete cascade,
  display_id text not null check (display_id ~ '^(C[0-9]{4}|R[0-9]{3})$'),
  status text not null default 'reserved' check (status in ('reserved', 'completed', 'released')),
  profile_id uuid references public.profiles(id) on delete set null,
  phone_differs_from_pool boolean not null default false,
  created_at timestamptz not null default now(),
  completed_at timestamptz
);
-- A reserved or completed ID can never be handed out again; a released one can.
create unique index staff_signups_display_live_idx on public.staff_signups (display_id) where status <> 'released';
create index staff_signups_invite_idx on public.staff_signups (invite_id);

create table public.staff_signup_attempts (
  id bigint generated always as identity primary key,
  ip_hash text not null check (ip_hash ~ '^[0-9a-f]{64}$'),
  action text not null check (length(action) between 1 and 30),
  subject_hash text check (subject_hash is null or subject_hash ~ '^[0-9a-f]{64}$'),
  at timestamptz not null default now()
);
create index staff_signup_attempts_ip_idx on public.staff_signup_attempts (ip_hash, action, at);
create index staff_signup_attempts_subject_idx on public.staff_signup_attempts (subject_hash, action, at) where subject_hash is not null;
create index staff_signup_attempts_at_idx on public.staff_signup_attempts (at);

alter table public.staff_invites enable row level security;
alter table public.staff_signups enable row level security;
alter table public.staff_signup_attempts enable row level security;
-- No policies on purpose: nobody reads or writes these tables directly. Everything goes through the functions below.
revoke all on public.staff_invites, public.staff_signups, public.staff_signup_attempts from public, anon, authenticated;

-- ---------------------------------------------------------------------------------------------------
-- 3. Internal helpers (nobody can call these directly)
-- ---------------------------------------------------------------------------------------------------
create function public.staff_new_token() returns text
language plpgsql volatile security definer set search_path = ''
as $$
declare
  v_alphabet constant text := '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz';
  v_out text := '';
  v_bytes bytea;
  v_byte integer;
  v_i integer;
begin
  while length(v_out) < 22 loop
    v_bytes := extensions.gen_random_bytes(32);
    for v_i in 0..31 loop
      v_byte := get_byte(v_bytes, v_i);
      -- 248 = 4 x 62: discard higher bytes so every character is equally likely.
      if v_byte < 248 then
        v_out := v_out || substr(v_alphabet, (v_byte % 62) + 1, 1);
        exit when length(v_out) = 22;
      end if;
    end loop;
  end loop;
  return v_out;
end;
$$;

create function public.staff_is_manager() returns boolean
language sql stable security definer set search_path = ''
as $$
  select coalesce(auth.uid() = any (s.extra_recipient_ids), false) from public.notification_settings s limit 1
$$;

create function public.staff_invite_state(p_status text, p_uses integer, p_max integer, p_expires timestamptz) returns text
language sql stable set search_path = ''
as $$
  select case
    when p_status = 'cancelled' then 'cancelled'
    when p_uses >= p_max then 'used'
    when p_expires <= now() then 'expired'
    else 'active' end
$$;

-- Bell rows for supervisors (all active supervisors of the company, or only managers).
create function public.staff_bell(p_company uuid, p_managers_only boolean, p_exclude uuid, p_type text,
                                  p_profile uuid, p_display_id text, p_name text) returns void
language plpgsql volatile security definer set search_path = ''
as $$
begin
  insert into public.notifications (user_id, title, message, metadata)
  select r.id,
    case p_type
      when 'staff_signup' then case r.language_preference when 'es' then 'Nuevo personal registrado' when 'pt' then 'Nova pessoa registada' else 'New staff signed up' end
      else case r.language_preference when 'es' then 'Restablecimiento de contraseña solicitado' when 'pt' then 'Pedido de redefinição de palavra-passe' else 'Password reset requested' end
    end,
    case p_type
      when 'staff_signup' then case r.language_preference
        when 'es' then p_display_id || ' ' || p_name || ' ha creado su cuenta y necesita un lugar de trabajo.'
        when 'pt' then p_display_id || ' ' || p_name || ' criou a conta e precisa de um local de trabalho.'
        else p_display_id || ' ' || p_name || ' has set up an account and needs a site.' end
      else case r.language_preference
        when 'es' then p_display_id || ' ' || p_name || ' pidió restablecer la contraseña. Abre su perfil en Trabajadores y envía un enlace.'
        when 'pt' then p_display_id || ' ' || p_name || ' pediu para redefinir a palavra-passe. Abra o perfil em Trabalhadores e envie um link.'
        else p_display_id || ' ' || p_name || ' asked for a password reset. Open their profile in Workers and send a reset link.' end
    end,
    jsonb_build_object('type', p_type, 'profile_id', p_profile, 'display_id', p_display_id)
  from public.profiles r
  where r.company_id = p_company and r.role = 'supervisor' and r.is_active
    and r.id is distinct from p_exclude
    and (not p_managers_only or r.id = any (coalesce((select s.extra_recipient_ids from public.notification_settings s limit 1), '{}')));
end;
$$;

-- ---------------------------------------------------------------------------------------------------
-- 4. Service-role functions (called only by the staff-signup edge function)
-- ---------------------------------------------------------------------------------------------------
-- Records an attempt and says whether the caller is still inside the limits. Hashes only, never raw IPs.
create function public.staff_attempt(p_ip_hash text, p_action text, p_limit integer,
                                     p_subject_hash text default null, p_subject_limit integer default null) returns boolean
language plpgsql volatile security definer set search_path = ''
as $$
declare
  v_ip_count integer;
  v_subject_count integer;
begin
  if p_ip_hash is null or p_ip_hash !~ '^[0-9a-f]{64}$' or p_action is null or length(p_action) not between 1 and 30
     or p_limit is null or p_limit < 1 or (p_subject_hash is not null and p_subject_hash !~ '^[0-9a-f]{64}$') then
    return false;
  end if;
  delete from public.staff_signup_attempts where at < now() - interval '2 days';
  insert into public.staff_signup_attempts (ip_hash, action, subject_hash) values (p_ip_hash, p_action, p_subject_hash);
  select count(*) into v_ip_count from public.staff_signup_attempts
    where ip_hash = p_ip_hash and action = p_action and at > now() - interval '1 hour';
  if v_ip_count > p_limit then
    return false;
  end if;
  if p_subject_hash is not null and p_subject_limit is not null then
    select count(*) into v_subject_count from public.staff_signup_attempts
      where subject_hash = p_subject_hash and action = p_action and at > now() - interval '1 hour';
    if v_subject_count > p_subject_limit then
      return false;
    end if;
  end if;
  return true;
end;
$$;

-- Looks at a token without using it. Unknown, expired, used and cancelled all give the same answer.
create function public.staff_invite_peek(p_token_hash text) returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare
  v_invite public.staff_invites%rowtype;
  v_display text;
begin
  if p_token_hash is null or p_token_hash !~ '^[0-9a-f]{64}$' then
    return jsonb_build_object('ok', false);
  end if;
  select * into v_invite from public.staff_invites where token_hash = p_token_hash;
  if not found or public.staff_invite_state(v_invite.status, v_invite.uses, v_invite.max_uses, v_invite.expires_at) <> 'active' then
    return jsonb_build_object('ok', false);
  end if;
  if v_invite.kind = 'reset' then
    select p.display_id into v_display from public.profiles p
      where p.id = v_invite.profile_id and p.is_active and p.role in ('cleaner', 'supervisor');
    if v_display is null then
      return jsonb_build_object('ok', false);
    end if;
    return jsonb_build_object('ok', true, 'kind', 'reset', 'language', v_invite.language, 'display_id', v_display);
  end if;
  return jsonb_build_object('ok', true, 'kind', v_invite.kind, 'staff_type', v_invite.staff_type, 'language', v_invite.language);
end;
$$;

-- Uses one place on an invite and reserves the next free Mr Brush ID. Release it if account creation fails.
create function public.staff_signup_reserve(p_token_hash text) returns jsonb
language plpgsql volatile security definer set search_path = ''
as $$
declare
  v_invite public.staff_invites%rowtype;
  v_prefix text;
  v_digits integer;
  v_max integer;
  v_next integer;
  v_display text;
  v_signup uuid;
begin
  if p_token_hash is null or p_token_hash !~ '^[0-9a-f]{64}$' then
    return jsonb_build_object('ok', false);
  end if;
  select * into v_invite from public.staff_invites where token_hash = p_token_hash for update;
  if not found or v_invite.kind not in ('personal', 'shared')
     or public.staff_invite_state(v_invite.status, v_invite.uses, v_invite.max_uses, v_invite.expires_at) <> 'active' then
    return jsonb_build_object('ok', false);
  end if;

  perform pg_advisory_xact_lock(hashtext('mr-brush-staff-display-id'));
  v_prefix := case v_invite.staff_type when 'replacement' then 'R' else 'C' end;
  v_digits := case v_invite.staff_type when 'replacement' then 3 else 4 end;
  select coalesce(max(n), 0) into v_max from (
    select substr(display_id, 2)::integer as n from public.profiles
      where display_id ~ format('^%s[0-9]{%s}$', v_prefix, v_digits)
    union all
    select substr(display_id, 2)::integer from public.staff_signups
      where status <> 'released' and display_id ~ format('^%s[0-9]{%s}$', v_prefix, v_digits)
    union all
    select substr(upper(split_part(email, '@', 1)), 2)::integer from auth.users
      where email like '%@internal.mrbrush.app' and upper(split_part(email, '@', 1)) ~ format('^%s[0-9]{%s}$', v_prefix, v_digits)
  ) ids;
  v_next := v_max + 1;
  if v_next > power(10, v_digits)::integer - 1 then
    raise exception using errcode = '54000', message = 'No free Mr Brush IDs left for this type';
  end if;
  v_display := v_prefix || lpad(v_next::text, v_digits, '0');

  update public.staff_invites set uses = uses + 1 where id = v_invite.id;
  insert into public.staff_signups (invite_id, display_id) values (v_invite.id, v_display) returning id into v_signup;
  return jsonb_build_object('ok', true, 'signup_id', v_signup, 'display_id', v_display, 'language', v_invite.language,
                            'staff_type', v_invite.staff_type);
end;
$$;

-- Gives the use back when the account could not be created (the edge function deletes the half-made login first).
create function public.staff_signup_release(p_signup_id uuid) returns void
language plpgsql volatile security definer set search_path = ''
as $$
declare
  v_invite uuid;
begin
  update public.staff_signups set status = 'released'
    where id = p_signup_id and status = 'reserved' returning invite_id into v_invite;
  if v_invite is not null then
    update public.staff_invites set uses = greatest(uses - 1, 0) where id = v_invite;
  end if;
end;
$$;

-- Creates the profile and details for an auth user the edge function has just made.
create function public.staff_signup_complete(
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
  -- One person, one account: refuse a number already used anywhere (a pool row belonging to this invite is fine).
  v_digits := regexp_replace(v_phone, '[^0-9]', '', 'g');
  if exists (select 1 from public.profiles pr where regexp_replace(coalesce(pr.phone, ''), '[^0-9]', '', 'g') in (v_digits, '0' || substr(v_digits, 3)))
     or exists (select 1 from public.worker_details wd where wd.phone_e164 = v_phone)
     or exists (select 1 from public.cover_pool cp where cp.phone_e164 = v_phone and cp.id is distinct from v_invite.pool_id) then
    raise exception using errcode = 'P0001', message = 'staff_signup_duplicate';
  end if;

  insert into public.profiles (id, display_id, role, full_name, phone, language_preference, company_id, is_active,
                               contract_type, contact_email)
  values (p_user_id, v_signup.display_id, 'cleaner', v_name, v_phone, p_language, v_invite.company_id, true,
          case v_invite.staff_type when 'replacement' then 'replacement' else 'contracted' end, v_email);

  insert into public.worker_details (profile_id, company_id, phone_e164, nearest_station_id, area_label,
                                     area_latitude, area_longitude, english_level, english_level_source,
                                     preferred_sms_language, sms_consent_at)
  values (p_user_id, v_invite.company_id, v_phone, nullif(btrim(coalesce(p_station_id, '')), ''), v_area,
          p_area_latitude, p_area_longitude, p_english_level, 'self', p_language, now());

  if v_invite.pool_id is not null then
    select cp.phone_e164 into v_pool_phone from public.cover_pool cp where cp.id = v_invite.pool_id;
    v_differs := v_pool_phone is not null and v_pool_phone <> v_phone;
    -- A pool row linked to an account keeps no phone of its own (table rule); the profile holds it.
    update public.cover_pool set profile_id = p_user_id, phone_e164 = null
      where id = v_invite.pool_id and profile_id is null;
  end if;

  update public.staff_signups set status = 'completed', profile_id = p_user_id, completed_at = now(),
    phone_differs_from_pool = v_differs where id = p_signup_id;
  perform public.staff_bell(v_invite.company_id, false, null, 'staff_signup', p_user_id, v_signup.display_id, v_name);
  return jsonb_build_object('ok', true, 'display_id', v_signup.display_id);
end;
$$;

-- Password reset: use the one place on a reset link; give it back if the password change fails.
create function public.staff_reset_begin(p_token_hash text) returns jsonb
language plpgsql volatile security definer set search_path = ''
as $$
declare
  v_invite public.staff_invites%rowtype;
begin
  if p_token_hash is null or p_token_hash !~ '^[0-9a-f]{64}$' then
    return jsonb_build_object('ok', false);
  end if;
  select * into v_invite from public.staff_invites where token_hash = p_token_hash for update;
  if not found or v_invite.kind <> 'reset'
     or public.staff_invite_state(v_invite.status, v_invite.uses, v_invite.max_uses, v_invite.expires_at) <> 'active'
     or not exists (select 1 from public.profiles p where p.id = v_invite.profile_id and p.is_active and p.role in ('cleaner', 'supervisor')) then
    return jsonb_build_object('ok', false);
  end if;
  update public.staff_invites set uses = uses + 1 where id = v_invite.id;
  return jsonb_build_object('ok', true, 'invite_id', v_invite.id, 'profile_id', v_invite.profile_id);
end;
$$;

create function public.staff_reset_fail(p_invite_id uuid) returns void
language sql volatile security definer set search_path = ''
as $$
  update public.staff_invites set uses = greatest(uses - 1, 0) where id = p_invite_id and kind = 'reset'
$$;

-- "Forgot password": always returns nothing. If the ID exists, the right supervisors get a bell row.
create function public.staff_forgot_password(p_display_id text) returns void
language plpgsql volatile security definer set search_path = ''
as $$
declare
  v_id text := upper(btrim(coalesce(p_display_id, '')));
  v_profile public.profiles%rowtype;
begin
  if v_id !~ '^(C[0-9]{4}|R[0-9]{3}|S[0-9]{4})$' then
    return;
  end if;
  select * into v_profile from public.profiles where display_id = v_id and is_active and role in ('cleaner', 'supervisor');
  if not found then
    return;
  end if;
  -- One notice per person per hour, so nobody can spam supervisors.
  if exists (select 1 from public.notifications n join public.profiles r on r.id = n.user_id
             where r.company_id = v_profile.company_id and n.created_at > now() - interval '1 hour'
               and n.metadata->>'type' = 'password_reset_request' and n.metadata->>'profile_id' = v_profile.id::text) then
    return;
  end if;
  perform public.staff_bell(v_profile.company_id, v_profile.role = 'supervisor', v_profile.id,
                            'password_reset_request', v_profile.id, v_profile.display_id, coalesce(v_profile.full_name, ''));
end;
$$;

-- ---------------------------------------------------------------------------------------------------
-- 5. Supervisor functions (called by the app; supervisors of the company only)
-- ---------------------------------------------------------------------------------------------------
create function public.staff_invite_permissions() returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
begin
  perform public.cover_supervisor_company();
  return jsonb_build_object('can_shared', public.staff_is_manager(), 'can_reset_supervisors', public.staff_is_manager());
end;
$$;

create function public.supervisor_create_staff_invite(
  p_kind text, p_staff_type text, p_language text, p_label text default null, p_pool_id uuid default null,
  p_expires_hours integer default null, p_max_uses integer default null) returns jsonb
language plpgsql volatile security definer set search_path = ''
as $$
declare
  v_company uuid := public.cover_supervisor_company();
  v_label text := nullif(btrim(coalesce(p_label, '')), '');
  v_hours integer;
  v_max integer;
  v_token text;
  v_id uuid;
  v_expires timestamptz;
  v_pool_name text;
begin
  if p_kind not in ('personal', 'shared') then
    raise exception using errcode = '22023', message = 'Invalid invite type';
  end if;
  if p_staff_type not in ('permanent', 'replacement') then
    raise exception using errcode = '22023', message = 'Invalid staff type';
  end if;
  if p_language not in ('en', 'es', 'pt') then
    raise exception using errcode = '22023', message = 'Invalid language';
  end if;
  if v_label is not null and length(v_label) > 60 then
    raise exception using errcode = '22023', message = 'Label too long';
  end if;
  if p_kind = 'shared' and not public.staff_is_manager() then
    raise exception using errcode = '42501', message = 'Only managers can create shared links';
  end if;
  v_hours := coalesce(p_expires_hours, case when p_kind = 'shared' then 24 else 168 end);
  if v_hours < 1 or v_hours > 168 then
    raise exception using errcode = '22023', message = 'Expiry must be between 1 and 168 hours';
  end if;
  v_max := case when p_kind = 'personal' then 1 else coalesce(p_max_uses, 10) end;
  if v_max < 1 or v_max > 10 then
    raise exception using errcode = '22023', message = 'Uses must be between 1 and 10';
  end if;
  if p_pool_id is not null then
    if p_kind <> 'personal' then
      raise exception using errcode = '22023', message = 'A cover contact can only be linked to a personal invite';
    end if;
    select cp.full_name into v_pool_name from public.cover_pool cp
      where cp.id = p_pool_id and cp.company_id = v_company and cp.profile_id is null;
    if not found then
      raise exception using errcode = '22023', message = 'Cover contact not available';
    end if;
    v_label := coalesce(v_label, left(v_pool_name, 60));
    update public.staff_invites set status = 'cancelled' where pool_id = p_pool_id and status = 'active';
  end if;
  v_token := public.staff_new_token();
  insert into public.staff_invites (company_id, kind, staff_type, language, label, pool_id, token_hash,
                                    expires_at, max_uses, created_by)
  values (v_company, p_kind, p_staff_type, p_language, v_label, p_pool_id,
          encode(extensions.digest(v_token, 'sha256'), 'hex'),
          now() + make_interval(hours => v_hours), v_max, auth.uid())
  returning id, expires_at into v_id, v_expires;
  return jsonb_build_object('id', v_id, 'token', v_token, 'expires_at', v_expires);
end;
$$;

create function public.supervisor_create_reset_link(p_profile_id uuid) returns jsonb
language plpgsql volatile security definer set search_path = ''
as $$
declare
  v_company uuid := public.cover_supervisor_company();
  v_target public.profiles%rowtype;
  v_token text;
  v_id uuid;
  v_expires timestamptz;
begin
  select * into v_target from public.profiles
    where id = p_profile_id and company_id = v_company and is_active and role in ('cleaner', 'supervisor');
  if not found then
    raise exception using errcode = '42501', message = 'This person cannot be reset from here';
  end if;
  if v_target.role = 'supervisor' and not public.staff_is_manager() then
    raise exception using errcode = '42501', message = 'Only managers can reset a supervisor';
  end if;
  update public.staff_invites set status = 'cancelled' where profile_id = p_profile_id and kind = 'reset' and status = 'active';
  v_token := public.staff_new_token();
  insert into public.staff_invites (company_id, kind, language, label, profile_id, token_hash, expires_at, max_uses, created_by)
  values (v_company, 'reset', coalesce(v_target.language_preference, 'en'), left(coalesce(v_target.full_name, v_target.display_id), 60),
          p_profile_id, encode(extensions.digest(v_token, 'sha256'), 'hex'), now() + interval '24 hours', 1, auth.uid())
  returning id, expires_at into v_id, v_expires;
  return jsonb_build_object('id', v_id, 'token', v_token, 'expires_at', v_expires,
                            'display_id', v_target.display_id, 'full_name', v_target.full_name,
                            'language', coalesce(v_target.language_preference, 'en'));
end;
$$;

create function public.supervisor_cancel_staff_invite(p_invite_id uuid) returns void
language plpgsql volatile security definer set search_path = ''
as $$
declare
  v_company uuid := public.cover_supervisor_company();
  v_kind text;
begin
  select kind into v_kind from public.staff_invites where id = p_invite_id and company_id = v_company;
  if not found then
    raise exception using errcode = '42501', message = 'Invite not found';
  end if;
  if v_kind = 'shared' and not public.staff_is_manager() then
    raise exception using errcode = '42501', message = 'Only managers can cancel shared links';
  end if;
  update public.staff_invites set status = 'cancelled' where id = p_invite_id and status = 'active';
end;
$$;

create function public.supervisor_list_staff_invites() returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare
  v_company uuid := public.cover_supervisor_company();
begin
  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'id', i.id, 'kind', i.kind, 'staff_type', i.staff_type, 'language', i.language, 'label', i.label,
      'state', public.staff_invite_state(i.status, i.uses, i.max_uses, i.expires_at),
      'uses', i.uses, 'max_uses', i.max_uses, 'expires_at', i.expires_at, 'created_at', i.created_at,
      'created_by_name', cb.full_name, 'target_display_id', tp.display_id, 'target_name', tp.full_name,
      'signups', (select coalesce(jsonb_agg(sp.display_id order by sp.created_at), '[]'::jsonb)
                  from public.staff_signups sp where sp.invite_id = i.id and sp.status = 'completed'),
      'phone_differs_from_pool', exists (select 1 from public.staff_signups sp where sp.invite_id = i.id and sp.phone_differs_from_pool)
    ) order by i.created_at desc)
    from public.staff_invites i
    join public.profiles cb on cb.id = i.created_by
    left join public.profiles tp on tp.id = i.profile_id
    where i.company_id = v_company and i.created_at > now() - interval '90 days'
  ), '[]'::jsonb);
end;
$$;

create function public.supervisor_unassigned_new_staff() returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare
  v_company uuid := public.cover_supervisor_company();
begin
  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'profile_id', p.id, 'display_id', p.display_id, 'full_name', p.full_name, 'contract_type', p.contract_type,
      'language', p.language_preference, 'area_label', wd.area_label, 'english_level', wd.english_level,
      'english_level_source', wd.english_level_source, 'created_at', p.created_at,
      'right_to_work_recorded', wd.right_to_work_checked_at is not null
    ) order by p.created_at desc)
    from public.staff_signups sp
    join public.profiles p on p.id = sp.profile_id and p.is_active and p.company_id = v_company
    left join public.worker_details wd on wd.profile_id = p.id
    where sp.status = 'completed'
      and not exists (select 1 from public.cleaner_facility_hours h where h.cleaner_id = p.id)
      and not exists (select 1 from public.recurring_schedule_assignments a
                      where a.cleaner_id = p.id and (a.end_date is null or a.end_date >= current_date))
      and not exists (select 1 from public.job_zones z where z.cleaner_id = p.id and z.status <> 'deleted')
  ), '[]'::jsonb);
end;
$$;

-- ---------------------------------------------------------------------------------------------------
-- 6. Who may run what
-- ---------------------------------------------------------------------------------------------------
revoke all on function public.staff_new_token() from public, anon, authenticated;
revoke all on function public.staff_is_manager() from public, anon, authenticated;
revoke all on function public.staff_invite_state(text, integer, integer, timestamptz) from public, anon, authenticated;
revoke all on function public.staff_bell(uuid, boolean, uuid, text, uuid, text, text) from public, anon, authenticated;

revoke all on function public.staff_attempt(text, text, integer, text, integer) from public, anon, authenticated;
revoke all on function public.staff_invite_peek(text) from public, anon, authenticated;
revoke all on function public.staff_signup_reserve(text) from public, anon, authenticated;
revoke all on function public.staff_signup_release(uuid) from public, anon, authenticated;
revoke all on function public.staff_signup_complete(uuid, uuid, text, text, text, text, text, double precision, double precision, text, integer, boolean) from public, anon, authenticated;
revoke all on function public.staff_reset_begin(text) from public, anon, authenticated;
revoke all on function public.staff_reset_fail(uuid) from public, anon, authenticated;
revoke all on function public.staff_forgot_password(text) from public, anon, authenticated;
grant execute on function public.staff_attempt(text, text, integer, text, integer) to service_role;
grant execute on function public.staff_invite_peek(text) to service_role;
grant execute on function public.staff_signup_reserve(text) to service_role;
grant execute on function public.staff_signup_release(uuid) to service_role;
grant execute on function public.staff_signup_complete(uuid, uuid, text, text, text, text, text, double precision, double precision, text, integer, boolean) to service_role;
grant execute on function public.staff_reset_begin(text) to service_role;
grant execute on function public.staff_reset_fail(uuid) to service_role;
grant execute on function public.staff_forgot_password(text) to service_role;

revoke all on function public.staff_invite_permissions() from public, anon, authenticated;
revoke all on function public.supervisor_create_staff_invite(text, text, text, text, uuid, integer, integer) from public, anon, authenticated;
revoke all on function public.supervisor_create_reset_link(uuid) from public, anon, authenticated;
revoke all on function public.supervisor_cancel_staff_invite(uuid) from public, anon, authenticated;
revoke all on function public.supervisor_list_staff_invites() from public, anon, authenticated;
revoke all on function public.supervisor_unassigned_new_staff() from public, anon, authenticated;
grant execute on function public.staff_invite_permissions() to authenticated;
grant execute on function public.supervisor_create_staff_invite(text, text, text, text, uuid, integer, integer) to authenticated;
grant execute on function public.supervisor_create_reset_link(uuid) to authenticated;
grant execute on function public.supervisor_cancel_staff_invite(uuid) to authenticated;
grant execute on function public.supervisor_list_staff_invites() to authenticated;
grant execute on function public.supervisor_unassigned_new_staff() to authenticated;

-- ---------------------------------------------------------------------------------------------------
-- ROLLBACK (run only to undo; nothing here is run by the script above). Accounts already created by
-- invite links are NOT removed: deactivate them by hand if needed.
-- ---------------------------------------------------------------------------------------------------
-- drop function if exists public.supervisor_unassigned_new_staff();
-- drop function if exists public.supervisor_list_staff_invites();
-- drop function if exists public.supervisor_cancel_staff_invite(uuid);
-- drop function if exists public.supervisor_create_reset_link(uuid);
-- drop function if exists public.supervisor_create_staff_invite(text, text, text, text, uuid, integer, integer);
-- drop function if exists public.staff_invite_permissions();
-- drop function if exists public.staff_forgot_password(text);
-- drop function if exists public.staff_reset_fail(uuid);
-- drop function if exists public.staff_reset_begin(text);
-- drop function if exists public.staff_signup_complete(uuid, uuid, text, text, text, text, text, double precision, double precision, text, integer, boolean);
-- drop function if exists public.staff_signup_release(uuid);
-- drop function if exists public.staff_signup_reserve(text);
-- drop function if exists public.staff_invite_peek(text);
-- drop function if exists public.staff_attempt(text, text, integer, text, integer);
-- drop function if exists public.staff_bell(uuid, boolean, uuid, text, uuid, text, text);
-- drop function if exists public.staff_invite_state(text, integer, integer, timestamptz);
-- drop function if exists public.staff_is_manager();
-- drop function if exists public.staff_new_token();
-- drop table if exists public.staff_signup_attempts;
-- drop table if exists public.staff_signups;
-- drop table if exists public.staff_invites;
-- alter table public.worker_details drop constraint if exists worker_details_english_level_source_check;
-- alter table public.worker_details drop column if exists english_level_source, drop column if exists sms_consent_at;
