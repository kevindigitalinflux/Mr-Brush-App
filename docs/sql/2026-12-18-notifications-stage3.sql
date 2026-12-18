-- Ships dark. Existing schedule times stay NULL. Overnight shifts are not supported.
-- Function sources on main:
-- prepare_notification: 2026-12-16-sms-install-link.sql
-- enqueue_timed_notifications: 2026-12-15-cleaner-optional-email.sql
-- record_notification_reminder: 2026-12-09-notifications-stage2.sql
-- notification_evening_facilities is unchanged.
begin;
set local search_path = '';

alter table public.notification_settings add column shift_alerts_enabled boolean not null default false;

create function public.shift_alerts_on()
returns boolean language sql stable security definer set search_path = ''
as $$
  select exists (select 1 from public.notification_settings cfg where cfg.shift_alerts_enabled);
$$;

-- Expose one bit to active staff without exposing settings or recipient lists.
create function public.staff_shift_alerts_enabled()
returns boolean language sql stable security definer set search_path = ''
as $$
  select coalesce(auth.jwt()->>'is_anonymous', 'false') <> 'true'
    and exists (select 1 from public.profiles p where p.id = auth.uid() and p.is_active
      and p.role in ('cleaner', 'supervisor'))
    and public.shift_alerts_on();
$$;


alter table public.recurring_schedules
  add column start_time time,
  add column end_time time,
  add constraint recurring_schedules_shift_times_check check (
    (start_time is null and end_time is null) or
    (start_time is not null and end_time is not null and end_time > start_time and end_time < time '24:00')
  );
-- Schedule writes use column-level grants: the screen must be able to READ the new columns too.
grant select (start_time, end_time), update (start_time, end_time) on public.recurring_schedules to authenticated;

-- A schedule-only shift counts until a materialized assignment is deliberately cancelled.
-- A cancelled job or deleted zone counts as materialized evidence for that cleaner.
create function public.scheduled_shifts(p_date date)
returns table(schedule_id uuid, cleaner_id uuid, facility_id uuid, company_id uuid,
  start_at timestamptz, end_at timestamptz)
language sql stable security definer set search_path = ''
as $$
  with due as (
    select distinct d.schedule_id, d.cleaner_id, d.facility_id, d.company_id,
      (p_date + s.start_time) at time zone 'Europe/London' as start_at,
      (p_date + s.end_time) at time zone 'Europe/London' as end_at
    from public.recurring_zones_due(p_date) d
    join public.recurring_schedules s on s.id = d.schedule_id
    join public.profiles p on p.id = d.cleaner_id and p.company_id = d.company_id
    where s.start_time is not null and s.end_time is not null and p.role = 'cleaner' and p.is_active
  )
  select d.* from due d
  where d.end_at > d.start_at and not exists (
    select 1 from public.absence_requests a
    where a.company_id = d.company_id and a.facility_id = d.facility_id
      and a.absent_profile_id = d.cleaner_id and p_date between a.start_date and a.end_date
      and a.status <> 'cancelled'
  ) and coalesce((
    select bool_or(j.status <> 'cancelled' and z.status <> 'deleted')
    from public.jobs j join public.job_zones z on z.job_id = j.id
    where j.company_id = d.company_id and j.facility_id = d.facility_id
      and j.scheduled_date = p_date and z.cleaner_id = d.cleaner_id
  ), true);
$$;

create table public.shift_starts (
  id uuid primary key default gen_random_uuid(),
  cleaner_id uuid not null references public.profiles(id) on delete cascade,
  schedule_id uuid not null references public.recurring_schedules(id) on delete cascade,
  shift_date date not null,
  started_at timestamptz not null default statement_timestamp(),
  reported_at timestamptz,
  created_at timestamptz not null default now(),
  unique (cleaner_id, schedule_id, shift_date)
);
alter table public.shift_starts enable row level security;
revoke all on public.shift_starts from public, anon, authenticated, service_role;
grant select on public.shift_starts to authenticated, service_role;
create policy shift_starts_read on public.shift_starts for select to authenticated using (
  coalesce(auth.jwt()->>'is_anonymous', 'false') <> 'true' and (
    (cleaner_id = auth.uid() and public.get_my_role()::text = 'cleaner')
    or exists (
      select 1 from public.recurring_schedules s where s.id = schedule_id
        and public.can_manage_recurring_facility(s.company_id, s.facility_id)
    )
  )
);

create function public.shift_start_window(p_start timestamptz, p_end timestamptz)
returns tstzrange language sql immutable set search_path = ''
as $$ select tstzrange(p_start - interval '60 minutes', p_end + interval '2 hours', '[]'); $$;

-- The optional expected date binds a queued tap to the day it was captured.
create function public.start_my_shift(p_schedule uuid, p_reported_at timestamptz default null,
  p_shift_date date default null)
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare
  caller uuid := auth.uid();
  at_time timestamptz := statement_timestamp();
  today date := (at_time at time zone 'Europe/London')::date;
  shift record;
  saved public.shift_starts%rowtype;
  allowed tstzrange;
begin
  if coalesce(auth.jwt()->>'is_anonymous', 'false') = 'true' or not exists (
    select 1 from public.profiles p where p.id = caller and p.role = 'cleaner' and p.is_active
  ) then raise exception 'Cleaner access required' using errcode = '42501'; end if;
  if not public.shift_alerts_on() then
    raise exception 'Shift starts are disabled' using errcode = 'MB303';
  end if;
  if p_shift_date is not null and p_shift_date <> today then
    raise exception 'This shift date has ended' using errcode = 'MB301';
  end if;
  select * into shift from public.scheduled_shifts(today) s
  where s.schedule_id = p_schedule and s.cleaner_id = caller;
  if not found then raise exception 'Shift is unavailable' using errcode = 'MB302'; end if;
  select * into saved from public.shift_starts x
  where x.cleaner_id = caller and x.schedule_id = p_schedule and x.shift_date = today;
  if not found then
    allowed := public.shift_start_window(shift.start_at, shift.end_at);
    if not allowed @> at_time then
      raise exception 'Shift is outside the start window' using errcode = 'MB302';
    end if;
    insert into public.shift_starts(cleaner_id, schedule_id, shift_date, started_at, reported_at)
    values (caller, p_schedule, today, at_time,
      case when p_reported_at <= at_time and allowed @> p_reported_at then p_reported_at end)
    on conflict (cleaner_id, schedule_id, shift_date) do nothing;
    select * into strict saved from public.shift_starts x
    where x.cleaner_id = caller and x.schedule_id = p_schedule and x.shift_date = today;
  end if;
  return jsonb_build_object('started_at', saved.started_at, 'reported_at', saved.reported_at);
end;
$$;

create function public.my_shifts_today()
returns table(schedule_id uuid, facility_name text, shift_date date, start_at timestamptz,
  end_at timestamptz, started_at timestamptz, reported_at timestamptz, can_start boolean)
language sql stable security definer set search_path = ''
as $$
  with clock as (select statement_timestamp() as now_at,
    (statement_timestamp() at time zone 'Europe/London')::date as today)
  select s.schedule_id, f.name::text, c.today, s.start_at, s.end_at, x.started_at, x.reported_at,
    x.started_at is null and public.shift_start_window(s.start_at, s.end_at) @> c.now_at
  from clock c cross join lateral public.scheduled_shifts(c.today) s
  join public.facilities f on f.id = s.facility_id
  left join public.shift_starts x on x.schedule_id = s.schedule_id
    and x.cleaner_id = s.cleaner_id and x.shift_date = c.today
  where public.shift_alerts_on() and s.cleaner_id = auth.uid() and coalesce(auth.jwt()->>'is_anonymous', 'false') <> 'true'
  order by s.start_at, s.schedule_id;
$$;

-- Matches the existing saved-work horizon for a phone that goes offline overnight.
create function public.my_upcoming_shifts()
returns table(schedule_id uuid, facility_name text, shift_date date, start_at timestamptz,
  end_at timestamptz, started_at timestamptz, reported_at timestamptz, can_start boolean)
language sql stable security definer set search_path = ''
as $$
  select s.schedule_id, f.name::text, d.shift_date, s.start_at, s.end_at,
    null::timestamptz, null::timestamptz, false
  from (select (statement_timestamp() at time zone 'Europe/London')::date as today) c
  cross join lateral (values (c.today + 1), (c.today + 2)) d(shift_date)
  cross join lateral public.scheduled_shifts(d.shift_date) s
  join public.facilities f on f.id = s.facility_id
  where public.shift_alerts_on() and s.cleaner_id = auth.uid() and coalesce(auth.jwt()->>'is_anonymous', 'false') <> 'true'
  order by d.shift_date, s.start_at, s.schedule_id;
$$;

create function public.supervisor_job_shift_starts(p_job_id uuid)
returns table(cleaner_id uuid, schedule_id uuid, start_at timestamptz, started_at timestamptz)
language sql stable security definer set search_path = ''
as $$
  select s.cleaner_id, s.schedule_id, s.start_at, coalesce(x.reported_at, x.started_at)
  from public.jobs j cross join lateral public.scheduled_shifts(j.scheduled_date) s
  left join public.shift_starts x on x.schedule_id = s.schedule_id
    and x.cleaner_id = s.cleaner_id and x.shift_date = j.scheduled_date
  where public.shift_alerts_on() and j.id = p_job_id and j.status <> 'cancelled'
    and public.can_manage_recurring_facility(j.company_id, j.facility_id)
    and s.facility_id = j.facility_id and s.company_id = j.company_id
    and exists (select 1 from public.job_zones z where z.job_id = j.id
      and z.cleaner_id = s.cleaner_id and z.status <> 'deleted')
  order by s.start_at, s.schedule_id;
$$;

alter table public.notification_queue
  drop constraint notification_queue_kind_check,
  drop constraint notification_queue_url_check,
  add constraint notification_queue_kind_check check (kind in (
    'complaint', 'reclean', 'evening', 'payroll', 'install_link', 'shift_summary', 'shift_nudge',
    'shift_not_started', 'shift_finished', 'shift_unfinished')),
  add constraint notification_queue_url_check check (url in (
    '/supervisor/issues', '/supervisor/pay-records', '/supervisor/jobs', '/cleaner/notifications', '/cleaner/home', '/install'));

-- Preserve the deployed notification definitions, including any operational patches, for rollback.
create table public.notification_stage3_rollback (definition text not null);
alter table public.notification_stage3_rollback enable row level security;
revoke all on public.notification_stage3_rollback from public, anon, authenticated, service_role;
insert into public.notification_stage3_rollback
select pg_get_functiondef(signature::regprocedure)
from unnest(array['public.enqueue_timed_notifications(timestamptz)', 'public.prepare_notification(uuid,uuid)',
  'public.record_notification_reminder(uuid,uuid,text,text)']) as signatures(signature);

create function public.shift_alert_in_window(p_kind text, p_date date, p_start timestamptz,
  p_end timestamptz, p_when timestamptz)
returns boolean language sql stable set search_path = ''
as $$
  select case p_kind
    when 'shift_summary' then (p_when at time zone 'Europe/London') >= p_date + time '06:00'
      and (p_when at time zone 'Europe/London') < p_date + time '06:30'
    when 'shift_nudge' then p_when >= p_start and p_when <= p_start + interval '15 minutes'
    when 'shift_not_started' then p_when >= p_start + interval '30 minutes' and p_when <= p_start + interval '90 minutes'
    when 'shift_unfinished' then p_when >= p_end + interval '30 minutes' and p_when <= p_end + interval '120 minutes'
    when 'shift_finished' then true
    else false end;
$$;

create function public.shift_alert_supervisors(p_company uuid, p_facility uuid)
returns table(recipient_id uuid) language sql stable security definer set search_path = ''
as $$
  select p.id from public.profiles p cross join public.notification_settings s
  where p.role = 'supervisor' and p.is_active and p.company_id = p_company
    and (p.id = any(s.extra_recipient_ids) or exists (
      select 1 from public.supervisor_facilities sf where sf.profile_id = p.id and sf.facility_id = p_facility));
$$;

create function public.shift_zone_progress(p_cleaner uuid, p_facility uuid, p_company uuid, p_date date)
returns table(total bigint, remaining bigint, has_submission boolean)
language sql stable security definer set search_path = ''
as $$
  select
    count(z.id) filter (where j.status <> 'cancelled' and z.status <> 'deleted'),
    count(z.id) filter (where j.status <> 'cancelled' and z.status not in ('deleted', 'completed', 'flagged_no_photo')),
    exists (select 1 from public.cleaning_logs l join public.jobs lg on lg.id = l.job_id
      where lg.company_id = p_company and lg.facility_id = p_facility and lg.scheduled_date = p_date
        and l.cleaner_id = p_cleaner)
  from public.jobs j join public.job_zones z on z.job_id = j.id and z.cleaner_id = p_cleaner
  where j.company_id = p_company and j.facility_id = p_facility and j.scheduled_date = p_date;
$$;

-- Both terminal kinds share a key. Replace obsolete unfinished only before any bell or send.
create function public.enqueue_shift_finished(
  p_cleaner uuid, p_facility uuid, p_date date, p_when timestamptz
) returns void language plpgsql security definer set search_path = ''
as $$
begin
  if not public.shift_alerts_on() then return; end if;
  insert into public.notification_queue(kind, recipient_id, params, send_after, dedupe_key, status,
    last_error, finished_at, url)
  select 'shift_finished', r.recipient_id, jsonb_build_object('shift_date', p_date,
    'schedule_id', s.schedule_id, 'cleaner_id', s.cleaner_id),
    public.notification_send_after(p_when, cfg.quiet_start, cfg.quiet_end),
    concat_ws(':', 'shift_result', s.schedule_id, s.cleaner_id, p_date, r.recipient_id),
    case when test.allowed then 'pending' else 'dropped' end,
    case when not test.allowed then 'test_mode' end,
    case when not test.allowed then p_when end, '/supervisor/jobs'
  from public.scheduled_shifts(p_date) s cross join public.notification_settings cfg
  cross join lateral public.shift_alert_supervisors(s.company_id, s.facility_id) r
  cross join lateral public.shift_zone_progress(s.cleaner_id, s.facility_id, s.company_id, p_date) p
  cross join lateral (select not cfg.test_mode or coalesce(r.recipient_id = any(cfg.test_allow_list), false) as allowed) test
  where (p_cleaner is null or s.cleaner_id = p_cleaner) and (p_facility is null or s.facility_id = p_facility)
    and p.total > 0 and p.remaining = 0
  on conflict (dedupe_key) do update set
    kind = excluded.kind, params = excluded.params, status = excluded.status, send_after = excluded.send_after,
    last_error = excluded.last_error, finished_at = excluded.finished_at, attempts = 0, claim_token = null
  where notification_queue.kind = 'shift_unfinished' and not notification_queue.bell_written
    and (notification_queue.status = 'pending' and notification_queue.attempts = 0
      or notification_queue.status = 'dropped' and notification_queue.last_error in (
        'all_zones_done', 'shift_window_ended', 'shift_cancelled_or_out_of_scope'));
end;
$$;

create function public.enqueue_shift_zone_finished() returns trigger
language plpgsql security definer set search_path = ''
as $$
declare
  at_time timestamptz := statement_timestamp();
  today date := (at_time at time zone 'Europe/London')::date;
  facility uuid;
begin
  if not public.shift_alerts_on() or new.cleaner_id is null then return null; end if;
  select j.facility_id into facility from public.jobs j
  where j.id = new.job_id and j.scheduled_date = today and j.status <> 'cancelled';
  if found then perform public.enqueue_shift_finished(new.cleaner_id, facility, today, at_time); end if;
  return null;
exception when others then
  raise warning 'Shift completion notification was not queued (%)', sqlstate;
  return null;
end;
$$;

create trigger notify_stage3_zone_finished after update of status on public.job_zones for each row
when (old.status is distinct from new.status and new.status in ('completed', 'flagged_no_photo'))
execute function public.enqueue_shift_zone_finished();

create function public.enqueue_shift_day_notifications(p_when timestamptz) returns void
language plpgsql security definer set search_path = ''
as $$
declare
  today date := (p_when at time zone 'Europe/London')::date;
begin
  if not public.shift_alerts_on() then return; end if;
  if public.shift_alert_in_window('shift_summary', today, null, null, p_when) then
    perform public.enqueue_notification('shift_summary', r.recipient_id, jsonb_build_object('shift_date', today),
      concat_ws(':', 'shift_summary', today, r.recipient_id), '/supervisor/jobs', p_when)
    from (select distinct p.recipient_id from public.scheduled_shifts(today) s
      cross join lateral public.shift_alert_supervisors(s.company_id, s.facility_id) p) r;
  end if;

  -- Yesterday's late shift can still be in its end window after midnight.
  perform public.enqueue_notification(event.kind, recipient.id,
    jsonb_build_object('shift_date', d.shift_date, 'schedule_id', s.schedule_id, 'cleaner_id', s.cleaner_id),
    concat_ws(':', case when event.kind = 'shift_unfinished' then 'shift_result' else event.kind end,
      s.schedule_id, s.cleaner_id, d.shift_date, recipient.id),
    case when event.kind = 'shift_nudge' then '/cleaner/home' else '/supervisor/jobs' end, p_when)
  from (values (today), (today - 1)) as d(shift_date)
  cross join lateral public.scheduled_shifts(d.shift_date) s
  cross join lateral public.shift_zone_progress(s.cleaner_id, s.facility_id, s.company_id, d.shift_date) p
  cross join (values ('shift_nudge'), ('shift_not_started'), ('shift_unfinished')) as event(kind)
  cross join lateral (
    select s.cleaner_id as id where event.kind = 'shift_nudge'
    union all
    select r.recipient_id from public.shift_alert_supervisors(s.company_id, s.facility_id) r
    where event.kind <> 'shift_nudge'
  ) recipient
  where public.shift_alert_in_window(event.kind, d.shift_date, s.start_at, s.end_at, p_when)
    and (event.kind = 'shift_unfinished' and p.remaining > 0 or event.kind <> 'shift_unfinished'
      and not p.has_submission and not exists (select 1 from public.shift_starts x
        where x.cleaner_id = s.cleaner_id and x.schedule_id = s.schedule_id and x.shift_date = d.shift_date));

  -- Recover a missed trigger, including two last-zone updates committed concurrently.
  perform public.enqueue_shift_finished(null, null, today, p_when);
end;
$$;

-- NULL reason means safe to send. Resolve all names, times and counts again at send time.
create function public.shift_alert_detail(p_kind text, p_recipient uuid, p_params jsonb, p_when timestamptz)
returns table(details jsonb, reason text) language plpgsql stable security definer set search_path = ''
as $$
declare
  day date := (p_params->>'shift_date')::date;
  shift record;
  progress record;
begin
  if p_kind = 'shift_summary' then
    if not public.shift_alert_in_window(p_kind, day, null, null, p_when) then
      return query select null::jsonb, 'shift_window_ended'::text; return;
    end if;
    select jsonb_agg(jsonb_build_object('cleaner', coalesce(p.full_name, p.display_id), 'facility', f.name,
      'start', to_char(s.start_at at time zone 'Europe/London', 'HH24:MI'),
      'end', to_char(s.end_at at time zone 'Europe/London', 'HH24:MI')) order by s.start_at, f.name, p.full_name, s.schedule_id, s.cleaner_id)
    into details
    from public.scheduled_shifts(day) s
    join public.profiles p on p.id = s.cleaner_id join public.facilities f on f.id = s.facility_id
    where exists (select 1 from public.shift_alert_supervisors(s.company_id, s.facility_id) r where r.recipient_id = p_recipient);
    if details is null then reason := 'no_shifts_in_scope';
    else details := jsonb_build_object('shifts', details); end if;
    return next; return;
  end if;

  select s.*, f.name as facility, coalesce(p.full_name, p.display_id) as cleaner into shift
  from public.scheduled_shifts(day) s
  join public.facilities f on f.id = s.facility_id join public.profiles p on p.id = s.cleaner_id
  where s.schedule_id = (p_params->>'schedule_id')::uuid and s.cleaner_id = (p_params->>'cleaner_id')::uuid
    and (p_kind = 'shift_nudge' and s.cleaner_id = p_recipient or p_kind <> 'shift_nudge' and exists (
      select 1 from public.shift_alert_supervisors(s.company_id, s.facility_id) r where r.recipient_id = p_recipient));
  if not found then return query select null::jsonb, 'shift_cancelled_or_out_of_scope'::text; return; end if;
  if not public.shift_alert_in_window(p_kind, day, shift.start_at, shift.end_at, p_when) then
    return query select null::jsonb, 'shift_window_ended'::text; return;
  end if;
  select * into progress from public.shift_zone_progress(shift.cleaner_id, shift.facility_id, shift.company_id, day);
  if p_kind in ('shift_nudge', 'shift_not_started') and (progress.has_submission or exists (
    select 1 from public.shift_starts x where x.cleaner_id = shift.cleaner_id
      and x.schedule_id = shift.schedule_id and x.shift_date = day
  )) then reason := 'shift_already_started';
  elsif p_kind = 'shift_finished' and (progress.total = 0 or progress.remaining <> 0) then reason := 'shift_not_done';
  elsif p_kind = 'shift_unfinished' and progress.remaining = 0 then reason := 'all_zones_done';
  end if;
  details := jsonb_build_object('cleaner', shift.cleaner, 'facility', shift.facility,
    'start', to_char(shift.start_at at time zone 'Europe/London', 'HH24:MI'),
    'end', to_char(shift.end_at at time zone 'Europe/London', 'HH24:MI'),
    'total', progress.total, 'remaining', progress.remaining);
  return next;
end;
$$;

create or replace function public.enqueue_timed_notifications(p_when timestamptz) returns void
language plpgsql security definer set search_path = ''
as $$
declare
  settings public.notification_settings%rowtype;
  london_now timestamp := p_when at time zone 'Europe/London';
  tomorrow date := london_now::date + 1;
  month_start date := date_trunc('month', london_now)::date;
  payroll_monday date := date_trunc('week', month_start + interval '1 month' - interval '1 day')::date;
begin
  select * into strict settings from public.notification_settings;
  if settings.evening_reminders_enabled and london_now::time >= time '18:00' and london_now::time < time '19:00' then
    perform public.enqueue_notification('evening', shifts.id,
      jsonb_build_object('shift_date', tomorrow, 'facility', shifts.facilities),
      'evening:' || shifts.id || ':' || to_char(tomorrow, 'YYYY-MM-DD'), '/cleaner/home', p_when)
    from (
      select p.id, public.notification_evening_facilities(p.id, tomorrow) as facilities
      from public.profiles p where p.role = 'cleaner' and p.is_active
    ) shifts where shifts.facilities is not null;
  end if;
  if london_now::date = payroll_monday and london_now::time >= time '09:00' and london_now::time < time '12:00' then
    perform public.enqueue_notification('payroll', payroll.id,
      jsonb_build_object('month', to_char(month_start, 'YYYY-MM'), 'count', payroll.drafts),
      'payroll:' || to_char(month_start, 'YYYY-MM') || ':' || payroll.id, '/supervisor/pay-records', p_when)
    from (
      select p.id, public.notification_payroll_drafts(p.id, month_start) as drafts
      from public.profiles p where p.role = 'supervisor' and p.is_active
    ) payroll where payroll.drafts > 0;
  end if;
  if settings.shift_alerts_enabled then
    begin
      perform public.enqueue_shift_day_notifications(p_when);
    exception when others then
      raise warning 'Shift-day notifications were not queued (%)', sqlstate;
    end;
  end if;
end;
$$;

create or replace function public.prepare_notification(p_id uuid, p_claim uuid)
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare
  item public.notification_queue%rowtype;
  recipient public.profiles%rowtype;
  settings public.notification_settings%rowtype;
  reason text;
  push_status text;
  run_at timestamptz := statement_timestamp();
  release_at timestamptz;
  sms_day date := (run_at at time zone 'Europe/London')::date;
  updated_params jsonb;
  details text;
  drafts bigint;
  shift_details record;
begin
  select * into item from public.notification_queue q
  where q.id = p_id and q.claim_token = p_claim and q.status = 'sending' for update;
  if not found then return null; end if;
  select * into strict settings from public.notification_settings;
  select * into recipient from public.profiles p where p.id = item.recipient_id;
  updated_params := item.params;

  if not settings.shift_alerts_enabled and item.kind in ('shift_summary', 'shift_nudge', 'shift_not_started', 'shift_finished', 'shift_unfinished') then
    reason := 'shift_alerts_off';
  elsif settings.test_mode and not coalesce(item.recipient_id = any(settings.test_allow_list), false) then
    reason := 'test_mode';
  elsif recipient.is_active is distinct from true
     or recipient.role::text is distinct from (case when item.kind in ('complaint', 'payroll', 'shift_summary', 'shift_not_started', 'shift_finished', 'shift_unfinished') then 'supervisor' else 'cleaner' end)
  then
    reason := 'inactive_recipient';
  elsif item.kind in ('shift_summary', 'shift_nudge', 'shift_not_started', 'shift_finished', 'shift_unfinished') then
    if item.channel <> 'push' then
      reason := 'invalid_shift_channel';
    else
      select * into shift_details from public.shift_alert_detail(item.kind, recipient.id, item.params, run_at);
      reason := shift_details.reason;
      updated_params := shift_details.details;
    end if;
  elsif item.channel = 'sms' then
    if not settings.sms_enabled then reason := 'sms_disabled';
    elsif not coalesce(recipient.phone ~ '^[+]44[1-9][0-9]{9}$', false) then reason := 'no_phone';
    elsif item.kind = 'install_link' and item.params ? 'display_id'
      and recipient.display_id is distinct from (item.params->>'display_id') then reason := 'install_id_changed';
    end if;
  elsif item.kind = 'complaint' then
    if not exists (
      select 1 from public.complaints c where c.id = (item.params->>'complaint_id')::uuid
        and c.company_id = recipient.company_id
        and (recipient.id = any(settings.extra_recipient_ids) or exists (
          select 1 from public.supervisor_facilities sf where sf.profile_id = recipient.id and sf.facility_id = c.facility_id
        ))
    ) then reason := 'complaint_withdrawn_or_out_of_scope'; end if;
  elsif item.kind = 'reclean' then
    if not exists (
      select 1 from public.cleaning_logs l where l.id = (item.params->>'log_id')::uuid
        and l.cleaner_id = recipient.id and l.status = 'reclean_requested'
    ) then reason := 'reclean_no_longer_requested'; end if;
  elsif item.kind = 'evening' then
    if (item.params->>'shift_date')::date <> (run_at at time zone 'Europe/London')::date + 1 then
      reason := 'shift_not_tomorrow';
    else
      details := public.notification_evening_facilities(recipient.id, (item.params->>'shift_date')::date);
      if details is null then reason := 'no_shift_tomorrow';
      else updated_params := jsonb_set(updated_params, '{facility}', to_jsonb(details)); end if;
    end if;
  elsif item.kind = 'payroll' then
    drafts := public.notification_payroll_drafts(recipient.id, ((item.params->>'month') || '-01')::date);
    if drafts = 0 then reason := 'no_drafts_remaining';
    else updated_params := jsonb_set(updated_params, '{count}', to_jsonb(drafts)); end if;
  end if;

  if reason is null and item.channel = 'email' and item.kind <> 'complaint' then
    if not public.cleaner_email_kind(item.kind) or settings.cleaner_email_mode = 'off' then
      reason := 'cleaner_email_disabled';
    elsif nullif(btrim(recipient.contact_email), '') is null then
      reason := 'no_contact_email';
    elsif settings.cleaner_email_mode = 'fallback' then
      select q.status into push_status from public.notification_queue q
      where q.dedupe_key = left(item.dedupe_key, -6)
        and q.recipient_id = item.recipient_id and q.kind = item.kind and q.channel = 'push';
      if push_status = 'sent' then
        reason := 'push_available';
      elsif push_status in ('pending', 'sending') then
        update public.notification_queue set status = 'pending', send_after = greatest(run_at + interval '1 minute',
          public.notification_send_after(run_at, settings.quiet_start, settings.quiet_end)),
          attempts = attempts - 1, claim_token = null where id = p_id;
        return null;
      elsif exists (select 1 from public.push_subscriptions ps
        where ps.profile_id = item.recipient_id and ps.disabled_at is null)
      then reason := 'push_available'; end if;
    end if;
  end if;

  if reason is not null then
    update public.notification_queue set status = 'dropped', last_error = reason,
      finished_at = run_at, claim_token = null where id = p_id;
    return null;
  end if;
  release_at := public.notification_send_after(run_at, settings.quiet_start, settings.quiet_end);
  if release_at > run_at then
    update public.notification_queue set status = 'pending', send_after = release_at, attempts = attempts - 1,
      claim_token = null where id = p_id;
    return null;
  end if;
  if item.channel = 'sms' then
    -- Serialize the send-time check and reserve a slot before an external request.
    select * into strict settings from public.notification_settings for update;
    if settings.test_mode and not coalesce(item.recipient_id = any(settings.test_allow_list), false) then
      reason := 'test_mode';
    elsif not settings.sms_enabled then reason := 'sms_disabled';
    elsif item.kind = 'install_link' and exists (
      select 1 from public.notification_queue q
      where q.id <> item.id and q.recipient_id = item.recipient_id and q.kind = 'install_link' and q.channel = 'sms' and (
        (q.status = 'sent' and (q.sent_at at time zone 'Europe/London')::date = sms_day)
        or (q.params->>'sms_reserved_day' = to_char(sms_day, 'YYYY-MM-DD') and
          (q.status = 'sending' or (q.status = 'failed' and q.last_error = 'send_outcome_unknown')))
      )
    ) then reason := 'already_sent_today';
    elsif (
      select count(*) from public.notification_queue q where q.channel = 'sms' and q.id <> item.id and (
        (q.status = 'sent' and (q.sent_at at time zone 'Europe/London')::date = sms_day)
        or (q.params->>'sms_reserved_day' = to_char(sms_day, 'YYYY-MM-DD') and
          (q.status = 'sending' or (q.status = 'failed' and q.last_error = 'send_outcome_unknown')))
      )
    ) >= settings.sms_daily_cap then reason := 'sms_daily_cap';
    end if;
    if reason is not null then
      update public.notification_queue set status = 'dropped', last_error = reason,
        finished_at = run_at, claim_token = null where id = p_id;
      return null;
    end if;
    update public.notification_queue set params = params || jsonb_build_object('sms_reserved_day', sms_day) where id = p_id;
    return jsonb_build_object('id', item.id, 'kind', item.kind, 'recipient_id', item.recipient_id,
      'role', recipient.role, 'language', coalesce(item.params->>'language', recipient.language_preference),
      'channel', 'sms', 'url', item.url, 'params', updated_params,
      'phone', recipient.phone, 'display_id', recipient.display_id);
  end if;
  return jsonb_build_object('id', item.id, 'kind', item.kind, 'recipient_id', item.recipient_id,
    'role', recipient.role, 'language', recipient.language_preference,
    'channel', case when item.kind = 'complaint' then 'push' else item.channel end,
    'email', case when item.kind = 'complaint' or item.channel = 'email' then recipient.contact_email end,
    'first_name', case when item.channel = 'email' and item.kind = 'reclean' then substring(ltrim(recipient.full_name, E' \t\r\n') from '^[^[:space:]]+') end,
    'url', item.url, 'params', updated_params);
end;
$$;

create or replace function public.record_notification_reminder(p_id uuid, p_claim uuid, p_title text, p_message text)
returns void language plpgsql volatile security definer set search_path = ''
as $$
begin
  -- Recheck freshness before writing even if the recipient has no push device.
  if exists (select 1 from public.notification_queue q
    where q.id = p_id and q.claim_token = p_claim and q.status = 'sending'
      and q.kind in ('shift_summary', 'shift_nudge', 'shift_not_started', 'shift_finished', 'shift_unfinished')) then
    if public.prepare_notification(p_id, p_claim) is null then return; end if;
  end if;
  with once as (
    update public.notification_queue q set bell_written = true
    where q.id = p_id and q.claim_token = p_claim and q.status = 'sending' and not q.bell_written
      and q.kind in ('evening', 'payroll', 'shift_summary', 'shift_nudge', 'shift_not_started', 'shift_finished', 'shift_unfinished') and exists (
        select 1 from public.notification_settings s
        where not s.test_mode or coalesce(q.recipient_id = any(s.test_allow_list), false)
      )
    returning q.recipient_id, q.kind, q.url
  )
  insert into public.notifications(user_id, title, message, is_read, metadata)
  select recipient_id, p_title, p_message, false, jsonb_build_object('type', kind, 'url', url) from once;
end;
$$;

revoke all on function public.shift_alerts_on(), public.staff_shift_alerts_enabled(),
  public.scheduled_shifts(date),
  public.shift_start_window(timestamptz, timestamptz), public.start_my_shift(uuid, timestamptz, date),
  public.my_shifts_today(), public.my_upcoming_shifts(), public.supervisor_job_shift_starts(uuid),
  public.shift_alert_in_window(text, date, timestamptz, timestamptz, timestamptz),
  public.shift_alert_supervisors(uuid, uuid), public.shift_zone_progress(uuid, uuid, uuid, date),
  public.enqueue_shift_finished(uuid, uuid, date, timestamptz), public.enqueue_shift_zone_finished(),
  public.enqueue_shift_day_notifications(timestamptz), public.shift_alert_detail(text, uuid, jsonb, timestamptz)
  from public, anon, authenticated, service_role;
grant execute on function public.scheduled_shifts(date) to service_role;
grant execute on function public.staff_shift_alerts_enabled(), public.start_my_shift(uuid, timestamptz, date),
  public.my_shifts_today(), public.my_upcoming_shifts(), public.supervisor_job_shift_starts(uuid) to authenticated;

commit;

-- Rollback: restore the Stage 2 app and sender first. This drops recorded shift starts
-- and queued Stage 3 alerts. Existing bell rows and the Stage 2 cron are preserved.
-- begin;
-- drop trigger notify_stage3_zone_finished on public.job_zones;
-- do $rollback$
-- declare saved text;
-- begin
--   for saved in select definition from public.notification_stage3_rollback loop execute saved; end loop;
-- end;
-- $rollback$;
-- drop table public.notification_stage3_rollback;
-- delete from public.notification_queue where kind in ('shift_summary', 'shift_nudge',
--   'shift_not_started', 'shift_finished', 'shift_unfinished');
-- alter table public.notification_queue
--   drop constraint notification_queue_kind_check, drop constraint notification_queue_url_check,
--   add constraint notification_queue_kind_check check (kind in ('complaint', 'reclean', 'evening', 'payroll', 'install_link')),
--   add constraint notification_queue_url_check check (url in (
--     '/supervisor/issues', '/supervisor/pay-records', '/cleaner/notifications', '/cleaner/home', '/install'));
-- drop function public.enqueue_shift_zone_finished(), public.enqueue_shift_day_notifications(timestamptz),
--   public.shift_alert_detail(text, uuid, jsonb, timestamptz), public.enqueue_shift_finished(uuid, uuid, date, timestamptz),
--   public.shift_alert_supervisors(uuid, uuid), public.shift_zone_progress(uuid, uuid, uuid, date),
--   public.shift_alert_in_window(text, date, timestamptz, timestamptz, timestamptz),
--   public.supervisor_job_shift_starts(uuid), public.my_shifts_today(), public.my_upcoming_shifts(),
--   public.start_my_shift(uuid, timestamptz, date), public.shift_start_window(timestamptz, timestamptz), public.scheduled_shifts(date);
-- drop table public.shift_starts;
-- revoke select (start_time, end_time), update (start_time, end_time) on public.recurring_schedules from authenticated;
-- alter table public.recurring_schedules drop column start_time, drop column end_time;
-- drop function public.staff_shift_alerts_enabled(), public.shift_alerts_on();
-- alter table public.notification_settings drop column shift_alerts_enabled;
-- commit;
