begin;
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
    'first_name', case when item.channel = 'email' and item.kind = 'reclean' then substring(ltrim(recipient.full_name, E' \t\r\n') from '^[^[:space:]]+') end,
    'url', item.url, 'params', updated_params);
end;
$$;

create table public.test_email_limits (
  profile_id uuid primary key references public.profiles(id) on delete cascade,
  london_day date not null,
  attempts int not null check (attempts between 1 and 3)
);
alter table public.test_email_limits enable row level security;
revoke all on public.test_email_limits from public, anon, authenticated, service_role;

create function public.claim_test_email(p_profile_id uuid) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  recipient public.profiles%rowtype;
  today date := (statement_timestamp() at time zone 'Europe/London')::date;
begin
  select * into recipient from public.profiles p where p.id = p_profile_id
    and p.is_active and p.role in ('cleaner', 'supervisor');
  if not found then return jsonb_build_object('code', 'staff_only'); end if;
  if nullif(btrim(recipient.contact_email), '') is null then
    return jsonb_build_object('code', 'no_contact_email');
  end if;

  insert into public.test_email_limits as limits(profile_id, london_day, attempts)
  values (recipient.id, today, 1)
  on conflict (profile_id) do update set london_day = excluded.london_day,
    attempts = case when limits.london_day < excluded.london_day then 1 else limits.attempts + 1 end
  where limits.london_day < excluded.london_day or (limits.london_day = excluded.london_day and limits.attempts < 3);
  if not found then return jsonb_build_object('code', 'please_wait'); end if;
  return jsonb_build_object('code', 'claimed', 'email', recipient.contact_email,
    'language', recipient.language_preference, 'first_name', substring(ltrim(recipient.full_name, E' \t\r\n') from '^[^[:space:]]+'));
end;
$$;
revoke all on function public.claim_test_email(uuid) from public, anon, authenticated, service_role;
grant execute on function public.claim_test_email(uuid) to service_role;
commit;

-- Rollback.
-- begin;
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
--     'url', item.url, 'params', updated_params);
-- end;
-- $$;
-- drop function public.claim_test_email(uuid);
-- drop table public.test_email_limits;
-- commit;
