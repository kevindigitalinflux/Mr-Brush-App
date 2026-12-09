-- Managers (Kevin's S0003 now, a second account later) are the people the weekly report notification goes to.
-- Single source of truth: notification_settings.extra_recipient_ids (the same people who also receive supervisor-level alerts).
-- Read-only view for the n8n weekly report. Nothing readable by app users.
begin;

create view public.report_managers as
select p.id, p.company_id, p.display_id
from public.notification_settings s
join public.profiles p on p.id = any(s.extra_recipient_ids)
where p.is_active;

revoke all on public.report_managers from public, anon, authenticated;
grant select on public.report_managers to service_role;

do $check$
declare n int; who text;
begin
  select count(*), string_agg(display_id, ',') into n, who from public.report_managers;
  if n <> 1 or who <> 'S0003' then raise exception 'Expected exactly S0003, got % (%)', n, who; end if;
  if has_table_privilege('anon', 'public.report_managers', 'select')
    or has_table_privilege('authenticated', 'public.report_managers', 'select')
    or not has_table_privilege('service_role', 'public.report_managers', 'select')
  then raise exception 'Unexpected privileges on report_managers'; end if;
end
$check$;

commit;

-- Rollback: drop view public.report_managers;
-- Later, to add the second manager: update public.notification_settings set extra_recipient_ids =
--   extra_recipient_ids || (select id from public.profiles where display_id = '<her display id>');
