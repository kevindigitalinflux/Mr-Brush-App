# Build brief: notifications stage 3 rework (shift times and shift-day alerts, rebased onto today's main, safe to ship dark)

Written 2026-12-17 by Claude (architect) for Codex (builder). Kevin directs and carries this brief. Read first: `docs/briefs/2026-12-10-notifications-stage3.md` (the original brief, still the product spec), `docs/superpowers/specs/2026-12-08-notifications-design.md`, and the newest entries of `docs/HANDOFF.md`.

## Why this is a rework and not a re-run

You built stage 3 on 9 December on branch `feature/notifications-stage3` (commits `fc2de05`, `2c70ea0`, based on `3c0afba`). Claude reviewed it on 17 December. The design and the screens are right, but `main` has moved by 43 commits and the branch's SQL would, if applied today, break live behaviour. Do not merge that branch and do not apply its SQL file. Start a fresh branch from current `origin/main` in your own new worktree, and port the stage 3 work onto it, taking the code you need from the old branch with `git show` or cherry-picks you then adapt.

What Claude found when it compared the branch with the live database on 17 December (read-only):

1. **Evening reminders would switch back on.** Live `enqueue_timed_notifications` (from `docs/sql/2026-12-15-cleaner-optional-email.sql`) reads `notification_settings.evening_reminders_enabled`, which Kevin set to false on 15 December. The branch's version of the function is the 9 December one and ignores that setting.
2. **The SMS install link would stop working.** Live `notification_queue_kind_check` allows `complaint, reclean, evening, payroll, install_link`, and `notification_queue_url_check` allows `/supervisor/issues, /supervisor/pay-records, /cleaner/notifications, /cleaner/home, /install`. The branch drops both constraints and recreates them without `install_link` and `/install`.
3. **Cleaner email copy and email tests would be lost.** Live `prepare_notification` is the version from `docs/sql/2026-12-16-sms-install-link.sql`, which includes the 15 and 16 December changes (optional cleaner email, test emails, the `install_link` branch). The branch replaces it with the 9 December function.
4. **The sender code predates SMS.** `supabase/functions/send-notifications/` on main now has the SMS sender (`smsworks.ts`, `sender.ts` channel logic, `smsCopy`, delivery reports). The branch's versions of `index.ts`, `sender.ts` and `copy.ts` were written before that.
5. **Offline files moved.** `scripts/offline-worker.js`, `src/lib/offlineQueue.ts` and `src/lib/cleanerCache.ts` changed on main (hybrid offline guide, guardrails). The branch edits the same files.

Live fingerprints Claude recorded on 17 December, so you and Claude can prove later that nothing unrelated changed: `prepare_notification` md5 `26fcd597559671273d4f202fe7e7d24e` (length 7706, contains `install_link`); `enqueue_timed_notifications` md5 `401403b4760f627d753e3a81a1354cb4` (length 1812, contains `evening_reminders_enabled`); `record_notification_reminder` md5 `6eea6a7241d1c1a6c9696d5e0bff2951` (length 842); `notification_evening_facilities` md5 `7935170d7a9dee47689ae0e012006a56`. Settings today: test mode on, `sms_enabled` false, `evening_reminders_enabled` false, one extra recipient, two on the allow-list. `recurring_schedules` columns today: `id, company_id, facility_id, name, active, sort_order, created_by, created_at` (no time columns yet).

## Result Kevin must see when this works

1. Kevin or a supervisor can type a start time and an end time on every recurring schedule, including a schedule with a date range like Roberto's "Full time cover", and can clear them again. No times are filled in by the migration; Claude enters Cristina's (06:30 to 10:30) and Roberto's (06:30 to 14:30) at release.
2. On a shift day, for a schedule with times, the supervisors of that facility plus the managers in `notification_settings.extra_recipient_ids` get: a 06:00 London summary of who works where and when; a not-started alert 30 minutes after the start if the cleaner has neither tapped Start nor submitted a zone; a "review and mark the shift complete" alert when the cleaner's last zone is done; and an "unfinished" alert 30 minutes after the end time if zones are still open. The cleaner gets a nudge on their own phone at the start time and a **Start my shift** button on Home. The supervisor's cleaner block shows "Started 06:34" or "Not started yet".
3. Kevin said on 17 December: the alerts go to the supervisors assigned to that facility plus the managers list today, and once the company scales only to assigned supervisors. That is already how `shift_alert_supervisors` works (it unions `supervisor_facilities` with `extra_recipient_ids`); keep it that way, and keep it driven by that list, not by hard-coded IDs.
4. Nothing reaches a real supervisor or cleaner until Kevin lifts test mode (it stays on; only the allow-list receives anything).
5. With the new switch off (see "Ship dark"), the live system behaves exactly as it does today: same queue, same alerts, same screens, no new bell rows.

## The point

Kevin's words, 17 December: be mindful that it doesn't break or affect anything. A correct feature that quietly re-enables evening reminders, breaks the install-link text, or rings a supervisor for a shift that was cancelled is a failure even if every stage 3 test passes. Shift times are London wall-clock time. A false "not started" alert teaches supervisors to ignore the real one.

## Ship dark: one master switch

Add `notification_settings.shift_alerts_enabled boolean not null default false` (with the column-level grants the table needs; check how the other settings columns are exposed). When it is false:
- `enqueue_shift_day_notifications` and the zone-finished trigger enqueue nothing;
- the `prepare_notification` shift branches are never reached because nothing is queued, but a queued shift item that is already pending must be dropped with reason `shift_alerts_off` if the switch is turned off later;
- the Start my shift card and the "Started 06:34" line do not render (the screen reads the setting through an existing readable path or an RPC; no new broad grant);
- schedule times can still be edited and saved, with a note on the form that alerts are not switched on yet.
Claude turns it on for the controlled live test. Test mode stays on regardless.

## Rules for the database work

- Write the new SQL as `docs/sql/2026-12-18-notifications-stage3.sql`, begin/commit, structure only, with a commented rollback at the end. You do not run it against the live project. Claude builds the rolled-back trial (ending "TRIAL FINISHED, NOTHING SAVED") and Kevin runs trial then apply.
- **Never replace a live function from an old copy.** For every function you must change (`prepare_notification`, `enqueue_timed_notifications`, `record_notification_reminder`, `notification_evening_facilities`), start from the newest definition in `docs/sql/` on `origin/main` (`2026-12-16-sms-install-link.sql` for `prepare_notification`, `2026-12-15-cleaner-optional-email.sql` for `enqueue_timed_notifications`, `2026-12-09-notifications-stage2.sql` for `record_notification_reminder` unless a newer file changes it; search `docs/sql/` to confirm), and make the smallest edit that adds the shift branches. Keep every existing branch, flag and ordering. Say in the SQL header which file each function started from. Claude will diff your function against the live definition by md5 and by reading, so unexplained differences will be sent back.
- Constraints: drop and recreate `notification_queue_kind_check` and `notification_queue_url_check` with the LIVE values plus the new ones. Live kind list: `complaint, reclean, evening, payroll, install_link`; add `shift_summary, shift_nudge, shift_not_started, shift_finished, shift_unfinished`. Live url list: `/supervisor/issues, /supervisor/pay-records, /cleaner/notifications, /cleaner/home, /install`; add `/supervisor/jobs`. Better: build the new lists with an `array_cat` style check or write them out in full and add a test that fails if `install_link` or `/install` is missing. Do the whole constraint swap in one transaction.
- Evening reminders: the branch's `notification_evening_sites` change (include schedule-only shifts and the start time in the evening message) is optional and must stay behind `evening_reminders_enabled`. If it adds risk, drop it and say so in your report; it is not required for Kevin's request.
- `recurring_schedules` uses column-level grants. The branch granted `select, update (start_time, end_time)` to `authenticated`; keep the grant narrow and confirm a cleaner or client cannot read or write schedule rows (RLS on the table stays as is).
- The time columns: both null or both set, end after start, end before 24:00. Decide and document what happens if a shift would cross midnight (not supported; the form must refuse it).
- `scheduled_shifts` must use `recurring_zones_due` as the only authority for who works when; it must not create or change jobs or zones. Confirm WF-16 and the recurring screens are untouched.
- Keep SECURITY DEFINER functions with `set search_path = ''`, revoke execute from public/anon/authenticated by default and grant narrowly, as the branch did.

## Rules for the app and sender work

- Edit schedule times: reuse the branch's `ScheduleTimeForm.tsx` idea, but it must work for every schedule on the supervisor schedule screen, including ones with an end date, and show the saved times on the card. Supervisors and Kevin (S0003) can edit; nobody else. Tests for en, es and pt strings.
- Start my shift and offline: keep the branch's offline queue idea (a tap is saved on the phone and sent when the signal returns, bound to its date) but re-do the edits on top of today's `offlineQueue.ts`, `cleanerCache.ts` and `scripts/offline-worker.js`. The hybrid offline guide, the offline Jobs screens and the existing queue must behave exactly as before. Anything holding unsent work calls `holdAppUpdate()`. Test on Playwright WebKit as well as Chromium (Roberto's iPhone).
- Sender: add the shift kinds on top of today's `send-notifications` code. The SMS paths, delivery reports and `install_link` handling must be unchanged. Copy for the new kinds in en, es and pt (cleaner nudge and the cleaner-facing text in the cleaner's language; supervisor alerts in the supervisor's language). Shift alerts are push plus the in-app bell only: no email and no SMS in this stage.
- Do not change pay. Pay hours still come from `cleaner_facility_hours`.
- No new dependencies. No change to n8n.

## Regression checks (all required, report each)

1. `npm test`, `npx tsc -b`, `npm run build`, and `npx eslint` on every changed file. The repo-wide `npm run lint` has 45 errors on main that are not yours; confirm the count is unchanged.
2. Deno tests for the sender (`tests/*.deno.ts`), including the existing SMS tests, still pass untouched.
3. The existing browser suites still pass untouched: `tests/notificationsStage2.browser.mjs`, `tests/installButtons.browser.mjs`, and the offline and guide suites that exist on main (find them with `ls tests`).
4. New tests: `scheduled_shifts` across the October and March clock changes (a 06:30 shift on a change day); a shift for a cancelled job, a deleted zone and an absent cleaner produces no alert; each alert kind sends at most once per recipient per shift (dedupe keys); a queued shift item is dropped when the switch is turned off, when the shift is cancelled, when the cleaner has started, and when all zones are done; recipients are exactly assigned supervisors plus the managers list; a cleaner and a client cannot read `shift_starts` rows of others.
5. A static check that the final SQL file still contains `install_link`, `/install`, `evening_reminders_enabled`, and the cleaner-email logic from the live `prepare_notification`.
6. A short written diff summary of each replaced function versus its newest repo definition, so Claude can review only the intended change.

## Out of scope

No email or SMS for shift alerts. No change to cover, absence, SMS install link, evening reminder behaviour, payroll reminder, recurring schedule creation, or WF-16. No live release, no push to `main`, no running SQL on the live project. Report done, tested, reviewed and deployed as four separate states. List anything you could not verify, in particular: a real iPhone, push on a real phone, and daylight-saving behaviour on the live database.

## Gates (Claude and Kevin)

Claude reviews the diff and SQL, builds the rolled-back trial, Kevin runs trial then apply in the Supabase SQL Editor, Claude verifies the live fingerprints above are unchanged except for the intended edits, Kevin approves the release with a pushed rollback tag `pre-notifications-stage3-<date>`, then Claude switches `shift_alerts_enabled` on with test mode still on and runs one controlled test with Cristina's Wed/Thu schedule or a temporary test schedule, with only the allow-list receiving anything.
