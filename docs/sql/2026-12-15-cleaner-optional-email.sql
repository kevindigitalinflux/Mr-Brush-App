-- Apply after the compatible sender is deployed. Review and trial before release.

begin;

create or replace function public.get_my_contact()
returns table (phone text, contact_email text, has_photo boolean, setup_complete boolean)
language sql stable security definer set search_path = ''
as $$
  select p.phone, p.contact_email, wd.photo_path is not null,
    coalesce(p.phone ~ '^[+]44[1-9][0-9]{9}$', false) and (p.role = 'cleaner' or p.contact_email is not null)
  from public.profiles p
  left join public.worker_details wd on wd.profile_id = p.id and wd.company_id = p.company_id
  where p.id = auth.uid() and p.is_active and p.role in ('cleaner', 'supervisor')
    and coalesce(auth.jwt()->>'is_anonymous', 'false') <> 'true';
$$;

create or replace function public.save_my_contact(p_phone text, p_email text)
returns void language plpgsql security definer set search_path = ''
as $$
declare
  v_input text := regexp_replace(translate(coalesce(p_phone, ''), chr(160) || chr(8239), '  '),
    '^[[:space:]]+|[[:space:]]+$', '', 'g');
  v_phone text;
  v_email text := nullif(lower(btrim(coalesce(p_email, ''))), '');
  v_role text;
begin
  select p.role into v_role from public.profiles p
  where p.id = auth.uid() and p.is_active and p.role in ('cleaner', 'supervisor');
  if coalesce(auth.jwt()->>'is_anonymous', 'false') = 'true' or v_role is null then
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

  if (v_email is null and v_role = 'supervisor') or length(v_email) > 254 or length(split_part(v_email, '@', 1)) > 64
    or v_email !~ '^[A-Za-z0-9_%+-]+([.][A-Za-z0-9_%+-]+)*@([A-Za-z0-9]([A-Za-z0-9-]{0,61}[A-Za-z0-9])?[.])+[A-Za-z]{2,63}$'
  then
    raise exception using errcode = 'MB002', message = 'Invalid contact email';
  end if;
  update public.profiles p set phone = v_phone, contact_email = v_email
  where p.id = auth.uid() and p.is_active and p.role = v_role;
  if not found then raise exception using errcode = '42501', message = 'Staff account required'; end if;
end;
$$;

create or replace function public.supervisor_team_setup()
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
    coalesce(p.phone ~ '^[+]44[1-9][0-9]{9}$', false) and (p.role = 'cleaner' or p.contact_email is not null),
    exists (select 1 from public.push_subscriptions ps where ps.profile_id = p.id
      and ps.disabled_at is null and ps.last_success_at is not null)
  from connected c
  join public.profiles p on p.id = c.cleaner_id and p.company_id = c.company_id and p.role = 'cleaner' and p.is_active
  left join public.worker_details wd on wd.profile_id = p.id and wd.company_id = p.company_id
  order by p.full_name, p.id;
$$;

alter table public.notification_settings add column cleaner_email_mode text not null default 'always'
  check (cleaner_email_mode in ('off', 'fallback', 'always'));

alter table public.notification_settings add column evening_reminders_enabled boolean not null default false;

create function public.cleaner_email_kind(p_kind text) returns boolean
language sql immutable set search_path = ''
as $$ select coalesce(p_kind in ('reclean'), false) $$;

create function public.enqueue_cleaner_email_copy() returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  if not public.cleaner_email_kind(new.kind) then return new; end if;
  insert into public.notification_queue(kind, recipient_id, channel, params, send_after, dedupe_key, status, url)
  select new.kind, new.recipient_id, 'email', new.params, new.send_after, new.dedupe_key || ':email', 'pending', new.url
  from public.notification_settings s
  join public.profiles p on p.id = new.recipient_id and p.role = 'cleaner' and p.is_active
  where s.cleaner_email_mode <> 'off' and nullif(btrim(p.contact_email), '') is not null
    and (not s.test_mode or coalesce(new.recipient_id = any(s.test_allow_list), false))
  on conflict (dedupe_key) do nothing;
  return new;
exception when others then
  raise warning 'cleaner notification email copy not queued: %', sqlstate;
  return new;
end;
$$;

create trigger notify_cleaner_email_copy after insert on public.notification_queue
  for each row when (new.channel = 'push' and new.status = 'pending')
  execute function public.enqueue_cleaner_email_copy();

revoke all on function public.cleaner_email_kind(text), public.enqueue_cleaner_email_copy()
  from public, anon, authenticated, service_role;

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
  return jsonb_build_object('id', item.id, 'kind', item.kind, 'recipient_id', item.recipient_id,
    'role', recipient.role, 'language', recipient.language_preference,
    'channel', case when item.kind = 'complaint' then 'push' else item.channel end,
    'email', case when item.kind = 'complaint' or item.channel = 'email' then recipient.contact_email end,
    'url', item.url, 'params', updated_params);
end;
$$;

create or replace function public.finish_notification(p_id uuid, p_claim uuid, p_outcome text, p_channel text, p_error text)
returns void language plpgsql security definer set search_path = ''
as $$
begin
  if p_outcome not in ('sent', 'retry', 'failed', 'dropped') or p_channel not in ('push', 'email')
    or (p_error is not null and p_error !~ '^[a-z0-9_]{1,48}$')
  then raise exception 'Invalid notification outcome'; end if;
  update public.notification_queue q
  set status = case when p_outcome = 'retry' then case when q.attempts < 3 then 'pending' else 'failed' end else p_outcome end,
    channel = case when q.channel = 'email' and q.kind <> 'complaint' then 'email' else p_channel end, last_error = p_error, claim_token = null,
    send_after = case when p_outcome = 'retry' and q.attempts < 3 then statement_timestamp()
      + case q.attempts when 1 then interval '1 minute' else interval '5 minutes' end else q.send_after end,
    sent_at = case when p_outcome = 'sent' then statement_timestamp() end,
    finished_at = case when p_outcome <> 'retry' or q.attempts = 3 then statement_timestamp() end
  where q.id = p_id and q.claim_token = p_claim and q.status = 'sending';
end;
$$;

commit;

-- Rollback. Stop the sender and drain in-flight claims first.
-- begin;
--
-- create or replace function public.get_my_contact()
-- returns table (phone text, contact_email text, has_photo boolean, setup_complete boolean)
-- language sql stable security definer set search_path = ''
-- as $$
--   select p.phone, p.contact_email, wd.photo_path is not null,
--     coalesce(p.phone ~ '^[+]44[1-9][0-9]{9}$', false) and p.contact_email is not null
--   from public.profiles p
--   left join public.worker_details wd on wd.profile_id = p.id and wd.company_id = p.company_id
--   where p.id = auth.uid() and p.is_active and p.role in ('cleaner', 'supervisor')
--     and coalesce(auth.jwt()->>'is_anonymous', 'false') <> 'true';
-- $$;
--
-- create or replace function public.save_my_contact(p_phone text, p_email text)
-- returns void language plpgsql security definer set search_path = ''
-- as $$
-- declare
--   v_input text := regexp_replace(translate(coalesce(p_phone, ''), chr(160) || chr(8239), '  '),
--     '^[[:space:]]+|[[:space:]]+$', '', 'g');
--   v_phone text;
--   v_email text := lower(btrim(coalesce(p_email, '')));
-- begin
--   if coalesce(auth.jwt()->>'is_anonymous', 'false') = 'true' or not exists (
--     select 1 from public.profiles p where p.id = auth.uid() and p.is_active and p.role in ('cleaner', 'supervisor')
--   ) then
--     raise exception using errcode = '42501', message = 'Staff account required';
--   end if;
--
--   -- The cover helper accepts local mobiles. Convert local UK landlines to international form too.
--   v_phone := regexp_replace(v_input, '[[:space:]()-]', '', 'g');
--   if v_phone ~ '^0[1-9][0-9]{9}$' then
--     v_phone := '+44' || substr(v_phone, 2);
--   end if;
--   begin
--     if v_input !~ '^[+]?[-()[:space:]0-9]+$' then
--       raise exception using errcode = '22023', message = 'Invalid UK phone format';
--     end if;
--     v_phone := public.cover_normalize_phone(v_phone);
--   exception when invalid_parameter_value then
--     raise exception using errcode = 'MB001', message = 'Invalid UK phone number';
--   end;
--   if v_phone is null or v_phone !~ '^[+]44[1-9][0-9]{9}$' then
--     raise exception using errcode = 'MB001', message = 'Invalid UK phone number';
--   end if;
--
--   if length(v_email) > 254 or length(split_part(v_email, '@', 1)) > 64
--     or v_email !~ '^[A-Za-z0-9_%+-]+([.][A-Za-z0-9_%+-]+)*@([A-Za-z0-9]([A-Za-z0-9-]{0,61}[A-Za-z0-9])?[.])+[A-Za-z]{2,63}$'
--   then
--     raise exception using errcode = 'MB002', message = 'Invalid contact email';
--   end if;
--   update public.profiles p set phone = v_phone, contact_email = v_email
--   where p.id = auth.uid() and p.is_active and p.role in ('cleaner', 'supervisor');
--   if not found then raise exception using errcode = '42501', message = 'Staff account required'; end if;
-- end;
-- $$;
--
-- create or replace function public.supervisor_team_setup()
-- returns table (
--   id uuid, full_name text, phone text, contact_email text, has_photo boolean,
--   setup_complete boolean, push_verified boolean
-- )
-- language sql stable security definer set search_path = ''
-- as $$
--   with caller as (
--     select s.id, s.company_id, (now() at time zone 'Europe/London')::date as today
--     from public.profiles s where s.id = auth.uid() and s.role = 'supervisor' and s.is_active
--       and coalesce(auth.jwt()->>'is_anonymous', 'false') <> 'true'
--   ), facilities as (
--     select sf.facility_id, c.company_id, c.today
--     from caller c join public.supervisor_facilities sf on sf.profile_id = c.id
--     join public.facilities f on f.id = sf.facility_id and f.company_id = c.company_id
--   ), connected as (
--     select h.cleaner_id, f.company_id from facilities f
--       join public.cleaner_facility_hours h on h.facility_id = f.facility_id
--     union
--     select a.cleaner_id, f.company_id from facilities f
--       join public.recurring_schedules s on s.facility_id = f.facility_id and s.company_id = f.company_id and s.active
--       join public.recurring_schedule_assignments a on a.schedule_id = s.id
--       where (a.start_date is null or a.start_date <= f.today + 14)
--         and (a.end_date is null or a.end_date >= f.today)
--     union
--     select z.cleaner_id, f.company_id from facilities f
--       join public.jobs j on j.facility_id = f.facility_id and j.company_id = f.company_id
--       join public.job_zones z on z.job_id = j.id
--       where j.status <> 'cancelled' and z.status <> 'deleted'
--         and j.scheduled_date between f.today - 7 and f.today + 14
--   )
--   select p.id, coalesce(p.full_name, p.display_id), p.phone, p.contact_email, wd.photo_path is not null,
--     coalesce(p.phone ~ '^[+]44[1-9][0-9]{9}$', false) and p.contact_email is not null,
--     exists (select 1 from public.push_subscriptions ps where ps.profile_id = p.id
--       and ps.disabled_at is null and ps.last_success_at is not null)
--   from connected c
--   join public.profiles p on p.id = c.cleaner_id and p.company_id = c.company_id and p.role = 'cleaner' and p.is_active
--   left join public.worker_details wd on wd.profile_id = p.id and wd.company_id = p.company_id
--   order by p.full_name, p.id;
-- $$;
--
-- create or replace function public.prepare_notification(p_id uuid, p_claim uuid)
-- returns jsonb language plpgsql security definer set search_path = ''
-- as $$
-- declare
--   item public.notification_queue%rowtype;
--   recipient public.profiles%rowtype;
--   settings public.notification_settings%rowtype;
--   reason text;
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
--     'email', case when item.kind = 'complaint' then recipient.contact_email end,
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
--     channel = p_channel, last_error = p_error, claim_token = null,
--     send_after = case when p_outcome = 'retry' and q.attempts < 3 then statement_timestamp()
--       + case q.attempts when 1 then interval '1 minute' else interval '5 minutes' end else q.send_after end,
--     sent_at = case when p_outcome = 'sent' then statement_timestamp() end,
--     finished_at = case when p_outcome <> 'retry' or q.attempts = 3 then statement_timestamp() end
--   where q.id = p_id and q.claim_token = p_claim and q.status = 'sending';
-- end;
-- $$;
--
-- create or replace function public.enqueue_timed_notifications(p_when timestamptz) returns void
-- language plpgsql security definer set search_path = ''
-- as $$
-- declare
--   london_now timestamp := p_when at time zone 'Europe/London';
--   tomorrow date := london_now::date + 1;
--   month_start date := date_trunc('month', london_now)::date;
--   payroll_monday date := date_trunc('week', month_start + interval '1 month' - interval '1 day')::date;
-- begin
--   if london_now::time >= time '18:00' and london_now::time < time '19:00' then
--     perform public.enqueue_notification('evening', shifts.id,
--       jsonb_build_object('shift_date', tomorrow, 'facility', shifts.facilities),
--       'evening:' || shifts.id || ':' || to_char(tomorrow, 'YYYY-MM-DD'), '/cleaner/home', p_when)
--     from (
--       select p.id, public.notification_evening_facilities(p.id, tomorrow) as facilities
--       from public.profiles p where p.role = 'cleaner' and p.is_active
--     ) shifts where shifts.facilities is not null;
--   end if;
--   if london_now::date = payroll_monday and london_now::time >= time '09:00' and london_now::time < time '12:00' then
--     perform public.enqueue_notification('payroll', payroll.id,
--       jsonb_build_object('month', to_char(month_start, 'YYYY-MM'), 'count', payroll.drafts),
--       'payroll:' || to_char(month_start, 'YYYY-MM') || ':' || payroll.id, '/supervisor/pay-records', p_when)
--     from (
--       select p.id, public.notification_payroll_drafts(p.id, month_start) as drafts
--       from public.profiles p where p.role = 'supervisor' and p.is_active
--     ) payroll where payroll.drafts > 0;
--   end if;
-- end;
-- $$;
--
-- drop trigger notify_cleaner_email_copy on public.notification_queue;
--
-- delete from public.notification_queue where channel = 'email' and public.cleaner_email_kind(kind);
--
-- drop function public.enqueue_cleaner_email_copy(), public.cleaner_email_kind(text);
--
-- alter table public.notification_settings drop column cleaner_email_mode;
-- alter table public.notification_settings drop column evening_reminders_enabled;
--
-- commit;
