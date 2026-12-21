# Build brief: SMS fallback for missed supervisor alerts (SMS stage 2)

Project: Mr Brush app, repository `kevindigitalinflux/Mr-Brush-App`. Worktree: create your own from `origin/main` (never the main folder). Suggested branch `feature/sms-stage2-fallback`. Base: `origin/main` at or after `2a86e5f`.

Role and limits: you may edit code, SQL files, tests and docs on your branch and commit. You may NOT push, merge, tag, deploy the edge function, run any SQL against the live database, send any real text, or spend money. Claude builds and runs the rolled-back SQL trial against the real schema, Kevin applies SQL and approves every release. Never put keys, tokens, phone numbers or emails in code, tests, docs or chat.

## Purpose

Supervisors and managers get shift alerts and complaint alerts as phone notifications. If one never reaches them, or sits unseen, a missed alert can mean an unfinished shift or an unanswered client complaint. This stage adds a safety net: one short text message to that person when their phone notification was missed. Cleaners are not texted by this stage; they keep receiving their alerts only through the app and phone notifications.

## The point

Done correctly, a supervisor who sees and opens an alert never gets a text about it, and a supervisor who truly missed it gets exactly one. It would be technically correct and still wrong if it texted people who had already opened the alert (annoying, costs money), texted twice for one alert, texted about something that stopped being true (the cleaner has since started, the complaint was answered), or failed silently because a name with an accent made the text invalid.

## Result and acceptance

Each item must be shown by a test or a documented check you ran.

1. New master switch `notification_settings.sms_fallback_enabled boolean not null default false`. With it false (or `sms_enabled` false) no fallback text is ever queued or sent, and every existing behaviour is unchanged. Check: SQL test with both settings off and a missed alert present queues nothing.
2. Which alerts: `shift_not_started`, `shift_finished`, `shift_unfinished` (recipients: assigned supervisors plus `extra_recipient_ids`) and `complaint`. NOT `shift_summary`, NOT `shift_nudge` (that one goes to a cleaner), NOT `evening`, `payroll`, `reclean`, `install_link`. Check: test per kind.
3. "Missed" means exactly one of: (a) the push finished as `dropped` with `last_error = 'no_push_subscription'`, or `failed` with `push_refused`: text is due at once; (b) the push finished `sent` and the alert has still not been opened 15 minutes after `sent_at`: text is due then. Deliberate drops (`test_mode`, `shift_alerts_off`, `sms_disabled`, quiet hours handling, anything not listed) never create a text. Check: test for each outcome value.
4. "Opened" is recorded in a new column `notification_queue.opened_at`, set the first time either happens: the recipient marks the matching bell row read (database trigger on `notifications` when `is_read` goes false to true, matched by `metadata->>'queue_id'`, so the bell row must carry `queue_id` for complaint and shift alerts), or the recipient taps the phone notification and the app opens (the service worker click handler adds the queue id to the opened URL as a query parameter `n`; the app, once signed in, calls a recipient-only RPC `mark_notification_opened(p_id uuid)` and removes the parameter from the address). The RPC must only set `opened_at` where `recipient_id = auth.uid()` and be idempotent. The `url` check constraint on the queue stays as it is: the parameter is added by the service worker, not stored.
5. One text per source alert: dedupe key `smsfb:<source queue id>`. Per recipient, at most 5 fallback texts per London day (further ones are dropped with `fallback_recipient_cap`). They also count towards the existing `sms_daily_cap`.
6. Freshness: just before sending, the text is dropped (not sent) if the source alert was opened, or no longer true: `shift_not_started` if the cleaner has since started the shift or the shift was cancelled or the cleaner absent; `shift_unfinished` or `shift_finished` if the shift's zones state no longer matches (reuse the checks `prepare_notification` already makes for the source kind); `complaint` if its status is no longer `received`. Check: test per kind.
7. Existing guards apply unchanged: `sms_enabled`, test mode and allow-list, valid phone (`+44` format), quiet hours (`notification_send_after`), daily cap. A recipient without a valid phone gets no text and the source row gets a recorded reason, never a crash.
8. Text wording is fixed in `src/`/`_shared` copy in en, es and pt (language of the recipient), each at most 160 characters and made only of characters in the basic GSM 03.38 set (see `smsText` in `supabase/functions/_shared/smsCopy.ts`; no accented letters outside that set, so write Spanish and Portuguese without accents, as the install text does). If a cleaner first name or site name contains a character outside the set, replace that character with its plain letter where an obvious one exists, otherwise use the generic text with no names. A test must prove a name with an accent still produces a valid, sendable text. Wording to implement exactly (placeholders `{name}`, `{site}`, `{time}`):
   - not started, en: `Mr Brush: {name} has not started the {time} shift at {site}. Open the app.`
   - not started, es: `Mr Brush: {name} no ha empezado el turno de las {time} en {site}. Abre la app.`
   - not started, pt: `Mr Brush: {name} ainda nao iniciou o turno das {time} em {site}. Abra a app.`
   - finished, en: `Mr Brush: {name} finished all zones at {site}. Open the app to review.`
   - finished, es: `Mr Brush: {name} termino todas las zonas en {site}. Abre la app para revisar.`
   - finished, pt: `Mr Brush: {name} terminou todas as zonas em {site}. Abra a app para rever.`
   - unfinished, en: `Mr Brush: {name} still has zones open at {site}. Open the app.`
   - unfinished, es: `Mr Brush: {name} aun tiene zonas pendientes en {site}. Abre la app.`
   - unfinished, pt: `Mr Brush: {name} ainda tem zonas por concluir em {site}. Abra a app.`
   - complaint, en: `Mr Brush: new client complaint at {site}. Open the app.`
   - complaint, es: `Mr Brush: nueva queja de un cliente en {site}. Abre la app.`
   - complaint, pt: `Mr Brush: nova reclamacao de um cliente em {site}. Abra a app.`
   Truncate `{site}` and `{name}` so the whole text stays within 160 characters. Claude and Kevin will review the final wording before any release; do not change it without saying so in your report.
9. The sender delivers the new text kind through the existing SMS path (The SMS Works, `sendSmsWorks`), records the submit and delivery report in `sms_log` the same way, and records failures with the existing status-and-error-code scheme. The existing `install_link` flow keeps working byte for byte in behaviour. Check: the existing Deno tests still pass plus new ones for the new kind (accepted, refused, retry, unknown).
10. Nothing changes for cleaners, the install-link press, evening reminders (stays off), complaint email backup, shift-alert logic, WF-16 or any n8n workflow.

## Current state (read, not assumed)

Each item was read in this repository on 2026-12-21 by Claude; mark anything you cannot confirm.

- Queue table, constraints and settings: `docs/sql/2026-12-09-notifications-stage2.sql:5-48`, extended for SMS in `docs/sql/2026-12-16-sms-install-link.sql:1-28` (`sms_enabled`, `sms_daily_cap` default 20, kind check includes `install_link`, channel check includes `sms`) and for shifts in `docs/sql/2026-12-18-notifications-stage3.sql` (kind and url checks include the five shift kinds).
- Newest live definitions you must start from, never from older copies: `prepare_notification` = `docs/sql/2026-12-18-notifications-stage3.sql:428`; `record_notification_reminder` = same file `:576`; `finish_notification` and `enqueue_notification` = `docs/sql/2026-12-16-sms-install-link.sql:279` and `:120`; `enqueue_timed_notifications` = stage 3 file `:389`; `enqueue_filed_complaint` = stage 2 file `:85`. Lesson from stage 3: an old copy of a live function once nearly switched evening reminders back on and removed `install_link`. Compare the live definitions' fingerprints (Claude supplies them at trial time) and keep every unrelated line.
- The sender: `supabase/functions/send-notifications/{index.ts,sender.ts,copy.ts,shiftCopy.ts,smsworks.ts}` and `supabase/functions/_shared/smsCopy.ts`. `deliverSms` currently accepts only `kind === 'install_link'` and needs `display_id`; `renderSms` renders only the install text. These need generalising without changing install behaviour.
- A push that cannot be sent finishes as `dropped` with `no_push_subscription` or `failed` with `push_refused` (`sender.ts` `deliverPush`). A push the provider accepted finishes `sent` with `sent_at` set (`finish_notification`).
- Bell rows: `notifications(user_id, title, message, is_read, metadata)`. Written for shift kinds, evening and payroll by `record_notification_reminder`, and for complaints by `enqueue_filed_complaint` (which sets only `type`, `url`, `complaint_id`). Neither writes the queue id yet. Bell rows are marked read in `src/pages/cleaner/Notifications.tsx`, `NotificationDetail.tsx` and the supervisor equivalents (search `is_read`).
- Push payload already carries `eventId` (the queue id) for shift kinds; the service worker `scripts/offline-worker.js` builds the tag from it (`:170-172`) and handles `notificationclick` (`:200`). Complaints do not carry `eventId` yet: add it for the fallback kinds.
- Live today (read-only check 21 Dec): S0003 has a valid phone, 5 push devices, is on the test allow-list and in `extra_recipient_ids`. S0001 has a phone and no device; S0002 has no valid phone. `sms_enabled` false, `test_mode` true, `shift_alerts_enabled` false.
- Unverified: whether the notification tap on an iPhone home-screen app reaches the page with the query parameter intact; whether the SMS Works balance covers the tests (Kevin checks).

## Surface

- Database (new file `docs/sql/2026-12-21-sms-fallback.sql`, one transaction, commented rollback, saved copies of every replaced function as in `notification_stage3_rollback`): new setting column, `notification_queue.opened_at`, new queue kind for the text (suggest `alert_text`) with its dedupe prefix, constraint changes (kind, channel unchanged), trigger on `notifications` for read, `mark_notification_opened` RPC, sweeper `enqueue_sms_fallbacks(p_when)` called from the existing every-minute tick, changes to `prepare_notification` for the new kind (phone, language, rendered inputs, freshness), `enqueue_filed_complaint` and `record_notification_reminder` (add `queue_id` to bell metadata only), plus grants (new functions revoked from public/anon/authenticated/service_role, then granted only as needed).
- Edge function: `sender.ts`, `index.ts`, `copy.ts`/`_shared/smsCopy.ts` (new SMS copy and renderer), tests under `supabase/functions/**/*.deno.ts` or the existing test folder.
- App: `scripts/offline-worker.js` (add `?n=<id>` on click for these kinds), the place that handles signed-in app start (call `mark_notification_opened`, strip the parameter, never block loading on failure, log errors, no bare catch), unit and browser tests.
- Docs: `docs/AUTOMATIONS.md` (one section), a HANDOFF entry. Do not edit `CLAUDE.md`.

## Do not change

Stage 3 shift logic and its switch, the install-link press and its daily rule, evening reminders (off), cleaner contact rules, complaint email backup, WF-5/6/8/10/11/12/15/16, RLS policies on other tables, test mode and the allow-list, any brand colour. Do not add n8n.

## Steps

0. Gate (Claude and Kevin, before you start): wording in item 8 approved; Kevin confirms SMS credit. You start only after Claude says so.
1. SQL file and a PostgreSQL fixture test (same disposable in-memory approach as stage 3) covering items 1 to 7 and the unchanged behaviours in item 10. Stop and report if any live-function change needs more than the lines described here.
2. Sender and copy changes with Deno tests (item 8 and 9).
3. App changes: service worker parameter, the opened call, tests in WebKit and Chromium (iPhone 13 and Pixel 7 profiles) including: tap opens, parameter is removed, signed-out user is not blocked, repeated open is harmless.
4. Run the full existing suites: Node tests, Deno tests, `tsc`, build, scoped ESLint on changed files, the notification browser suites from stages 2 and 3, `installButtons.browser.mjs`. Repo-wide lint has 45 existing errors; do not add any.
5. Docs, then one small commit series. Do not push.

## Stop and ask if

A fix would require changing a live function beyond adding the described lines; the live `prepare_notification` appears to differ from the file named above; the `opened` signal cannot be made to work on iPhone in WebKit tests; any text could exceed 160 characters or leave the GSM set; you want to message anyone other than supervisors and managers; anything needs a new secret, a paid service or a new external domain.

## Report back

Use the brief-execution report format: Done, Tested, Reviewed (pending), Deployed (no); an acceptance table with evidence per item numbered 1 to 10; what was not verified (real iPhone and Pixel behaviour, real SMS delivery, live database); deviations and open questions.
