-- Use cached TfL journeys for the existing proximity score. Apply after Cover Stage 1 as its migration owner.
begin;

create table public.commute_times (
  from_key text not null,
  to_station_id text not null references public.london_stations(id),
  arrive_time time not null default '06:30',
  minutes smallint not null check (minutes > 0 and minutes <= 240),
  source text not null default 'tfl',
  computed_at timestamptz not null default now(),
  primary key (from_key, to_station_id, arrive_time)
);

comment on column public.commute_times.from_key is
  'A london_stations.id or geo:<latitude>,<longitude> with four decimal places, including trailing zeroes.';

alter table public.commute_times enable row level security;
revoke all on table public.commute_times from public, anon, authenticated, service_role;

-- The return type changes. RESTRICT protects any unexpected dependent objects.
drop function public.rank_cover_candidates(uuid) restrict;

create function public.rank_cover_candidates(p_request_id uuid)
returns table (
  candidate_kind text, pool_id uuid, profile_id uuid, display_name text, score numeric,
  rating_used numeric, rating_source text, distance_km numeric, english_level smallint, flags text[],
  score_parts jsonb, location_label text, location_source text, availability_days smallint[], available_from time, available_to time,
  availability_note text, on_site_dates date[], included boolean, commute_minutes integer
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
      ct.minutes::integer as travel_minutes,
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
    left join public.commute_times ct on ct.to_station_id = fs.id
      and ct.arrive_time = time '06:30'
      and ct.from_key = coalesce(cs.id,
        'geo:' || round(loc.lat::numeric, 4)::text || ',' || round(loc.lon::numeric, 4)::text)
    left join lateral (
      select avg(cr.rating) as average from public.cleaner_ratings cr
      where cr.cleaner_id = c.profile_key and cr.company_id = v_request.company_id
        and cr.created_at >= now() - interval '12 months'
        and cr.created_at <= now()
      having count(*) >= 2
    ) rating on true
  ), parts as (
    select x.*, (x.rating - 1) / 4 as rating_part,
      case
        when x.travel_minutes is not null then greatest(0, 1 - x.travel_minutes / 60.0)
        when x.distance is null then 0.5
        else greatest(0, 1 - x.distance / 15)
      end as distance_part,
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
    coalesce(choice.included, x.has_complete_data and x.fits_days and x.matching_position <= 5), x.travel_minutes
  from ordered x
  left join public.cover_candidate_choices choice on choice.request_id = v_request.id
    and choice.profile_id is not distinct from x.profile_key
    and choice.pool_id is not distinct from (case when x.profile_key is null then x.pool_key end)
  order by x.position;
end;
$$;

revoke all on function public.rank_cover_candidates(uuid) from public, anon, authenticated, service_role;
grant execute on function public.rank_cover_candidates(uuid) to authenticated;

notify pgrst, 'reload schema';
commit;

-- Rollback: export the commute cache first if it needs to be kept, then run this block separately.
/*
begin;

drop function public.rank_cover_candidates(uuid) restrict;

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

revoke all on function public.rank_cover_candidates(uuid) from public, anon, authenticated;
grant execute on function public.rank_cover_candidates(uuid) to authenticated;

drop table public.commute_times;
notify pgrst, 'reload schema';
commit;
*/
