begin;

alter table public.notification_settings
  add column sms_enabled boolean not null default false,
  add column sms_daily_cap integer not null default 20 check (sms_daily_cap between 1 and 200);

alter table public.notification_queue
  drop constraint notification_queue_kind_check,
  add constraint notification_queue_kind_check check (kind in ('complaint', 'reclean', 'evening', 'payroll', 'install_link')),
  drop constraint notification_queue_channel_check,
  add constraint notification_queue_channel_check check (channel in ('push', 'email', 'sms')),
  drop constraint notification_queue_url_check,
  add constraint notification_queue_url_check check (url in ('/supervisor/issues', '/supervisor/pay-records', '/cleaner/notifications', '/cleaner/home', '/install'));

create table public.sms_log (
  id uuid primary key default gen_random_uuid(),
  queue_id uuid unique references public.notification_queue(id) on delete cascade,
  to_hash text check (to_hash ~ '^[0-9a-f]{64}$'),
  provider_message_id text not null unique,
  segments int check (segments > 0),
  status text not null check (status in ('submitted', 'delivered', 'failed', 'rejected', 'unknown_status')),
  failure_code int,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table public.sms_log enable row level security;
revoke all on public.sms_log from public, anon, authenticated, service_role;
grant select on public.sms_log to service_role;

create function public.sms_daily_usage(p_day date) returns bigint
language sql volatile security definer set search_path = ''
as $$
  select count(*) from public.notification_queue q where q.channel = 'sms' and (
    (q.status = 'sent' and (q.sent_at at time zone 'Europe/London')::date = p_day)
    or (q.params->>'sms_reserved_day' = to_char(p_day, 'YYYY-MM-DD') and
      (q.status = 'sending' or (q.status = 'failed' and q.last_error = 'send_outcome_unknown')))
  );
$$;

create function public.send_install_link(p_cleaner uuid) returns text
language plpgsql security definer set search_path = ''
as $$
declare
  recipient public.profiles%rowtype;
  settings public.notification_settings%rowtype;
  run_at timestamptz := statement_timestamp();
  london_day date := (run_at at time zone 'Europe/London')::date;
  send_key text := 'install:' || p_cleaner || ':' || to_char(london_day, 'YYYY-MM-DD');
  queued_id uuid;
begin
  select p.* into recipient from public.profiles p
  where p.id = p_cleaner and p.role = 'cleaner' and p.is_active
    and exists (select 1 from public.supervisor_team_setup() staff where staff.id = p_cleaner);
  if not found then return 'not_allowed'; end if;
  select * into strict settings from public.notification_settings for update;
  if not settings.sms_enabled then return 'sms_disabled'; end if;
  if not coalesce(recipient.phone ~ '^[+]44[1-9][0-9]{9}$', false) then return 'no_phone'; end if;
  if exists (select 1 from public.notification_queue q where q.dedupe_key = send_key) then return 'already_sent_today'; end if;
  if public.sms_daily_usage(london_day) >= settings.sms_daily_cap then return 'daily_cap'; end if;

  queued_id := public.enqueue_notification('install_link', p_cleaner,
    jsonb_build_object('display_id', recipient.display_id, 'language', coalesce(recipient.language_preference, 'en')),
    send_key, '/install', run_at);
  if queued_id is not null then return 'queued'; end if;
  if settings.test_mode and not coalesce(p_cleaner = any(settings.test_allow_list), false) then return 'test_mode'; end if;
  return 'already_sent_today';
end;
$$;

create function public.record_sms_submit(p_queue uuid, p_phone text, p_message_id text, p_segments int) returns void
language plpgsql security definer set search_path = ''
as $$
begin
  if not coalesce(p_phone ~ '^[+]44[1-9][0-9]{9}$', false) or
    not coalesce(p_message_id ~ '^[A-Za-z0-9_-]{1,128}$', false) or p_segments is null or p_segments < 1 then
    raise exception 'Invalid SMS submit record';
  end if;
  insert into public.sms_log as l (queue_id, to_hash, provider_message_id, segments, status)
  select q.id, encode(sha256(convert_to(p_phone, 'UTF8')), 'hex'), p_message_id, p_segments, 'submitted'
  from public.notification_queue q where q.id = p_queue and q.channel = 'sms'
  on conflict (provider_message_id) do update set queue_id = excluded.queue_id,
    to_hash = excluded.to_hash, segments = excluded.segments
  where l.queue_id is null;
end;
$$;

create function public.record_sms_report(p_message_id text, p_status text, p_failure_code int) returns void
language plpgsql security definer set search_path = ''
as $$
begin
  if not coalesce(p_message_id ~ '^[A-Za-z0-9_-]{1,128}$', false) then return; end if;
  -- A report can arrive before the sender records acceptance. Join it later by provider ID.
  insert into public.sms_log as l (provider_message_id, status, failure_code)
  values (p_message_id, case when p_status in ('submitted', 'delivered', 'failed', 'rejected')
    then p_status else 'unknown_status' end, p_failure_code)
  on conflict (provider_message_id) do update set status = excluded.status, failure_code = excluded.failure_code,
    updated_at = statement_timestamp()
  where l.status <> 'delivered' and (excluded.status in ('delivered', 'failed', 'rejected')
    or (l.status in ('submitted', 'unknown_status') and excluded.status = 'unknown_status'))
    and (l.status, l.failure_code) is distinct from (excluded.status, excluded.failure_code);
end;
$$;

create function public.install_link_status(p_cleaner uuid) returns table(status text, updated_at timestamptz)
language sql stable security definer set search_path = ''
as $$
  select coalesce(l.status, case when q.status = 'sent' then 'submitted' else q.status end),
    coalesce(l.updated_at, q.finished_at, q.created_at)
  from public.notification_queue q left join public.sms_log l on l.queue_id = q.id
  where q.recipient_id = p_cleaner and q.kind = 'install_link' and q.channel = 'sms'
    and exists (select 1 from public.supervisor_team_setup() staff where staff.id = p_cleaner)
  order by q.created_at desc, q.id desc limit 1;
$$;

revoke all on function public.sms_daily_usage(date), public.send_install_link(uuid), public.install_link_status(uuid),
  public.record_sms_submit(uuid,text,text,int), public.record_sms_report(text,text,int) from public, anon, authenticated, service_role;
grant execute on function public.send_install_link(uuid), public.install_link_status(uuid) to authenticated;
grant execute on function public.record_sms_submit(uuid,text,text,int), public.record_sms_report(text,text,int) to service_role;

create or replace function public.enqueue_notification(
  p_kind text, p_recipient uuid, p_params jsonb, p_key text, p_url text, p_when timestamptz
) returns uuid language plpgsql security definer set search_path = ''
as $$
declare
  settings public.notification_settings%rowtype;
  blocked boolean;
  pending_id uuid;
begin
  select * into strict settings from public.notification_settings;
  blocked := settings.test_mode and not coalesce(p_recipient = any(settings.test_allow_list), false);
  insert into public.notification_queue(kind, recipient_id, params, channel, send_after, dedupe_key, status, last_error, finished_at, url)
  values (p_kind, p_recipient, p_params, case when p_kind = 'install_link' then 'sms' else 'push' end,
    public.notification_send_after(p_when, settings.quiet_start, settings.quiet_end),
    p_key, case when blocked then 'dropped' else 'pending' end,
    case when blocked then 'test_mode' end, case when blocked then p_when end, p_url)
  on conflict (dedupe_key) do nothing
  returning id into pending_id;
  return case when not blocked then pending_id end;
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
begin
  select * into item from public.notification_queue q
  where q.id = p_id and q.claim_token = p_claim and q.status = 'sending' for update;
  if not found then return null; end if;
  select * into strict settings from public.notification_settings;
  select * into recipient from public.profiles p where p.id = item.recipient_id;
  updated_params := item.params;

  if settings.test_mode and not coalesce(item.recipient_id = any(settings.test_allow_list), false) then
    reason := 'test_mode';
  elsif recipient.is_active is distinct from true
     or recipient.role::text is distinct from (case when item.kind in ('complaint', 'payroll') then 'supervisor' else 'cleaner' end)
  then
    reason := 'inactive_recipient';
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

create or replace function public.finish_notification(p_id uuid, p_claim uuid, p_outcome text, p_channel text, p_error text)
returns void language plpgsql security definer set search_path = ''
as $$
begin
  if p_outcome not in ('sent', 'retry', 'failed', 'dropped') or p_channel not in ('push', 'email', 'sms')
    or (p_error is not null and p_error !~ '^[a-z0-9_]{1,48}$')
  then raise exception 'Invalid notification outcome'; end if;
  update public.notification_queue q
  set status = case when p_outcome = 'retry' then case when q.attempts < 3 then 'pending' else 'failed' end else p_outcome end,
    channel = case when q.channel = 'sms' then 'sms' when q.channel = 'email' and q.kind <> 'complaint' then 'email' else p_channel end, last_error = p_error, claim_token = null,
    send_after = case when p_outcome = 'retry' and q.attempts < 3 then statement_timestamp()
      + case q.attempts when 1 then interval '1 minute' else interval '5 minutes' end else q.send_after end,
    sent_at = case when p_outcome = 'sent' then statement_timestamp() end,
    finished_at = case when p_outcome <> 'retry' or q.attempts = 3 then statement_timestamp() end
  where q.id = p_id and q.claim_token = p_claim and q.status = 'sending';
end;
$$;

commit;

-- Rollback. Stop the SMS sender and wait for in-flight requests before removing SMS rows.
-- begin;
--
-- create or replace function public.prepare_notification(p_id uuid, p_claim uuid)
-- returns jsonb language plpgsql security definer set search_path = ''
-- as $$
-- declare
--   item public.notification_queue%rowtype;
--   recipient public.profiles%rowtype;
--   settings public.notification_settings%rowtype;
--   reason text;
--   push_status text;
--   run_at timestamptz := statement_timestamp();
--   release_at timestamptz;
--   updated_params jsonb;
--   details text;
--   drafts bigint;
-- begin
--   select * into item from public.notification_queue q
--   where q.id = p_id and q.claim_token = p_claim and q.status = 'sending' for update;
--   if not found then return null; end if;
--   select * into strict settings from public.notification_settings;
--   select * into recipient from public.profiles p where p.id = item.recipient_id;
--   updated_params := item.params;
--
--   if settings.test_mode and not coalesce(item.recipient_id = any(settings.test_allow_list), false) then
--     reason := 'test_mode';
--   elsif recipient.is_active is distinct from true
--      or recipient.role::text is distinct from (case when item.kind in ('complaint', 'payroll') then 'supervisor' else 'cleaner' end)
--   then
--     reason := 'inactive_recipient';
--   elsif item.kind = 'complaint' then
--     if not exists (
--       select 1 from public.complaints c where c.id = (item.params->>'complaint_id')::uuid
--         and c.company_id = recipient.company_id
--         and (recipient.id = any(settings.extra_recipient_ids) or exists (
--           select 1 from public.supervisor_facilities sf where sf.profile_id = recipient.id and sf.facility_id = c.facility_id
--         ))
--     ) then reason := 'complaint_withdrawn_or_out_of_scope'; end if;
--   elsif item.kind = 'reclean' then
--     if not exists (
--       select 1 from public.cleaning_logs l where l.id = (item.params->>'log_id')::uuid
--         and l.cleaner_id = recipient.id and l.status = 'reclean_requested'
--     ) then reason := 'reclean_no_longer_requested'; end if;
--   elsif item.kind = 'evening' then
--     if (item.params->>'shift_date')::date <> (run_at at time zone 'Europe/London')::date + 1 then
--       reason := 'shift_not_tomorrow';
--     else
--       details := public.notification_evening_facilities(recipient.id, (item.params->>'shift_date')::date);
--       if details is null then reason := 'no_shift_tomorrow';
--       else updated_params := jsonb_set(updated_params, '{facility}', to_jsonb(details)); end if;
--     end if;
--   elsif item.kind = 'payroll' then
--     drafts := public.notification_payroll_drafts(recipient.id, ((item.params->>'month') || '-01')::date);
--     if drafts = 0 then reason := 'no_drafts_remaining';
--     else updated_params := jsonb_set(updated_params, '{count}', to_jsonb(drafts)); end if;
--   end if;
--
--   if reason is null and item.channel = 'email' and item.kind <> 'complaint' then
--     if not public.cleaner_email_kind(item.kind) or settings.cleaner_email_mode = 'off' then
--       reason := 'cleaner_email_disabled';
--     elsif nullif(btrim(recipient.contact_email), '') is null then
--       reason := 'no_contact_email';
--     elsif settings.cleaner_email_mode = 'fallback' then
--       select q.status into push_status from public.notification_queue q
--       where q.dedupe_key = left(item.dedupe_key, -6)
--         and q.recipient_id = item.recipient_id and q.kind = item.kind and q.channel = 'push';
--       if push_status = 'sent' then
--         reason := 'push_available';
--       elsif push_status in ('pending', 'sending') then
--         update public.notification_queue set status = 'pending', send_after = greatest(run_at + interval '1 minute',
--           public.notification_send_after(run_at, settings.quiet_start, settings.quiet_end)),
--           attempts = attempts - 1, claim_token = null where id = p_id;
--         return null;
--       elsif exists (select 1 from public.push_subscriptions ps
--         where ps.profile_id = item.recipient_id and ps.disabled_at is null)
--       then reason := 'push_available'; end if;
--     end if;
--   end if;
--
--   if reason is not null then
--     update public.notification_queue set status = 'dropped', last_error = reason,
--       finished_at = run_at, claim_token = null where id = p_id;
--     return null;
--   end if;
--   release_at := public.notification_send_after(run_at, settings.quiet_start, settings.quiet_end);
--   if release_at > run_at then
--     update public.notification_queue set status = 'pending', send_after = release_at, attempts = attempts - 1,
--       claim_token = null where id = p_id;
--     return null;
--   end if;
--   return jsonb_build_object('id', item.id, 'kind', item.kind, 'recipient_id', item.recipient_id,
--     'role', recipient.role, 'language', recipient.language_preference,
--     'channel', case when item.kind = 'complaint' then 'push' else item.channel end,
--     'email', case when item.kind = 'complaint' or item.channel = 'email' then recipient.contact_email end,
--     'first_name', case when item.channel = 'email' and item.kind = 'reclean' then substring(ltrim(recipient.full_name, E' \t\r\n') from '^[^[:space:]]+') end,
--     'url', item.url, 'params', updated_params);
-- end;
-- $$;
--
-- create or replace function public.finish_notification(p_id uuid, p_claim uuid, p_outcome text, p_channel text, p_error text)
-- returns void language plpgsql security definer set search_path = ''
-- as $$
-- begin
--   if p_outcome not in ('sent', 'retry', 'failed', 'dropped') or p_channel not in ('push', 'email')
--     or (p_error is not null and p_error !~ '^[a-z0-9_]{1,48}$')
--   then raise exception 'Invalid notification outcome'; end if;
--   update public.notification_queue q
--   set status = case when p_outcome = 'retry' then case when q.attempts < 3 then 'pending' else 'failed' end else p_outcome end,
--     channel = case when q.channel = 'email' and q.kind <> 'complaint' then 'email' else p_channel end, last_error = p_error, claim_token = null,
--     send_after = case when p_outcome = 'retry' and q.attempts < 3 then statement_timestamp()
--       + case q.attempts when 1 then interval '1 minute' else interval '5 minutes' end else q.send_after end,
--     sent_at = case when p_outcome = 'sent' then statement_timestamp() end,
--     finished_at = case when p_outcome <> 'retry' or q.attempts = 3 then statement_timestamp() end
--   where q.id = p_id and q.claim_token = p_claim and q.status = 'sending';
-- end;
-- $$;
--
-- create or replace function public.enqueue_notification(
--   p_kind text, p_recipient uuid, p_params jsonb, p_key text, p_url text, p_when timestamptz
-- ) returns uuid language plpgsql security definer set search_path = ''
-- as $$
-- declare
--   settings public.notification_settings%rowtype;
--   blocked boolean;
--   pending_id uuid;
-- begin
--   select * into strict settings from public.notification_settings;
--   blocked := settings.test_mode and not coalesce(p_recipient = any(settings.test_allow_list), false);
--   insert into public.notification_queue(kind, recipient_id, params, send_after, dedupe_key, status, last_error, finished_at, url)
--   values (p_kind, p_recipient, p_params, public.notification_send_after(p_when, settings.quiet_start, settings.quiet_end),
--     p_key, case when blocked then 'dropped' else 'pending' end,
--     case when blocked then 'test_mode' end, case when blocked then p_when end, p_url)
--   on conflict (dedupe_key) do nothing
--   returning id into pending_id;
--   return case when not blocked then pending_id end;
-- end;
-- $$;
--
-- drop function public.send_install_link(uuid), public.install_link_status(uuid), public.record_sms_submit(uuid,text,text,int), public.record_sms_report(text,text,int), public.sms_daily_usage(date);
--
-- drop table public.sms_log;
--
-- delete from public.notification_queue where channel = 'sms';
--
-- alter table public.notification_queue
--   drop constraint notification_queue_kind_check,
--   add constraint notification_queue_kind_check check (kind in ('complaint', 'reclean', 'evening', 'payroll')),
--   drop constraint notification_queue_channel_check,
--   add constraint notification_queue_channel_check check (channel in ('push', 'email')),
--   drop constraint notification_queue_url_check,
--   add constraint notification_queue_url_check check (url in ('/supervisor/issues', '/supervisor/pay-records', '/cleaner/notifications', '/cleaner/home'));
--
-- alter table public.notification_settings drop column sms_enabled, drop column sms_daily_cap;
--
-- commit;
