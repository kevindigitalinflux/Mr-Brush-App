-- Cover pool, supervisor requests and ranking. Run as the migration owner after stage 0.
begin;

create table public.london_stations (
  id text primary key,
  name text not null,
  lat double precision not null check (lat between -90 and 90),
  lon double precision not null check (lon between -180 and 180),
  lines text not null,
  created_at timestamptz not null default now()
);

alter table public.facilities
  add column nearest_station_id text references public.london_stations(id);

create table if not exists public.worker_details (
  profile_id uuid primary key references public.profiles(id) on delete cascade,
  company_id uuid not null,
  phone_e164 text check (phone_e164 ~ '^\+44[0-9]{10}$'),
  phone_confirmed_at timestamptz,
  nearest_station_id text references public.london_stations(id),
  area_label text,
  area_latitude double precision check (area_latitude between -90 and 90),
  area_longitude double precision check (area_longitude between -180 and 180),
  english_level smallint check (english_level between 1 and 5),
  photo_path text,
  sms_opt_out_at timestamptz,
  available_for_cover boolean not null default true,
  preferred_sms_language text not null default 'en' check (preferred_sms_language in ('en', 'es', 'pt')),
  availability_days smallint[] check (
    availability_days <@ array[1, 2, 3, 4, 5, 6, 7]::smallint[]
    and array_position(availability_days, null) is null
  ),
  available_from time,
  available_to time,
  availability_note text,
  right_to_work_checked_at timestamptz,
  right_to_work_checked_by uuid references public.profiles(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check ((area_latitude is null) = (area_longitude is null)),
  check ((available_from is null) = (available_to is null)),
  check ((right_to_work_checked_at is null) = (right_to_work_checked_by is null))
);

create table public.cover_pool (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null,
  profile_id uuid unique references public.profiles(id) on delete cascade,
  full_name text not null check (btrim(full_name) <> ''),
  phone_e164 text check (phone_e164 ~ '^\+44[0-9]{10}$'),
  nearest_station_id text references public.london_stations(id),
  area_label text,
  area_latitude double precision check (area_latitude between -90 and 90),
  area_longitude double precision check (area_longitude between -180 and 180),
  english_level smallint check (english_level between 1 and 5),
  manual_rating smallint check (manual_rating between 1 and 5),
  consent_at timestamptz,
  consent_source text,
  sms_opt_out_at timestamptz,
  active boolean not null default true,
  notes text,
  created_by uuid not null references public.profiles(id),
  preferred_sms_language text not null default 'es' check (preferred_sms_language in ('en', 'es', 'pt')),
  availability_days smallint[] check (
    availability_days <@ array[1, 2, 3, 4, 5, 6, 7]::smallint[]
    and array_position(availability_days, null) is null
  ),
  available_from time,
  available_to time,
  availability_note text,
  right_to_work_checked_at timestamptz,
  right_to_work_checked_by uuid references public.profiles(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (profile_id is null or phone_e164 is null),
  check ((area_latitude is null) = (area_longitude is null)),
  check ((consent_at is null) = (consent_source is null)),
  check ((available_from is null) = (available_to is null)),
  check ((right_to_work_checked_at is null) = (right_to_work_checked_by is null))
);

create table public.absence_requests (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null,
  facility_id uuid not null references public.facilities(id),
  absent_profile_id uuid not null references public.profiles(id),
  reported_by uuid not null references public.profiles(id),
  reported_by_role text not null check (reported_by_role in ('cleaner', 'supervisor')),
  start_date date not null,
  end_date date not null,
  reason_code text not null check (reason_code in ('sick', 'personal', 'emergency', 'other')),
  reason_note text,
  start_time time,
  end_time time,
  paid_hours numeric check (paid_hours >= 0),
  hourly_rate numeric check (hourly_rate >= 0),
  area_label text,
  status text not null default 'reported' check (
    status in ('reported', 'drafting', 'offering', 'cover_chosen', 'covered', 'no_cover', 'cancelled')
  ),
  -- The foreign key belongs to the stage that adds cover_offers.
  chosen_offer_id uuid,
  urgent boolean not null default false,
  closed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (isfinite(start_date) and isfinite(end_date) and end_date >= start_date)
);

create table public.cover_candidate_choices (
  request_id uuid not null references public.absence_requests(id) on delete cascade,
  profile_id uuid references public.profiles(id) on delete cascade,
  pool_id uuid references public.cover_pool(id) on delete cascade,
  included boolean not null,
  updated_by uuid not null references public.profiles(id),
  updated_at timestamptz not null default now(),
  check (num_nonnulls(profile_id, pool_id) = 1),
  unique nulls not distinct (request_id, profile_id, pool_id)
);

create index on public.worker_details (company_id);
create index on public.cover_pool (company_id);
create index on public.absence_requests (facility_id, created_at desc);
create index on public.absence_requests (absent_profile_id);

alter table public.london_stations enable row level security;
alter table public.worker_details enable row level security;
alter table public.cover_pool enable row level security;
alter table public.absence_requests enable row level security;
alter table public.cover_candidate_choices enable row level security;

revoke all on public.london_stations, public.worker_details, public.cover_pool, public.absence_requests,
  public.cover_candidate_choices from public, anon, authenticated;
grant select on public.london_stations to authenticated;
grant select (profile_id, company_id, phone_confirmed_at, nearest_station_id, area_label, english_level, photo_path,
  sms_opt_out_at, available_for_cover, preferred_sms_language, availability_days, available_from, available_to,
  availability_note, right_to_work_checked_at, right_to_work_checked_by, created_at, updated_at)
  on public.worker_details to authenticated;
grant select (id, company_id, profile_id, full_name, nearest_station_id, area_label, english_level, manual_rating,
  consent_at, consent_source, sms_opt_out_at, active, notes, created_by, preferred_sms_language,
  availability_days, available_from, available_to, availability_note, right_to_work_checked_at,
  right_to_work_checked_by, created_at, updated_at) on public.cover_pool to authenticated;
grant select (id, company_id, facility_id, absent_profile_id, reported_by, reported_by_role, start_date,
  end_date, reason_code, start_time, end_time, paid_hours, hourly_rate, area_label, status, chosen_offer_id,
  urgent, closed_at, created_at, updated_at) on public.absence_requests to authenticated;
-- Candidate decisions are returned to authorized supervisors only through ranking.

create function public.cover_supervises_facility(p_facility_id uuid)
returns boolean
language sql stable security definer
set search_path = public, pg_temp
as $$
  select exists (
    select 1 from public.supervisor_facilities sf
    join public.facilities f on f.id = sf.facility_id
    join public.profiles p on p.id = sf.profile_id
    where sf.profile_id = auth.uid()
      and sf.facility_id = p_facility_id
      and p.role = 'supervisor' and p.is_active
      and f.company_id = p.company_id
  );
$$;

create function public.cover_supervisor_company()
returns uuid
language plpgsql stable security definer
set search_path = public, pg_temp
as $$
declare
  v_company uuid;
begin
  select p.company_id into v_company
    from public.profiles p
    join public.supervisor_facilities sf on sf.profile_id = p.id
    join public.facilities f on f.id = sf.facility_id and f.company_id = p.company_id
    where p.id = auth.uid() and p.role = 'supervisor' and p.is_active
    limit 1;
  if v_company is null then
    raise exception using errcode = '42501', message = 'Supervisor facility assignment required';
  end if;
  return v_company;
end;
$$;

create policy london_stations_read on public.london_stations
  for select to authenticated using (true);
create policy worker_details_read on public.worker_details for select to authenticated using (
  company_id = public.get_my_company_id()
  and (public.get_my_role() = 'supervisor' or (public.get_my_role() = 'cleaner' and profile_id = auth.uid()))
);
create policy cover_pool_read on public.cover_pool for select to authenticated using (
  public.get_my_role() = 'supervisor' and company_id = public.get_my_company_id()
);
create policy absence_requests_read on public.absence_requests for select to authenticated using (
  company_id = public.get_my_company_id()
  and ((public.get_my_role() = 'cleaner' and absent_profile_id = auth.uid())
    or public.cover_supervises_facility(facility_id))
);
create policy cover_candidate_choices_read on public.cover_candidate_choices for select to authenticated using (
  exists (select 1 from public.absence_requests r where r.id = request_id)
);

-- Backfill only valid UK numbers. The original profiles column stays intact.
with legacy as (
  select p.id, p.company_id, coalesce(p.language_preference, 'en') as language,
    regexp_replace(p.phone, '[[:space:]().-]', '', 'g') as raw
  from public.profiles p
  where p.role in ('cleaner', 'supervisor') and p.company_id is not null and p.phone is not null
), normalized as (
  select id, company_id, language, case
    when raw ~ '^0[0-9]{10}$' then '+44' || substr(raw, 2)
    when raw ~ '^0044[0-9]{10}$' then '+' || substr(raw, 3)
    else raw
  end as number
  from legacy
)
insert into public.worker_details (profile_id, company_id, preferred_sms_language, phone_e164)
select id, company_id, case when language in ('en', 'es', 'pt') then language else 'en' end, number
from normalized where number ~ '^\+44[0-9]{10}$'
on conflict (profile_id) do nothing;

create function public.supervisor_create_absence_request(
  p_facility_id uuid, p_absent_profile_id uuid, p_start_date date, p_end_date date,
  p_reason_code text, p_reason_note text, p_nearest_station_id text
)
returns uuid
language plpgsql security definer
set search_path = public, pg_temp
as $$
declare
  v_company uuid;
  v_id uuid;
begin
  if not public.cover_supervises_facility(p_facility_id) then
    raise exception using errcode = '42501', message = 'Supervisor facility assignment required';
  end if;
  select f.company_id into strict v_company from public.facilities f where f.id = p_facility_id;
  if not exists (
    select 1 from public.profiles p where p.id = p_absent_profile_id
      and p.company_id = v_company and p.role = 'cleaner' and p.is_active
  ) then
    raise exception using errcode = '22023', message = 'Select an active cleaner from this company';
  end if;
  if p_nearest_station_id is not null then
    update public.facilities f set nearest_station_id = p_nearest_station_id
      where f.id = p_facility_id and f.company_id = v_company
        and f.nearest_station_id is null;
  end if;
  insert into public.absence_requests (
    company_id, facility_id, absent_profile_id, reported_by, reported_by_role,
    start_date, end_date, reason_code, reason_note, paid_hours, hourly_rate
  )
  values (
    v_company, p_facility_id, p_absent_profile_id, auth.uid(), 'supervisor',
    p_start_date, p_end_date, p_reason_code, nullif(btrim(p_reason_note), ''),
    (select h.expected_hours from public.cleaner_facility_hours h
      where h.cleaner_id = p_absent_profile_id and h.facility_id = p_facility_id and h.company_id = v_company),
    (select fr.hourly_rate from public.facility_rates fr where fr.facility_id = p_facility_id
      and fr.company_id = v_company and fr.role_type = 'cleaner' and fr.effective_from <= p_start_date
      order by fr.effective_from desc, fr.id limit 1)
  ) returning id into v_id;
  return v_id;
end;
$$;

create function public.supervisor_set_facility_station(p_facility_id uuid, p_nearest_station_id text)
returns void
language plpgsql security definer
set search_path = public, pg_temp
as $$
begin
  if not public.cover_supervises_facility(p_facility_id) then
    raise exception using errcode = '42501', message = 'Supervisor facility assignment required';
  end if;

  update public.facilities f set nearest_station_id = p_nearest_station_id
    where f.id = p_facility_id and f.company_id = public.get_my_company_id()
      and public.cover_supervises_facility(f.id)
      and f.nearest_station_id is distinct from p_nearest_station_id;
end;
$$;

create function public.cover_request_for_supervisor(p_request_id uuid)
returns public.absence_requests
language plpgsql stable security definer
set search_path = public, pg_temp
as $$
declare
  v_request public.absence_requests;
begin
  select r.* into v_request from public.absence_requests r where r.id = p_request_id;
  if not found or v_request.company_id is distinct from public.get_my_company_id()
    or not public.cover_supervises_facility(v_request.facility_id) then
    raise exception using errcode = '42501', message = 'Cover request unavailable';
  end if;
  return v_request;
end;
$$;

create function public.cover_scheduled_zones(p_request_id uuid)
returns table (
  zone_id uuid, job_id uuid, facility_id uuid, cleaner_id uuid, scheduled_date date, zone_name text
)
language plpgsql stable security definer
set search_path = public, pg_temp
as $$
declare
  v_request public.absence_requests := public.cover_request_for_supervisor(p_request_id);
  v_first_projected_date date := greatest(v_request.start_date, (now() at time zone 'Europe/London')::date);
begin
  return query
  with assigned_zones as (
    select z.id, j.id as job_id, j.facility_id, z.cleaner_id, j.scheduled_date, z.zone_name, z.status
    from public.jobs j join public.job_zones z on z.job_id = j.id
    where j.company_id = v_request.company_id and j.status is distinct from 'cancelled'
      and j.scheduled_date between v_request.start_date and v_request.end_date
  ), requested_days as (
    select v_first_projected_date + i.day_offset as shift_date
    from generate_series(0, v_request.end_date - v_first_projected_date) as i(day_offset)
  )
  select z.id, z.job_id, z.facility_id, z.cleaner_id, z.scheduled_date, z.zone_name
  from assigned_zones z
  where z.status is distinct from 'deleted'
  union all
  select r.id, null::uuid, r.facility_id, r.cleaner_id, d.shift_date, r.zone_name
  from public.recurring_zone_rules r
  join public.facilities f on f.id = r.facility_id and f.company_id = v_request.company_id
  -- EXTRACT(DOW) follows the app and WF-16 convention: Sunday = 0.
  join requested_days d on extract(dow from d.shift_date)::smallint = any(r.days_of_week)
  where r.company_id = v_request.company_id and r.active
    -- Even a deleted zone suppresses projection for its assigned cleaner only.
    and not exists (select 1 from assigned_zones z
      where z.facility_id = r.facility_id and z.scheduled_date = d.shift_date
        and z.cleaner_id = r.cleaner_id);
end;
$$;

create function public.cover_pool_exclusions(p_request_id uuid)
returns table (pool_id uuid, display_name text, reasons text[])
language plpgsql stable security definer
set search_path = public, pg_temp
as $$
declare
  v_request public.absence_requests := public.cover_request_for_supervisor(p_request_id);
begin
  return query
  with shifts as materialized (
    select s.cleaner_id, s.facility_id from public.cover_scheduled_zones(v_request.id) s
  )
  select cp.id, cp.full_name, eligibility.flags
  from public.cover_pool cp
  left join public.profiles p on p.id = cp.profile_id and p.company_id = v_request.company_id
  left join public.worker_details wd on wd.profile_id = p.id and wd.company_id = v_request.company_id
  cross join lateral (
    select array_remove(array[
      case when not cp.active then 'inactive' end,
      case when cp.consent_at is null or cp.consent_at > now() then 'no_consent' end,
      case when coalesce(cp.phone_e164, wd.phone_e164) is null then 'no_phone' end,
      case when cp.sms_opt_out_at is not null or wd.sms_opt_out_at is not null then 'opted_out' end,
      case when cp.profile_id is not null and (p.role is distinct from 'cleaner' or p.is_active is not true)
        then 'profile_unavailable' end,
      case when wd.available_for_cover is false then 'worker_unavailable' end,
      case when cp.profile_id = v_request.absent_profile_id then 'absent_cleaner' end,
      case when exists (
        select 1 from shifts s
        where s.cleaner_id = p.id and s.facility_id is distinct from v_request.facility_id
      ) then 'offsite_shift' end
    ], null) as flags
  ) eligibility
  where cp.company_id = v_request.company_id and cardinality(eligibility.flags) > 0;
end;
$$;

create function public.supervisor_cover_request_detail(p_request_id uuid)
returns jsonb
language plpgsql stable security definer
set search_path = public, pg_temp
as $$
declare
  v_request public.absence_requests := public.cover_request_for_supervisor(p_request_id);
begin
  return (
    with affected as (
      select s.zone_id, s.job_id, s.scheduled_date, s.zone_name
      from public.cover_scheduled_zones(v_request.id) s
      where s.facility_id = v_request.facility_id and s.cleaner_id = v_request.absent_profile_id
    ), jobs as (
      select distinct a.job_id as id, a.scheduled_date from affected a where a.job_id is not null
    ), zones as (
      select a.zone_id as id, a.job_id, a.zone_name,
        case when a.job_id is null then a.scheduled_date end as projected_date
      from affected a
    )
    select jsonb_build_object(
      'request', to_jsonb(v_request),
      'jobs', coalesce((select jsonb_agg(j order by j.scheduled_date, j.id) from jobs j), '[]'::jsonb),
      'zones', coalesce((select jsonb_agg(z order by z.zone_name, z.projected_date nulls first, z.id) from zones z), '[]'::jsonb),
      'facility_name', f.name,
      'facility_station', s.name,
      'facility_station_id', f.nearest_station_id,
      'excluded_pool', coalesce((select jsonb_agg(x order by x.display_name, x.pool_id)
        from public.cover_pool_exclusions(v_request.id) x), '[]'::jsonb),
      'absent_name', coalesce(p.full_name, p.display_id)
    )
    from public.facilities f
    join public.profiles p on p.id = v_request.absent_profile_id and p.company_id = v_request.company_id
    left join public.london_stations s on s.id = f.nearest_station_id
    where f.id = v_request.facility_id
  );
end;
$$;

create function public.supervisor_cover_contacts(p_pool boolean)
returns jsonb
language plpgsql stable security definer
set search_path = public, pg_temp
as $$
declare
  v_company uuid := public.cover_supervisor_company();
begin
  if p_pool then
    return (
      select coalesce(jsonb_agg(jsonb_build_object(
        'id', cp.id, 'profile_id', cp.profile_id, 'full_name', cp.full_name, 'active', cp.active,
        'nearest_station_id', cp.nearest_station_id, 'english_level', cp.english_level,
        'area_label', cp.area_label, 'area_latitude', cp.area_latitude, 'area_longitude', cp.area_longitude,
        'manual_rating', cp.manual_rating, 'consent_at', cp.consent_at, 'consent_source', cp.consent_source,
        'preferred_sms_language', cp.preferred_sms_language, 'availability_days', cp.availability_days,
        'available_from', cp.available_from, 'available_to', cp.available_to,
        'availability_note', cp.availability_note, 'right_to_work_checked_at', cp.right_to_work_checked_at,
        'phone_masked', '•••• ••• ' || right(coalesce(cp.phone_e164, wd.phone_e164), 3)
      ) order by cp.full_name, cp.id), '[]'::jsonb)
      from public.cover_pool cp
      left join public.worker_details wd on wd.profile_id = cp.profile_id and wd.company_id = v_company
      where cp.company_id = v_company
    );
  end if;
  return (
    select coalesce(jsonb_agg(jsonb_build_object(
      'id', p.id, 'profile_id', p.id, 'full_name', coalesce(p.full_name, p.display_id),
      'active', coalesce(wd.available_for_cover, true),
      'nearest_station_id', wd.nearest_station_id, 'english_level', wd.english_level,
      'area_label', wd.area_label, 'area_latitude', wd.area_latitude, 'area_longitude', wd.area_longitude,
      'preferred_sms_language', coalesce(wd.preferred_sms_language, p.language_preference, 'en'),
      'availability_days', wd.availability_days, 'available_from', wd.available_from, 'available_to', wd.available_to,
      'availability_note', wd.availability_note, 'right_to_work_checked_at', wd.right_to_work_checked_at,
      'phone_masked', '•••• ••• ' || right(wd.phone_e164, 3)
    ) order by coalesce(p.full_name, p.display_id), p.id), '[]'::jsonb)
    from public.profiles p
    left join public.worker_details wd on wd.profile_id = p.id and wd.company_id = v_company
    where p.company_id = v_company and p.role = 'cleaner' and p.is_active
  );
end;
$$;

create function public.cover_normalize_phone(p_input text)
returns text
language plpgsql immutable
set search_path = pg_catalog, pg_temp
as $$
declare
  v_number text := regexp_replace(translate(coalesce(p_input, ''), chr(160) || chr(8239), ''), '[[:space:]]+', '', 'g');
begin
  if v_number = '' then
    return null;
  elsif v_number ~ '^07[0-9]{9}$' then
    return '+44' || substr(v_number, 2);
  elsif v_number ~ '^0044[0-9]{10}$' then
    return '+' || substr(v_number, 3);
  elsif v_number ~ '^\+44[0-9]{10}$' then
    return v_number;
  end if;
  raise exception using errcode = '22023', message = 'Invalid UK phone format';
end;
$$;

create function public.save_cover_pool_member(p_id uuid, p_data jsonb)
returns uuid
language plpgsql security definer
set search_path = public, pg_temp
as $$
declare
  v_company uuid := public.cover_supervisor_company();
  v_data record;
  v_existing public.cover_pool;
  v_phone text;
  v_id uuid;
begin
  select * into v_data from jsonb_to_record(p_data) as d(
    profile_id uuid, full_name text, phone_input text, nearest_station_id text, english_level smallint,
    area_label text, area_latitude double precision, area_longitude double precision,
    manual_rating smallint, consent_date date, consent_source text, active boolean,
    preferred_sms_language text, availability_days smallint[], available_from time, available_to time,
    availability_note text, right_to_work_checked boolean
  );
  if p_id is not null then
    select cp.* into v_existing from public.cover_pool cp
      where cp.id = p_id and cp.company_id = v_company for update;
    if not found then
      raise exception using errcode = '42501', message = 'Cover pool member unavailable';
    end if;
  end if;
  if v_data.profile_id is not null and v_data.profile_id is distinct from v_existing.profile_id and not exists (
    select 1 from public.profiles p where p.id = v_data.profile_id
      and p.company_id = v_company and p.role = 'cleaner' and p.is_active
  ) then
    raise exception using errcode = '22023', message = 'Select an active cleaner from this company';
  end if;
  v_phone := case when v_data.profile_id is null then
    coalesce(public.cover_normalize_phone(v_data.phone_input), v_existing.phone_e164) end;
  insert into public.cover_pool (
    id, company_id, profile_id, full_name, phone_e164, nearest_station_id,
    area_label, area_latitude, area_longitude, english_level, manual_rating,
    consent_at, consent_source, active, created_by, preferred_sms_language, availability_days,
    available_from, available_to, availability_note, right_to_work_checked_at, right_to_work_checked_by
  ) values (
    coalesce(p_id, gen_random_uuid()), v_company, v_data.profile_id, btrim(v_data.full_name), v_phone,
    v_data.nearest_station_id, nullif(btrim(v_data.area_label), ''), v_data.area_latitude, v_data.area_longitude,
    v_data.english_level, v_data.manual_rating,
    case when v_data.consent_date is not null then v_data.consent_date::timestamp at time zone 'Europe/London' end,
    nullif(btrim(v_data.consent_source), ''), coalesce(v_data.active, true), auth.uid(),
    coalesce(v_data.preferred_sms_language, 'es'), v_data.availability_days, v_data.available_from, v_data.available_to,
    nullif(btrim(v_data.availability_note), ''),
    case when v_data.right_to_work_checked then coalesce(v_existing.right_to_work_checked_at, now()) end,
    case when v_data.right_to_work_checked then coalesce(v_existing.right_to_work_checked_by, auth.uid()) end
  )
  on conflict (id) do update set
    profile_id = excluded.profile_id, full_name = excluded.full_name, phone_e164 = excluded.phone_e164,
    nearest_station_id = excluded.nearest_station_id, area_label = excluded.area_label,
    area_latitude = excluded.area_latitude, area_longitude = excluded.area_longitude, english_level = excluded.english_level,
    manual_rating = excluded.manual_rating, consent_at = excluded.consent_at, consent_source = excluded.consent_source,
    active = excluded.active, preferred_sms_language = excluded.preferred_sms_language,
    availability_days = excluded.availability_days, available_from = excluded.available_from,
    available_to = excluded.available_to, availability_note = excluded.availability_note,
    right_to_work_checked_at = excluded.right_to_work_checked_at,
    right_to_work_checked_by = excluded.right_to_work_checked_by, updated_at = now()
  where cover_pool.company_id = v_company
  returning id into v_id;
  return v_id;
exception when others then
  -- Constraint details can contain the entire row, including the stored number.
  raise exception using errcode = sqlstate, message = 'Could not save cover pool member';
end;
$$;

create function public.supervisor_set_worker_details(p_id uuid, p_data jsonb)
returns void
language plpgsql security definer
set search_path = public, pg_temp
as $$
declare
  v_company uuid := public.cover_supervisor_company();
  v_data record;
begin
  if not exists (
    select 1 from public.profiles p where p.id = p_id
      and p.company_id = v_company and p.role = 'cleaner' and p.is_active
  ) then
    raise exception using errcode = '42501', message = 'Worker unavailable';
  end if;
  select * into v_data from jsonb_to_record(p_data) as d(
    phone_input text, nearest_station_id text, english_level smallint, active boolean,
    area_label text, area_latitude double precision, area_longitude double precision,
    preferred_sms_language text, availability_days smallint[], available_from time, available_to time,
    availability_note text, right_to_work_checked boolean
  );
  insert into public.worker_details as wd (
    profile_id, company_id, phone_e164, nearest_station_id, area_label, area_latitude, area_longitude,
    english_level, available_for_cover,
    preferred_sms_language, availability_days, available_from, available_to, availability_note,
    right_to_work_checked_at, right_to_work_checked_by
  ) values (
    p_id, v_company, public.cover_normalize_phone(v_data.phone_input), v_data.nearest_station_id,
    nullif(btrim(v_data.area_label), ''), v_data.area_latitude, v_data.area_longitude, v_data.english_level,
    coalesce(v_data.active, true), coalesce(v_data.preferred_sms_language, 'en'), v_data.availability_days,
    v_data.available_from, v_data.available_to, nullif(btrim(v_data.availability_note), ''),
    case when v_data.right_to_work_checked then now() end,
    case when v_data.right_to_work_checked then auth.uid() end
  ) on conflict (profile_id) do update set
    phone_e164 = coalesce(excluded.phone_e164, wd.phone_e164),
    phone_confirmed_at = case when excluded.phone_e164 is null or excluded.phone_e164 = wd.phone_e164
      then wd.phone_confirmed_at end,
    nearest_station_id = excluded.nearest_station_id, area_label = excluded.area_label,
    area_latitude = excluded.area_latitude, area_longitude = excluded.area_longitude, english_level = excluded.english_level,
    available_for_cover = excluded.available_for_cover, preferred_sms_language = excluded.preferred_sms_language,
    availability_days = excluded.availability_days, available_from = excluded.available_from,
    available_to = excluded.available_to, availability_note = excluded.availability_note,
    right_to_work_checked_at = case when v_data.right_to_work_checked
      then coalesce(wd.right_to_work_checked_at, excluded.right_to_work_checked_at) end,
    right_to_work_checked_by = case when v_data.right_to_work_checked
      then coalesce(wd.right_to_work_checked_by, excluded.right_to_work_checked_by) end,
    updated_at = now()
  where wd.company_id = v_company;
  if not found then
    raise exception using errcode = '42501', message = 'Worker details unavailable';
  end if;
exception when others then
  raise exception using errcode = sqlstate, message = 'Could not save worker details';
end;
$$;

create function public.rank_cover_candidates(p_request_id uuid)
returns table (
  candidate_kind text, pool_id uuid, profile_id uuid, display_name text, score numeric,
  rating_used numeric, rating_source text, distance_km numeric, english_level smallint, flags text[],
  score_parts jsonb, location_label text, location_source text, availability_days smallint[], available_from time, available_to time,
  availability_note text, on_site_dates date[], included boolean
)
language plpgsql stable security definer
set search_path = public, pg_temp
as $$
declare
  v_request public.absence_requests := public.cover_request_for_supervisor(p_request_id);
  v_rating_weight constant numeric := 0.40;
  v_distance_weight constant numeric := 0.40;
  v_english_weight constant numeric := 0.20;
begin
  return query
  with shifts as (
    select s.cleaner_id, s.scheduled_date, s.facility_id from public.cover_scheduled_zones(v_request.id) s
  ), pool_exclusions as (
    select x.pool_id from public.cover_pool_exclusions(v_request.id) x
  ), staff as (
    select p.id, coalesce(p.full_name, p.display_id) as label, wd.nearest_station_id, wd.english_level,
      wd.area_label, wd.area_latitude, wd.area_longitude,
      wd.availability_days, wd.available_from, wd.available_to, wd.availability_note, wd.right_to_work_checked_at
    from public.profiles p join public.worker_details wd on wd.profile_id = p.id and wd.company_id = p.company_id
    where p.company_id = v_request.company_id and p.role = 'cleaner' and p.is_active
      and p.id <> v_request.absent_profile_id and wd.available_for_cover
      and wd.phone_e164 is not null and wd.sms_opt_out_at is null
      and not exists (select 1 from shifts s where s.cleaner_id = p.id
        and s.facility_id is distinct from v_request.facility_id)
  ), pool as (
    select cp.id, cp.profile_id, cp.full_name as label, coalesce(cp.nearest_station_id, sw.nearest_station_id) as station,
      case
        when cp.area_latitude is not null then cp.area_label
        when sw.area_latitude is not null then sw.area_label
        else coalesce(cp.area_label, sw.area_label)
      end as area_label,
      coalesce(cp.area_latitude, sw.area_latitude) as area_latitude,
      coalesce(cp.area_longitude, sw.area_longitude) as area_longitude,
      coalesce(cp.english_level, sw.english_level) as english, cp.manual_rating as manual,
      coalesce(cp.availability_days, sw.availability_days) as days,
      case when cp.available_from is not null then cp.available_from else sw.available_from end as from_time,
      case when cp.available_from is not null then cp.available_to else sw.available_to end as to_time,
      coalesce(cp.availability_note, sw.availability_note) as note,
      coalesce(cp.right_to_work_checked_at, sw.right_to_work_checked_at) as checked_at
    from public.cover_pool cp left join staff sw on sw.id = cp.profile_id
    where cp.company_id = v_request.company_id
      and not exists (select 1 from pool_exclusions x where x.pool_id = cp.id)
      and (cp.profile_id is null or sw.id is not null)
  ), candidates as (
    select 'pool'::text as kind, x.id as pool_key, x.profile_id as profile_key, x.label,
      x.station, x.area_label, x.area_latitude, x.area_longitude, x.english, x.manual,
      x.days, x.from_time, x.to_time, x.note, x.checked_at
    from pool x
    union all
    select 'cleaner', null, s.id, s.label, s.nearest_station_id, s.area_label, s.area_latitude, s.area_longitude,
      s.english_level, null::smallint,
      s.availability_days, s.available_from, s.available_to, s.availability_note, s.right_to_work_checked_at
    from staff s
    -- A linked pool entry owns the candidate's eligibility, even when excluded.
    where not exists (select 1 from public.cover_pool cp
      where cp.profile_id = s.id and cp.company_id = v_request.company_id)
  ), features as (
    select c.*, coalesce(rating.average, c.manual, 3) as rating,
      case when rating.average is not null then 'recent' when c.manual is not null then 'manual' else 'neutral' end as rating_type,
      case when fs.id is not null and loc.lat is not null then
        (6371 * 2 * asin(sqrt(least(1, power(sin(radians(fs.lat - loc.lat) / 2), 2)
          + cos(radians(fs.lat)) * cos(radians(loc.lat)) * power(sin(radians(fs.lon - loc.lon) / 2), 2)))))::numeric
      end as distance,
      coalesce(cs.name, c.area_label) as place,
      case when cs.id is not null then 'station' when loc.lat is not null then 'area' else 'missing' end as place_type,
      (fs.id is null) as no_facility_station,
      c.days is null or exists (
        select 1 from generate_series(0, least(6, v_request.end_date - v_request.start_date)) as d(day_offset)
        where extract(isodow from v_request.start_date + d.day_offset)::smallint = any(c.days)
      ) as fits_days,
      array(select distinct s.scheduled_date from shifts s where s.cleaner_id = c.profile_key
        and s.facility_id = v_request.facility_id order by s.scheduled_date) as onsite
    from candidates c
    join public.facilities f on f.id = v_request.facility_id
    left join public.london_stations fs on fs.id = f.nearest_station_id
    left join public.london_stations cs on cs.id = c.station
    cross join lateral (
      select coalesce(cs.lat, c.area_latitude) as lat, coalesce(cs.lon, c.area_longitude) as lon
    ) loc
    left join lateral (
      select avg(cr.rating) as average from public.cleaner_ratings cr
      where cr.cleaner_id = c.profile_key and cr.company_id = v_request.company_id
        and cr.created_at >= now() - interval '12 months'
        and cr.created_at <= now()
      having count(*) >= 2
    ) rating on true
  ), parts as (
    select x.*, (x.rating - 1) / 4 as rating_part,
      case when x.distance is null then 0.5 else greatest(0, 1 - x.distance / 15) end as distance_part,
      coalesce((x.english - 1)::numeric / 4, 0.5) as english_part,
      (x.place_type <> 'missing' and x.english is not null) as has_complete_data
    from features x
  ), scored as (
    select x.*, x.rating_part * v_rating_weight + x.distance_part * v_distance_weight
      + x.english_part * v_english_weight as total
    from parts x
  ), ordered as (
    select x.*, count(*) filter (where x.fits_days and x.has_complete_data) over ranking_order as matching_position,
      row_number() over ranking_order as position
    from scored x
    window ranking_order as (order by x.has_complete_data desc, x.total desc, x.rating desc, x.distance nulls last,
      x.label, coalesce(x.profile_key, x.pool_key), x.kind)
  )
  select x.kind, x.pool_key, x.profile_key, x.label, round(x.total * 100, 1),
    round(x.rating, 2), x.rating_type, round(x.distance, 1), x.english,
    array_remove(array[
      case when x.rating_type = 'neutral' then 'no_rating' end,
      case when x.place_type = 'missing' then 'location_missing' end,
      case when x.no_facility_station then 'no_facility_station' end,
      case when x.english is null then 'no_english' end,
      case when x.days is null then 'no_availability' end,
      case when not x.fits_days then 'unavailable_days' end,
      case when x.checked_at is null then 'right_to_work_unchecked' end,
      case when cardinality(x.onsite) > 0 then 'already_on_site' end
    ], null),
    jsonb_build_object('rating', x.rating_part, 'distance', x.distance_part, 'english', x.english_part),
    x.place, x.place_type,
    x.days, x.from_time, x.to_time, x.note, x.onsite,
    coalesce(choice.included, x.has_complete_data and x.fits_days and x.matching_position <= 5)
  from ordered x
  left join public.cover_candidate_choices choice on choice.request_id = v_request.id
    and choice.profile_id is not distinct from x.profile_key
    and choice.pool_id is not distinct from (case when x.profile_key is null then x.pool_key end)
  order by x.position;
end;
$$;

create function public.set_cover_candidate_choice(
  p_request_id uuid, p_profile_id uuid, p_pool_id uuid, p_included boolean
)
returns void
language plpgsql security definer
set search_path = public, pg_temp
as $$
declare
  v_request public.absence_requests := public.cover_request_for_supervisor(p_request_id);
begin
  if num_nonnulls(p_profile_id, p_pool_id) <> 1 or p_included is null or not exists (
    select 1 from public.rank_cover_candidates(v_request.id) c
    where c.profile_id is not distinct from p_profile_id
      and (case when c.profile_id is null then c.pool_id end) is not distinct from p_pool_id
  ) then
    raise exception using errcode = '22023', message = 'Candidate is no longer in the ranked list';
  end if;
  insert into public.cover_candidate_choices (request_id, profile_id, pool_id, included, updated_by)
  values (v_request.id, p_profile_id, p_pool_id, p_included, auth.uid())
  on conflict (request_id, profile_id, pool_id) do update set
    included = excluded.included, updated_by = excluded.updated_by, updated_at = now();
end;
$$;

revoke all on function public.cover_supervises_facility(uuid), public.cover_supervisor_company(),
  public.supervisor_create_absence_request(uuid, uuid, date, date, text, text, text),
  public.supervisor_set_facility_station(uuid, text), public.cover_request_for_supervisor(uuid),
  public.cover_scheduled_zones(uuid), public.cover_pool_exclusions(uuid), public.supervisor_cover_request_detail(uuid),
  public.supervisor_cover_contacts(boolean), public.cover_normalize_phone(text), public.save_cover_pool_member(uuid, jsonb),
  public.supervisor_set_worker_details(uuid, jsonb), public.rank_cover_candidates(uuid),
  public.set_cover_candidate_choice(uuid, uuid, uuid, boolean) from public, anon, authenticated;

grant execute on function public.cover_supervises_facility(uuid),
  public.supervisor_create_absence_request(uuid, uuid, date, date, text, text, text),
  public.supervisor_set_facility_station(uuid, text),
  public.supervisor_cover_request_detail(uuid), public.supervisor_cover_contacts(boolean),
  public.save_cover_pool_member(uuid, jsonb), public.supervisor_set_worker_details(uuid, jsonb),
  public.rank_cover_candidates(uuid), public.set_cover_candidate_choice(uuid, uuid, uuid, boolean)
  to authenticated;

commit;

-- Rollback (removes Stage 1 data; export it first if it needs to be retained).
-- begin;
-- drop function public.set_cover_candidate_choice(uuid, uuid, uuid, boolean);
-- drop function public.rank_cover_candidates(uuid);
-- drop function public.supervisor_set_worker_details(uuid, jsonb);
-- drop function public.save_cover_pool_member(uuid, jsonb);
-- drop function public.cover_normalize_phone(text);
-- drop function public.supervisor_cover_contacts(boolean);
-- drop function public.supervisor_cover_request_detail(uuid);
-- drop function public.cover_pool_exclusions(uuid);
-- drop function public.cover_scheduled_zones(uuid);
-- drop function public.cover_request_for_supervisor(uuid);
-- drop function public.supervisor_set_facility_station(uuid, text);
-- drop function public.supervisor_create_absence_request(uuid, uuid, date, date, text, text, text);
-- drop table public.cover_candidate_choices;
-- drop table public.absence_requests;
-- drop function public.cover_supervisor_company();
-- drop function public.cover_supervises_facility(uuid);
-- drop table public.cover_pool;
-- drop table public.worker_details; -- Applies to this baseline: Stage 0 did not create this table.
-- alter table public.facilities drop column nearest_station_id;
-- drop table public.london_stations;
-- commit;
