-- Structure only. Apply through the reviewed release process.
begin;

alter table public.profiles add column contact_email text
  constraint profiles_contact_email_format check (
    contact_email is null or (
      length(contact_email) <= 254 and length(split_part(contact_email, '@', 1)) <= 64
      and contact_email ~ '^[A-Za-z0-9_%+-]+([.][A-Za-z0-9_%+-]+)*@([A-Za-z0-9]([A-Za-z0-9-]{0,61}[A-Za-z0-9])?[.])+[A-Za-z]{2,63}$'
    )
  );
revoke select (contact_email), update (contact_email) on public.profiles from public, anon, authenticated;
do $$
begin
  if has_column_privilege('authenticated', 'public.profiles', 'contact_email', 'SELECT')
    or has_column_privilege('anon', 'public.profiles', 'contact_email', 'SELECT')
    or has_column_privilege('authenticated', 'public.profiles', 'phone', 'SELECT')
    or has_column_privilege('anon', 'public.profiles', 'phone', 'SELECT')
    or has_column_privilege('authenticated', 'public.profiles', 'contact_email', 'UPDATE')
    or has_column_privilege('anon', 'public.profiles', 'contact_email', 'UPDATE')
  then
    raise exception 'Direct staff contact privileges must be absent';
  end if;
end;
$$;

create table public.push_subscriptions (
  id uuid primary key default gen_random_uuid(),
  profile_id uuid not null references public.profiles(id) on delete cascade,
  endpoint text not null unique,
  p256dh text not null,
  auth_key text not null,
  user_agent text not null default '',
  created_at timestamptz not null default now(),
  last_success_at timestamptz,
  last_error_at timestamptz,
  disabled_at timestamptz,
  constraint push_endpoint_format check (
    length(endpoint) <= 4096
    and endpoint ~ '^https://(fcm[.]googleapis[.]com|([a-z0-9-]+[.])+push[.]apple[.]com|updates[.]push[.]services[.]mozilla[.]com|[a-z0-9-]+[.]notify[.]windows[.]com)/[^[:space:]#]+$'
  ),
  constraint push_keys_format check (p256dh ~ '^B[A-Za-z0-9_-]{86}$' and auth_key ~ '^[A-Za-z0-9_-]{22}$'),
  constraint push_user_agent_length check (length(user_agent) <= 512)
);

create index push_subscriptions_profile on public.push_subscriptions (profile_id);
alter table public.push_subscriptions enable row level security;
revoke all on public.push_subscriptions from public, anon, authenticated;
grant select, delete on public.push_subscriptions to authenticated;
grant select, update, delete on public.push_subscriptions to service_role;

create policy push_owner_reads on public.push_subscriptions for select to authenticated
  using (profile_id = (select auth.uid()) and (select public.get_my_role()) in ('cleaner', 'supervisor'));
create policy push_owner_deletes on public.push_subscriptions for delete to authenticated
  using (profile_id = (select auth.uid()) and (select public.get_my_role()) in ('cleaner', 'supervisor'));

create table public.push_test_limits (
  profile_id uuid primary key references public.profiles(id) on delete cascade,
  attempted_at timestamptz not null
);
alter table public.push_test_limits enable row level security;
revoke all on public.push_test_limits from public, anon, authenticated, service_role;

create function public.get_my_contact()
returns table (phone text, contact_email text, has_photo boolean, setup_complete boolean)
language sql stable security definer set search_path = ''
as $$
  select p.phone, p.contact_email, wd.photo_path is not null,
    coalesce(p.phone ~ '^[+]44[1-9][0-9]{9}$', false) and p.contact_email is not null
  from public.profiles p
  left join public.worker_details wd on wd.profile_id = p.id and wd.company_id = p.company_id
  where p.id = auth.uid() and p.is_active and p.role in ('cleaner', 'supervisor')
    and coalesce(auth.jwt()->>'is_anonymous', 'false') <> 'true';
$$;

create function public.save_my_contact(p_phone text, p_email text)
returns void language plpgsql security definer set search_path = ''
as $$
declare
  v_input text := regexp_replace(translate(coalesce(p_phone, ''), chr(160) || chr(8239), '  '),
    '^[[:space:]]+|[[:space:]]+$', '', 'g');
  v_phone text;
  v_email text := lower(btrim(coalesce(p_email, '')));
begin
  if coalesce(auth.jwt()->>'is_anonymous', 'false') = 'true' or not exists (
    select 1 from public.profiles p where p.id = auth.uid() and p.is_active and p.role in ('cleaner', 'supervisor')
  ) then
    raise exception using errcode = '42501', message = 'Staff account required';
  end if;

  -- The cover helper accepts local mobiles. Convert local UK landlines to international form too.
  v_phone := regexp_replace(v_input, '[[:space:]()-]', '', 'g');
  if v_phone ~ '^0[1-9][0-9]{9}$' then
    v_phone := '+44' || substr(v_phone, 2);
  end if;
  begin
    if v_input !~ '^[+]?[-()[:space:]0-9]+$' then
      raise exception using errcode = '22023', message = 'Invalid UK phone format';
    end if;
    v_phone := public.cover_normalize_phone(v_phone);
  exception when invalid_parameter_value then
    raise exception using errcode = 'MB001', message = 'Invalid UK phone number';
  end;
  if v_phone is null or v_phone !~ '^[+]44[1-9][0-9]{9}$' then
    raise exception using errcode = 'MB001', message = 'Invalid UK phone number';
  end if;

  if length(v_email) > 254 or length(split_part(v_email, '@', 1)) > 64
    or v_email !~ '^[A-Za-z0-9_%+-]+([.][A-Za-z0-9_%+-]+)*@([A-Za-z0-9]([A-Za-z0-9-]{0,61}[A-Za-z0-9])?[.])+[A-Za-z]{2,63}$'
  then
    raise exception using errcode = 'MB002', message = 'Invalid contact email';
  end if;
  update public.profiles p set phone = v_phone, contact_email = v_email
  where p.id = auth.uid() and p.is_active and p.role in ('cleaner', 'supervisor');
  if not found then raise exception using errcode = '42501', message = 'Staff account required'; end if;
end;
$$;

create function public.supervisor_team_setup()
returns table (
  id uuid, full_name text, phone text, contact_email text, has_photo boolean,
  setup_complete boolean, push_verified boolean
)
language sql stable security definer set search_path = ''
as $$
  with caller as (
    select s.id, s.company_id, (now() at time zone 'Europe/London')::date as today
    from public.profiles s where s.id = auth.uid() and s.role = 'supervisor' and s.is_active
      and coalesce(auth.jwt()->>'is_anonymous', 'false') <> 'true'
  ), facilities as (
    select sf.facility_id, c.company_id, c.today
    from caller c join public.supervisor_facilities sf on sf.profile_id = c.id
    join public.facilities f on f.id = sf.facility_id and f.company_id = c.company_id
  ), connected as (
    select h.cleaner_id, f.company_id from facilities f
      join public.cleaner_facility_hours h on h.facility_id = f.facility_id
    union
    select a.cleaner_id, f.company_id from facilities f
      join public.recurring_schedules s on s.facility_id = f.facility_id and s.company_id = f.company_id and s.active
      join public.recurring_schedule_assignments a on a.schedule_id = s.id
      where (a.start_date is null or a.start_date <= f.today + 14)
        and (a.end_date is null or a.end_date >= f.today)
    union
    select z.cleaner_id, f.company_id from facilities f
      join public.jobs j on j.facility_id = f.facility_id and j.company_id = f.company_id
      join public.job_zones z on z.job_id = j.id
      where j.status <> 'cancelled' and z.status <> 'deleted'
        and j.scheduled_date between f.today - 7 and f.today + 14
  )
  select p.id, coalesce(p.full_name, p.display_id), p.phone, p.contact_email, wd.photo_path is not null,
    coalesce(p.phone ~ '^[+]44[1-9][0-9]{9}$', false) and p.contact_email is not null,
    exists (select 1 from public.push_subscriptions ps where ps.profile_id = p.id
      and ps.disabled_at is null and ps.last_success_at is not null)
  from connected c
  join public.profiles p on p.id = c.cleaner_id and p.company_id = c.company_id and p.role = 'cleaner' and p.is_active
  left join public.worker_details wd on wd.profile_id = p.id and wd.company_id = p.company_id
  order by p.full_name, p.id;
$$;

create function public.save_push_subscription(p_endpoint text, p_p256dh text, p_auth_key text, p_user_agent text)
returns void language plpgsql security definer set search_path = ''
as $$
begin
  if coalesce(auth.jwt()->>'is_anonymous', 'false') = 'true' or not exists (
    select 1 from public.profiles p where p.id = auth.uid() and p.is_active and p.role in ('cleaner', 'supervisor')
  ) then
    raise exception using errcode = '42501', message = 'Staff account required';
  end if;
  insert into public.push_subscriptions as ps (profile_id, endpoint, p256dh, auth_key, user_agent)
  values (auth.uid(), p_endpoint, p_p256dh, p_auth_key, left(coalesce(p_user_agent, ''), 512))
  on conflict (endpoint) do update set
    profile_id = excluded.profile_id, p256dh = excluded.p256dh, auth_key = excluded.auth_key,
    user_agent = excluded.user_agent, disabled_at = null,
    last_success_at = case when ps.profile_id = excluded.profile_id and ps.p256dh = excluded.p256dh
      and ps.auth_key = excluded.auth_key and ps.disabled_at is null then ps.last_success_at end,
    last_error_at = case when ps.profile_id = excluded.profile_id and ps.p256dh = excluded.p256dh
      and ps.auth_key = excluded.auth_key and ps.disabled_at is null then ps.last_error_at end;
end;
$$;

create function public.claim_test_push(p_profile_id uuid)
returns boolean language sql volatile security definer set search_path = ''
as $$
  with attempted as (
    insert into public.push_test_limits as limiter (profile_id, attempted_at)
    select p.id, statement_timestamp() from public.profiles p
    where p.id = p_profile_id and p.is_active and p.role in ('cleaner', 'supervisor')
    on conflict (profile_id) do update set attempted_at = excluded.attempted_at
    where limiter.attempted_at <= excluded.attempted_at - interval '30 seconds'
    returning 1
  )
  select exists (select 1 from attempted);
$$;

revoke all on function public.get_my_contact(), public.save_my_contact(text, text),
  public.supervisor_team_setup(), public.save_push_subscription(text, text, text, text) from public, anon;
grant execute on function public.get_my_contact(), public.save_my_contact(text, text),
  public.supervisor_team_setup(), public.save_push_subscription(text, text, text, text) to authenticated;
revoke all on function public.claim_test_push(uuid) from public, anon, authenticated;
grant execute on function public.claim_test_push(uuid) to service_role;

commit;

-- Rollback (drops the new contact email, test-rate data and subscriptions; profiles.phone values are retained).
-- begin;
-- drop function public.claim_test_push(uuid);
-- drop function public.save_push_subscription(text, text, text, text);
-- drop function public.supervisor_team_setup();
-- drop function public.save_my_contact(text, text);
-- drop function public.get_my_contact();
-- drop table public.push_test_limits;
-- drop table public.push_subscriptions;
-- alter table public.profiles drop column contact_email;
-- commit;
