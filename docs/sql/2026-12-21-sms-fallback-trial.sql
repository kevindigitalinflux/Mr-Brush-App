-- TRIAL for SMS stage 2. Runs the apply script exactly as written (sha256 prefix 702c85d6ebd8b263 of
-- docs/sql/2026-12-21-sms-fallback.sql), checks it against the real schema with fixture rows, then ENDS WITH AN
-- ERROR ON PURPOSE so the whole transaction rolls back. Nothing is saved. Read the error text: it is the report.
-- Expected last line: "TRIAL FINISHED, NOTHING SAVED".
begin;
create temp table trial_pre on commit drop as
select p.proname::text as name, md5(replace(p.prosrc, E'\r', '')) as md5
from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname in ('prepare_notification',
  'enqueue_timed_notifications', 'record_notification_reminder', 'enqueue_filed_complaint',
  'enqueue_notification', 'finish_notification', 'notification_evening_facilities');

-- ================= APPLY SCRIPT BODY (unchanged, without its final commit) =================
-- SMS stage 2: one text to a supervisor or manager when a complaint or important shift alert was missed.
-- Ships dark: needs notification_settings.sms_fallback_enabled AND sms_enabled, and test mode still applies.
-- Replaced live functions were checked against the repo on 2026-12-21 (body md5 equal, CRLF removed):
--   prepare_notification, enqueue_timed_notifications, record_notification_reminder: 2026-12-18-notifications-stage3.sql
--   enqueue_filed_complaint: 2026-12-09-notifications-stage2.sql
-- Unchanged: enqueue_notification, finish_notification, record_sms_submit/report, notification_evening_facilities.
begin;
set local search_path = '';

alter table public.notification_settings add column sms_fallback_enabled boolean not null default false;
alter table public.notification_queue add column opened_at timestamptz;
alter table public.notification_queue
  drop constraint notification_queue_kind_check,
  add constraint notification_queue_kind_check check (kind in (
    'complaint', 'reclean', 'evening', 'payroll', 'install_link', 'shift_summary', 'shift_nudge',
    'shift_not_started', 'shift_finished', 'shift_unfinished', 'alert_text'));

-- Preserve the deployed definitions, including any operational patches, for rollback.
create table public.notification_sms_fallback_rollback (definition text not null);
alter table public.notification_sms_fallback_rollback enable row level security;
revoke all on public.notification_sms_fallback_rollback from public, anon, authenticated, service_role;
insert into public.notification_sms_fallback_rollback
select pg_get_functiondef(signature::regprocedure)
from unnest(array['public.enqueue_timed_notifications(timestamptz)', 'public.prepare_notification(uuid,uuid)',
  'public.record_notification_reminder(uuid,uuid,text,text)', 'public.enqueue_filed_complaint()']) as signatures(signature);

-- An alert counts as opened when its bell row is read, or the person taps the phone notification.
create function public.mark_queue_opened_from_bell() returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  if coalesce(new.metadata->>'queue_id', '') ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
    update public.notification_queue q set opened_at = statement_timestamp()
    where q.id = (new.metadata->>'queue_id')::uuid and q.recipient_id = new.user_id and q.opened_at is null;
  end if;
  return null;
exception when others then
  raise warning 'Opened time was not recorded (%)', sqlstate;
  return null;
end;
$$;

create trigger notifications_mark_opened after update of is_read on public.notifications for each row
when (new.is_read and old.is_read is distinct from new.is_read)
execute function public.mark_queue_opened_from_bell();

create function public.mark_notification_opened(p_id uuid) returns void
language plpgsql volatile security definer set search_path = ''
as $$
begin
  if auth.uid() is null or coalesce(auth.jwt()->>'is_anonymous', 'false') = 'true' then return; end if;
  update public.notification_queue q set opened_at = statement_timestamp()
  where q.id = p_id and q.recipient_id = auth.uid() and q.opened_at is null;
end;
$$;

-- Queues at most one text per missed alert. Never reads request data; only queue rows.
create function public.enqueue_sms_fallbacks(p_when timestamptz) returns void
language plpgsql security definer set search_path = ''
as $$
declare
  settings public.notification_settings%rowtype;
begin
  select * into strict settings from public.notification_settings;
  if not settings.sms_enabled or not settings.sms_fallback_enabled then return; end if;
  insert into public.notification_queue(kind, recipient_id, params, channel, send_after, dedupe_key, status, url)
  select 'alert_text', src.recipient_id,
    jsonb_build_object('source_id', src.id, 'source_kind', src.kind),
    'sms', public.notification_send_after(p_when, settings.quiet_start, settings.quiet_end),
    'smsfb:' || src.id, 'pending', src.url
  from public.notification_queue src
  join public.profiles p on p.id = src.recipient_id and p.role = 'supervisor' and p.is_active
  where src.kind in ('complaint', 'shift_not_started', 'shift_finished', 'shift_unfinished')
    and src.opened_at is null
    and (not settings.test_mode or coalesce(src.recipient_id = any(settings.test_allow_list), false))
    and (
      -- Push could not be sent at all: the text is due now.
      (src.finished_at > p_when - interval '3 hours' and src.finished_at <= p_when and (
        (src.status = 'dropped' and src.last_error in ('no_push_subscription', 'no_contact_email'))
        or (src.status = 'failed' and (src.last_error = 'push_refused' or src.last_error like 'smtp\_%'))))
      -- Push was accepted but is still unopened 15 minutes later.
      or (src.status = 'sent' and src.sent_at <= p_when - interval '15 minutes'
        and src.sent_at > p_when - interval '3 hours'))
  on conflict (dedupe_key) do nothing;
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
  if settings.sms_enabled and settings.sms_fallback_enabled then
    begin
      perform public.enqueue_sms_fallbacks(p_when);
    exception when others then
      raise warning 'Text fallbacks were not queued (%)', sqlstate;
    end;
  end if;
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
    returning q.id, q.recipient_id, q.kind, q.url
  )
  insert into public.notifications(user_id, title, message, is_read, metadata)
  select recipient_id, p_title, p_message, false, jsonb_build_object('type', kind, 'url', url, 'queue_id', id) from once;
end;
$$;

create or replace function public.enqueue_filed_complaint() returns trigger
language plpgsql security definer set search_path = ''
as $$
declare
  recipient record;
  queue_id uuid;
  facility_name text;
  subject text := left(new.title, 80);
  headline text;
  body text;
begin
  -- A notification fault must never stop a complaint from being filed.
  begin
  select f.name into strict facility_name from public.facilities f
  where f.id = new.facility_id and f.company_id = new.company_id;

  for recipient in
    select p.id, p.language_preference from public.profiles p
    cross join public.notification_settings s
    where p.role = 'supervisor' and p.is_active and p.company_id = new.company_id
      and (p.id = any(s.extra_recipient_ids) or exists (
        select 1 from public.supervisor_facilities sf where sf.profile_id = p.id and sf.facility_id = new.facility_id
      ))
  loop
    queue_id := public.enqueue_notification('complaint', recipient.id,
      jsonb_build_object('complaint_id', new.id, 'facility', facility_name, 'title', subject),
      'complaint:' || new.id || ':' || recipient.id, '/supervisor/issues', statement_timestamp());
    if queue_id is not null then
      headline := case recipient.language_preference
        when 'es' then 'Nueva queja: ' when 'pt' then 'Nova reclamação: ' else 'New complaint: ' end || subject;
      body := case recipient.language_preference
        when 'es' then 'Nueva queja en ' when 'pt' then 'Nova reclamação em ' else 'New complaint at ' end
        || facility_name || ': ' || subject;
      insert into public.notifications(user_id, title, message, is_read, metadata)
      values (recipient.id, headline, body, false,
        jsonb_build_object('type', 'complaint', 'url', '/supervisor/issues', 'complaint_id', new.id, 'queue_id', queue_id));
      update public.notification_queue set bell_written = true where id = queue_id;
    end if;
  end loop;
  exception when others then
    raise warning 'complaint notification not queued: %', sqlerrm;
  end;
  return new;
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
  src_row public.notification_queue%rowtype;
  complaint_status text;
begin
  select * into item from public.notification_queue q
  where q.id = p_id and q.claim_token = p_claim and q.status = 'sending' for update;
  if not found then return null; end if;
  select * into strict settings from public.notification_settings;
  select * into recipient from public.profiles p where p.id = item.recipient_id;
  updated_params := item.params;

  if item.kind = 'alert_text' and not settings.sms_fallback_enabled then
    reason := 'sms_fallback_off';
  elsif not settings.shift_alerts_enabled and item.kind in ('shift_summary', 'shift_nudge', 'shift_not_started', 'shift_finished', 'shift_unfinished') then
    reason := 'shift_alerts_off';
  elsif settings.test_mode and not coalesce(item.recipient_id = any(settings.test_allow_list), false) then
    reason := 'test_mode';
  elsif recipient.is_active is distinct from true
     or recipient.role::text is distinct from (case when item.kind in ('alert_text', 'complaint', 'payroll', 'shift_summary', 'shift_not_started', 'shift_finished', 'shift_unfinished') then 'supervisor' else 'cleaner' end)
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
  elsif item.kind = 'alert_text' then
    -- A text about a missed alert is sent only while that alert is still true and still unopened.
    if item.channel <> 'sms' then
      reason := 'invalid_channel';
    elsif not settings.sms_enabled then
      reason := 'sms_disabled';
    elsif not coalesce(recipient.phone ~ '^[+]44[1-9][0-9]{9}$', false) then
      reason := 'no_phone';
    else
      select * into src_row from public.notification_queue q where q.id = (item.params->>'source_id')::uuid;
      if not found or src_row.recipient_id <> item.recipient_id
        or src_row.kind not in ('complaint', 'shift_not_started', 'shift_finished', 'shift_unfinished') then
        reason := 'alert_source_missing';
      elsif src_row.opened_at is not null then
        reason := 'alert_opened';
      elsif src_row.kind = 'complaint' then
        select c.status into complaint_status from public.complaints c
        where c.id = (src_row.params->>'complaint_id')::uuid and c.company_id = recipient.company_id
          and (recipient.id = any(settings.extra_recipient_ids) or exists (
            select 1 from public.supervisor_facilities sf where sf.profile_id = recipient.id and sf.facility_id = c.facility_id));
        if complaint_status is null or complaint_status not in ('received', 'open') then
          reason := 'complaint_no_longer_open';
        else
          updated_params := item.params || jsonb_build_object('alert', jsonb_build_object('facility', src_row.params->>'facility'));
        end if;
      elsif not settings.shift_alerts_enabled then
        reason := 'shift_alerts_off';
      else
        -- Judge the alert at the moment it was sent: it is still unopened, so only the facts must still hold.
        select * into shift_details from public.shift_alert_detail(src_row.kind, recipient.id, src_row.params,
          coalesce(src_row.finished_at, run_at));
        reason := shift_details.reason;
        updated_params := item.params || jsonb_build_object('alert', shift_details.details);
      end if;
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
    elsif item.kind = 'alert_text' and (
      select count(*) from public.notification_queue q where q.kind = 'alert_text' and q.recipient_id = item.recipient_id
        and q.id <> item.id and (
        (q.status = 'sent' and (q.sent_at at time zone 'Europe/London')::date = sms_day)
        or (q.params->>'sms_reserved_day' = to_char(sms_day, 'YYYY-MM-DD') and
          (q.status = 'sending' or (q.status = 'failed' and q.last_error = 'send_outcome_unknown')))
      )
    ) >= 5 then reason := 'fallback_recipient_cap';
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

revoke all on function public.mark_queue_opened_from_bell(), public.mark_notification_opened(uuid),
  public.enqueue_sms_fallbacks(timestamptz) from public, anon, authenticated, service_role;
grant execute on function public.mark_notification_opened(uuid) to authenticated;

-- ================= END OF APPLY SCRIPT BODY =================

create function pg_temp.try_prepare(p_source uuid) returns text language plpgsql as $f$
declare qid uuid := gen_random_uuid(); tok uuid := gen_random_uuid(); res jsonb; src public.notification_queue%rowtype; r text;
begin
  select * into src from public.notification_queue where id = p_source;
  insert into public.notification_queue(id, kind, recipient_id, params, channel, send_after, dedupe_key, status,
    claim_token, claimed_at, attempts, url)
  values (qid, 'alert_text', src.recipient_id, jsonb_build_object('source_id', p_source, 'source_kind', src.kind),
    'sms', now(), 'trial:' || qid, 'sending', tok, now(), 1, src.url);
  res := public.prepare_notification(qid, tok);
  if res is not null then
    return 'send:' || (res->>'channel') || ':' || coalesce(res->'params'->'alert'->>'facility', '-') || ':'
      || coalesce(res->'params'->'alert'->>'cleaner', '-') || ':' || coalesce(res->>'phone', 'nophone');
  end if;
  select 'dropped:' || coalesce(q.last_error, q.status) into r from public.notification_queue q where q.id = qid;
  return r;
end;
$f$;

create function pg_temp.fixture(p_kind text, p_recipient uuid, p_params jsonb, p_status text, p_error text, p_ago interval,
  p_opened boolean default false, p_url text default '/supervisor/issues') returns uuid language plpgsql as $f$
declare qid uuid := gen_random_uuid();
begin
  insert into public.notification_queue(id, kind, recipient_id, params, channel, send_after, dedupe_key, status,
    last_error, sent_at, finished_at, url, opened_at)
  values (qid, p_kind, p_recipient, p_params, 'push', now() - p_ago, 'trial:' || qid, p_status, p_error,
    case when p_status = 'sent' then now() - p_ago end, now() - p_ago, p_url, case when p_opened then now() end);
  return qid;
end;
$f$;

do $trial$
declare
  r text := '';
  s3 uuid; c4 uuid; client uuid; fac uuid; comp uuid; d date := (now() at time zone 'Europe/London')::date;
  complaint_id uuid; qa uuid; qb uuid; qc uuid; qd uuid; qe uuid; qf uuid; qg uuid; qh uuid; q_old uuid; qs uuid;
  prm jsonb; txt text; ok boolean; n int; tok uuid; res jsonb; sched uuid; c7 uuid; st timestamptz; en timestamptz;
  bell uuid; guard int := 0; phone_s3 text;
begin
  select id into strict s3 from public.profiles where display_id = 'S0003';
  select id into strict c4 from public.profiles where display_id = 'C0004';
  select id into strict c7 from public.profiles where display_id = 'C0007';
  select phone into phone_s3 from public.profiles where display_id = 'S0003';
  select id into strict client from public.profiles where display_id = 'CL0003';
  select f.id, f.company_id into strict fac, comp from public.facilities f where f.name like 'Journey%' limit 1;
  update public.notification_settings set sms_enabled = true, sms_fallback_enabled = false, shift_alerts_enabled = true,
    test_mode = true, test_allow_list = (select array_agg(distinct x) from unnest(test_allow_list || s3 || c4) x),
    quiet_start = time '00:00', quiet_end = time '00:00', sms_daily_cap = 200;
  update public.recurring_schedules set active = true where name = 'Part time Wed/Thu';
  while extract(isodow from d) <> 3 loop d := d + 1; end loop;
  r := r || E'Trial date (a Wednesday): ' || d || E'\n';

  -- 1 schema, constraint, fingerprints, permissions
  select pg_get_constraintdef(oid) into txt from pg_constraint where conname = 'notification_queue_kind_check' and conrelid = 'public.notification_queue'::regclass;
  ok := txt like '%install_link%' and txt like '%complaint%' and txt like '%reclean%' and txt like '%evening%' and txt like '%payroll%'
    and txt like '%shift_summary%' and txt like '%shift_nudge%' and txt like '%shift_not_started%' and txt like '%shift_finished%'
    and txt like '%shift_unfinished%' and txt like '%alert_text%';
  r := r || (case when ok then 'PASS' else 'FAIL' end) || E' kind constraint keeps every old kind and adds alert_text\n';
  select string_agg(p.name || ': ' || case when md5(replace(f.prosrc, E'\r', '')) = p.md5 then 'UNCHANGED' else 'changed' end, '; ' order by p.name)
    into txt from pg_temp.trial_pre p join pg_proc f on f.proname = p.name and f.pronamespace = 'public'::regnamespace;
  r := r || 'INFO function fingerprints: ' || txt || E'\n';
  ok := not exists (select 1 from pg_temp.trial_pre p join pg_proc f on f.proname = p.name and f.pronamespace = 'public'::regnamespace
    where p.name in ('enqueue_notification', 'finish_notification', 'notification_evening_facilities') and md5(replace(f.prosrc, E'\r', '')) <> p.md5);
  r := r || (case when ok then 'PASS' else 'FAIL' end) || E' enqueue_notification, finish_notification and notification_evening_facilities are unchanged\n';
  ok := (select pg_get_functiondef('public.enqueue_timed_notifications(timestamptz)'::regprocedure)) like '%evening_reminders_enabled%'
    and (select pg_get_functiondef('public.enqueue_timed_notifications(timestamptz)'::regprocedure)) like '%enqueue_shift_day_notifications%'
    and (select pg_get_functiondef('public.enqueue_timed_notifications(timestamptz)'::regprocedure)) like '%enqueue_sms_fallbacks%';
  r := r || (case when ok then 'PASS' else 'FAIL' end) || E' timed function keeps evening and shift logic and adds the fallback sweep\n';
  ok := (select pg_get_functiondef('public.prepare_notification(uuid,uuid)'::regprocedure)) like '%install_link%'
    and (select pg_get_functiondef('public.prepare_notification(uuid,uuid)'::regprocedure)) like '%shift_alerts_off%'
    and (select pg_get_functiondef('public.prepare_notification(uuid,uuid)'::regprocedure)) like '%install_id_changed%'
    and (select pg_get_functiondef('public.prepare_notification(uuid,uuid)'::regprocedure)) like '%cleaner_email_disabled%';
  r := r || (case when ok then 'PASS' else 'FAIL' end) || E' prepare_notification keeps install, shift and cleaner email logic\n';
  r := r || (case when (select not sms_fallback_enabled from public.notification_settings) is not null then 'PASS' else 'FAIL' end) || E' new switch exists\n';
  r := r || (case when has_function_privilege('authenticated', 'public.mark_notification_opened(uuid)', 'execute')
    and not has_function_privilege('anon', 'public.mark_notification_opened(uuid)', 'execute')
    and not has_function_privilege('authenticated', 'public.enqueue_sms_fallbacks(timestamptz)', 'execute')
    and not has_function_privilege('authenticated', 'public.mark_queue_opened_from_bell()', 'execute')
    then 'PASS' else 'FAIL' end) || E' permissions: only the opened RPC is callable by signed-in users, not by anon\n';

  -- 2 the existing complaint path still queues for the supervisor and now records the queue id on the bell row
  insert into public.complaints(filed_by, facility_id, severity, description, company_id, status, title)
  values (client, fac, 1, 'Trial complaint', comp, 'received', 'Trial complaint') returning id into complaint_id;
  select q.id into qa from public.notification_queue q where q.kind = 'complaint' and q.recipient_id = s3
    and q.params->>'complaint_id' = complaint_id::text;
  r := r || (case when qa is not null then 'PASS' else 'FAIL' end) || E' complaint trigger still queues a push for S0003\n';
  select n.id into bell from public.notifications n where n.user_id = s3 and n.metadata->>'complaint_id' = complaint_id::text;
  r := r || (case when bell is not null and (select n.metadata->>'queue_id' from public.notifications n where n.id = bell) = qa::text
    then 'PASS' else 'FAIL' end) || E' complaint bell row carries the queue id\n';
  tok := gen_random_uuid();
  update public.notification_queue set status = 'sending', claim_token = tok, claimed_at = now(), attempts = 1 where id = qa;
  res := public.prepare_notification(qa, tok);
  r := r || (case when res is not null and res->>'channel' = 'push' and res->>'kind' = 'complaint' then 'PASS' else 'FAIL' end) || E' existing complaint push still prepares as a push\n';

  -- 3 opened signals
  update public.notifications set is_read = true where id = bell;
  r := r || (case when (select opened_at from public.notification_queue where id = qa) is not null then 'PASS' else 'FAIL' end) || E' reading the bell row records opened_at\n';
  update public.notification_queue set opened_at = null where id = qa;
  qc := pg_temp.fixture('complaint', s3, jsonb_build_object('complaint_id', complaint_id, 'facility', 'Trial site'), 'sent', null, interval '5 minutes');
  insert into public.notifications(user_id, title, message, is_read, metadata)
  values (c4, 't', 'm', false, jsonb_build_object('type', 'complaint', 'queue_id', qc)) returning id into bell;
  update public.notifications set is_read = true where id = bell;
  r := r || (case when (select opened_at from public.notification_queue where id = qc) is null then 'PASS' else 'FAIL' end) || E' another person reading a bell row cannot mark this alert opened\n';
  perform set_config('request.jwt.claims', json_build_object('sub', c4, 'role', 'authenticated')::text, true);
  perform public.mark_notification_opened(qc);
  r := r || (case when (select opened_at from public.notification_queue where id = qc) is null then 'PASS' else 'FAIL' end) || E' the opened RPC ignores someone else''s alert\n';
  perform set_config('request.jwt.claims', json_build_object('sub', s3, 'role', 'authenticated')::text, true);
  perform public.mark_notification_opened(qc);
  r := r || (case when (select opened_at from public.notification_queue where id = qc) is not null then 'PASS' else 'FAIL' end) || E' the opened RPC records the recipient''s own tap\n';
  perform set_config('request.jwt.claims', '', true);
  update public.notification_queue set opened_at = null where id = qc;
  -- payroll bell rows also carry the queue id
  qs := gen_random_uuid(); tok := gen_random_uuid();
  insert into public.notification_queue(id, kind, recipient_id, params, channel, send_after, dedupe_key, status, claim_token, claimed_at, attempts, url)
  values (qs, 'payroll', s3, jsonb_build_object('month', '2026-12', 'count', 1), 'push', now(), 'trial:' || qs, 'sending', tok, now(), 1, '/supervisor/pay-records');
  perform public.record_notification_reminder(qs, tok, 'Trial', 'Trial body');
  r := r || (case when exists (select 1 from public.notifications n where n.user_id = s3 and n.metadata->>'queue_id' = qs::text and n.metadata->>'type' = 'payroll')
    then 'PASS' else 'FAIL' end) || E' reminder bell rows carry the queue id\n';

  -- 4 sweeper: nothing while the fallback switch is off; then exactly the right sources
  prm := jsonb_build_object('complaint_id', complaint_id, 'facility', 'Trial site');
  update public.notification_queue set status = 'dropped', last_error = 'no_push_subscription', finished_at = now() - interval '1 minute', claim_token = null where id = qa;
  qb := pg_temp.fixture('complaint', s3, prm, 'sent', null, interval '20 minutes');
  qd := pg_temp.fixture('complaint', s3, prm, 'sent', null, interval '20 minutes', true);
  qe := pg_temp.fixture('complaint', s3, prm, 'dropped', 'test_mode', interval '20 minutes');
  qf := pg_temp.fixture('shift_summary', s3, jsonb_build_object('shift_date', d), 'sent', null, interval '20 minutes', false, '/supervisor/jobs');
  qg := pg_temp.fixture('complaint', s3, prm, 'failed', 'push_refused', interval '2 minutes');
  qh := pg_temp.fixture('complaint', s3, prm, 'dropped', 'no_push_subscription', interval '5 hours');
  q_old := pg_temp.fixture('complaint', s3, prm, 'sent', null, interval '4 hours');
  perform public.enqueue_sms_fallbacks(now());
  select count(*) into n from public.notification_queue where kind = 'alert_text' and dedupe_key like 'smsfb:%';
  r := r || (case when n = 0 then 'PASS' else 'FAIL' end) || E' fallback switch off: sweeper queues nothing\n';
  update public.notification_settings set sms_fallback_enabled = true;
  perform public.enqueue_sms_fallbacks(now());
  perform public.enqueue_sms_fallbacks(now());
  select count(*) into n from public.notification_queue where dedupe_key in ('smsfb:' || qa, 'smsfb:' || qb, 'smsfb:' || qg);
  r := r || (case when n = 3 then 'PASS' else 'FAIL ' || n end) || E' texts queued once each for: no device, unopened after 15 minutes, push refused (sweeper run twice)\n';
  select count(*) into n from public.notification_queue where dedupe_key in ('smsfb:' || qc, 'smsfb:' || qd, 'smsfb:' || qe,
    'smsfb:' || qf, 'smsfb:' || qh, 'smsfb:' || q_old);
  r := r || (case when n = 0 then 'PASS' else 'FAIL ' || n end) || E' no text for: only 5 minutes old, already opened, test-mode drop, summary, 5 hours old, 4 hours old\n';
  r := r || (case when not exists (select 1 from public.notification_queue q where q.kind = 'alert_text' and q.status <> 'pending' and q.dedupe_key like 'smsfb:%')
    and (select channel from public.notification_queue where dedupe_key = 'smsfb:' || qa) = 'sms' then 'PASS' else 'FAIL' end) || E' queued texts are pending sms rows\n';
  -- a cleaner is never a recipient
  qs := pg_temp.fixture('complaint', c4, prm, 'dropped', 'no_push_subscription', interval '1 minute');
  perform public.enqueue_sms_fallbacks(now());
  r := r || (case when not exists (select 1 from public.notification_queue where dedupe_key = 'smsfb:' || qs) then 'PASS' else 'FAIL' end) || E' no text is queued for a cleaner\n';

  -- 5 prepare: send-time checks
  txt := pg_temp.try_prepare(qa);
  r := r || (case when txt like 'send:sms:%:-:+44%' and txt not like 'send:sms:-:%' then 'PASS' else 'FAIL ' || txt end) || E' open complaint: text is prepared with the site and a phone\n';
  update public.notification_queue set opened_at = now() where id = qg;
  txt := pg_temp.try_prepare(qg);
  r := r || (case when txt = 'dropped:alert_opened' then 'PASS' else 'FAIL ' || txt end) || E' opened alert: text dropped\n';
  update public.notification_settings set sms_fallback_enabled = false;
  txt := pg_temp.try_prepare(qa);
  r := r || (case when txt = 'dropped:sms_fallback_off' then 'PASS' else 'FAIL ' || txt end) || E' fallback switch off: text dropped\n';
  update public.notification_settings set sms_fallback_enabled = true, sms_enabled = false;
  txt := pg_temp.try_prepare(qa);
  r := r || (case when txt = 'dropped:sms_disabled' then 'PASS' else 'FAIL ' || txt end) || E' texting switch off: text dropped\n';
  update public.notification_settings set sms_enabled = true, test_allow_list = array[c4];
  txt := pg_temp.try_prepare(qa);
  r := r || (case when txt = 'dropped:test_mode' then 'PASS' else 'FAIL ' || txt end) || E' test mode and not allowed: text dropped\n';
  update public.notification_settings set test_allow_list = array[s3, c4];
  update public.profiles set phone = null where id = s3;
  txt := pg_temp.try_prepare(qa);
  r := r || (case when txt = 'dropped:no_phone' then 'PASS' else 'FAIL ' || txt end) || E' no valid phone: text dropped\n';
  update public.profiles set phone = phone_s3 where id = s3;
  txt := pg_temp.try_prepare(qa);
  r := r || (case when txt like 'send:sms:%' then 'PASS' else 'FAIL ' || txt end) || E' recovers when the phone is valid again\n';
  while guard < 12 loop
    guard := guard + 1;
    txt := pg_temp.try_prepare(qa);
    exit when txt not like 'send:sms:%';
  end loop;
  select count(*) into n from public.notification_queue where kind = 'alert_text' and recipient_id = s3 and status = 'sending'
    and params->>'sms_reserved_day' is not null;
  r := r || (case when txt = 'dropped:fallback_recipient_cap' and n = 5 then 'PASS' else 'FAIL ' || txt || ' ' || n end) || E' sixth text in a day: dropped by the per-person cap of 5\n';
  update public.notification_queue set status = 'dropped', last_error = 'trial_reset' where kind = 'alert_text' and status = 'sending';
  update public.complaints set status = 'acknowledged' where id = complaint_id;
  txt := pg_temp.try_prepare(qb);
  r := r || (case when txt = 'dropped:complaint_no_longer_open' then 'PASS' else 'FAIL ' || txt end) || E' complaint already answered: text dropped\n';
  update public.complaints set status = 'received' where id = complaint_id;

  -- 6 shift alerts: use Cristina's real schedule on the next Wednesday
  select s.schedule_id, s.start_at, s.end_at into sched, st, en from public.scheduled_shifts(d) s where s.cleaner_id = c7 limit 1;
  r := r || (case when sched is not null then 'PASS' else 'FAIL' end) || E' fixture shift found for C0007\n';
  prm := jsonb_build_object('shift_date', d, 'schedule_id', sched, 'cleaner_id', c7);
  qs := gen_random_uuid();
  insert into public.notification_queue(id, kind, recipient_id, params, channel, send_after, dedupe_key, status, sent_at, finished_at, url)
  values (qs, 'shift_not_started', s3, prm, 'push', st + interval '45 minutes', 'trial:' || qs, 'sent', st + interval '45 minutes', st + interval '45 minutes', '/supervisor/jobs');
  txt := pg_temp.try_prepare(qs);
  r := r || (case when txt like 'send:sms:%:%:+44%' and txt not like '%:-:%' then 'PASS' else 'FAIL ' || txt end) || E' not started: text prepared with site and cleaner name\n';
  insert into public.shift_starts(cleaner_id, schedule_id, shift_date, started_at) values (c7, sched, d, st + interval '50 minutes');
  txt := pg_temp.try_prepare(qs);
  r := r || (case when txt = 'dropped:shift_already_started' then 'PASS' else 'FAIL ' || txt end) || E' cleaner started in the meantime: text dropped\n';
  update public.notification_settings set shift_alerts_enabled = false;
  txt := pg_temp.try_prepare(qs);
  r := r || (case when txt = 'dropped:shift_alerts_off' then 'PASS' else 'FAIL ' || txt end) || E' shift alerts switched off: text dropped\n';
  update public.notification_settings set shift_alerts_enabled = true;
  qs := gen_random_uuid();
  insert into public.notification_queue(id, kind, recipient_id, params, channel, send_after, dedupe_key, status, sent_at, finished_at, url)
  values (qs, 'shift_unfinished', s3, prm, 'push', en + interval '45 minutes', 'trial:' || qs, 'sent', en + interval '45 minutes', en + interval '45 minutes', '/supervisor/jobs');
  txt := pg_temp.try_prepare(qs);
  r := r || (case when txt = 'dropped:all_zones_done' then 'PASS' else 'FAIL ' || txt end) || E' unfinished alert with no open zones: text dropped\n';
  qs := gen_random_uuid();
  insert into public.notification_queue(id, kind, recipient_id, params, channel, send_after, dedupe_key, status, sent_at, finished_at, url)
  values (qs, 'shift_finished', s3, prm, 'push', en, 'trial:' || qs, 'sent', en, en, '/supervisor/jobs');
  txt := pg_temp.try_prepare(qs);
  r := r || (case when txt = 'dropped:shift_not_done' then 'PASS' else 'FAIL ' || txt end) || E' finished alert when zones are not all done: text dropped\n';

  -- 7 the install text and the other kinds still prepare as before
  qs := gen_random_uuid(); tok := gen_random_uuid();
  insert into public.notification_queue(id, kind, recipient_id, params, channel, send_after, dedupe_key, status, claim_token, claimed_at, attempts, url)
  values (qs, 'install_link', c4, jsonb_build_object('display_id', 'C0004'), 'sms', now(), 'trial:' || qs, 'sending', tok, now(), 1, '/install');
  res := public.prepare_notification(qs, tok);
  r := r || (case when res is not null and res->>'channel' = 'sms' and res->>'kind' = 'install_link' and res->>'display_id' = 'C0004' then 'PASS' else 'FAIL' end) || E' install-link text still prepares\n';

  raise exception E'TRIAL FINISHED, NOTHING SAVED\n%\nIf any line above says FAIL, do NOT run the apply script and send this text to Claude.', r;
end;
$trial$;
