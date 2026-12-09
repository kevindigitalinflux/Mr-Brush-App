# Build brief: Notifications stage 2 (message queue and sender, complaint, reclean, evening reminder, payroll reminder, email backup)

Written 2026-12-09 by Claude for Codex. Kevin approved the design (`docs/superpowers/specs/2026-12-08-notifications-design.md`, read it; this brief is stage 2 of 5 only). Stage 1 (setup, installable app, push permission, test notification) is live: `docs/briefs/2026-12-08-notifications-stage1.md` and `docs/sql/2026-12-08-notifications-stage1.sql`. Codex builds, Claude reviews. Do not merge, tag, run SQL, deploy functions, create secrets, touch n8n or touch live data: report back and wait.

## Result (what Kevin must see when this works)
1. A client files a complaint and Kevin's Pixel buzzes within a minute: "New complaint: <title>", with the app closed. Tapping it opens the supervisor Issues screen. The same alert appears once, and only once, in the bell list.
2. A supervisor requests a reclean and the cleaner's phone buzzes ("Reclean requested at <zone>"); no second bell entry (n8n already writes it).
3. At 18:00 London the evening before a shift, each cleaner with a shift tomorrow gets one reminder. On the last-week Monday at 09:00, supervisors with unconfirmed pay records, and Kevin, get one payroll reminder.
4. If a supervisor or Kevin has not enabled push, an urgent alert (complaint) reaches them by email from mrbrushandco@gmail.com instead.
5. Nothing reaches a real cleaner or supervisor until Kevin lifts a test mode that starts with only Kevin's account allowed.

## The point (what would make this correct and still wrong)
It can pass every test and still be wrong if: a cleaner at 06:30 gets three copies of one alert; a complaint buzzes at 03:00; the evening reminder goes to a cleaner whose shift was cancelled; a real person is messaged during testing; the log says "sent" when the push service refused it; one person's alerts go to another person's phone; or the queue silently stops and nobody notices. Quiet and correct beats loud.

## Facts to read first (verified 2026-12-09)
- `public.notifications`: `id, user_id, title, message, is_read, cleaning_log_id, created_at, metadata jsonb`. RLS: owner select and update only. ~10,000 rows, mostly stale SLA alerts (WF-14 is off); do not touch them.
- Existing complaint path: the CLIENT app inserts into `complaints` (`src/pages/client/Complaints.tsx:399`), then makes a second, fire-and-forget call `supabase.rpc('notify_complaint_event', ...)` (`:411`, also `:236` for withdrawal). The function inserts a bell row for the supervisor of the MOST RECENT JOB at that facility only. Triggers on `complaints` today: `Complaint resolved webhook` (n8n), `trg_complaint_notify_client` (UPDATE only). There is no INSERT trigger. A failed second call loses the alert silently, and a facility with two supervisors only tells one.
- Reclean: the supervisor screen (`src/pages/supervisor/Evidence.tsx`, around line 193) inserts a `feedback_comments` row (`not_accepted`) and sets `cleaning_logs.status = 'reclean_requested'`. The `Feedback notify webhook` trigger calls n8n WF-11, which writes the cleaner's bell row (`n8n/WF-11-evidence-feedback-notification.json`, node "Insert Cleaner Notification"). Do not change WF-11 or n8n.
- Push plumbing from stage 1: `push_subscriptions` (per device; `last_success_at`, `last_error_at`, `disabled_at`), edge function `supabase/functions/send-test-notification` (library `npm:web-push@3.6.7`, secrets `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, subject `mailto:mrbrushandco@gmail.com`, `policy.ts` endpoint allow-list), worker `scripts/offline-worker.js` push and notificationclick handlers (the push handler currently shows the test message with `pushTag = 'mr-brush-test'`; read it and generalise it, same-origin click targets only).
- Existing scheduled call pattern to copy: `docs/sql/2026-12-02-storage-purge.sql` and `supabase/functions/purge-storage` (`pg_cron` plus `pg_net`, secret header, secret read from Vault by a helper function, `timingSafeEqual`). Extensions `pg_cron`, `pg_net`, `supabase_vault` are installed. One cron job exists today (`storage-purge-weekly`).
- Facility supervisors are `supervisor_facilities (profile_id, facility_id)`. Kevin is supervisor `S0003` (profile id in the database; do not hardcode it in code). Supervisors: S0001, S0002, S0003, all `en`.
- Profile language: `profiles.language_preference` (en, es, pt). Contact email: `profiles.contact_email` (readable only through RPCs and service role; never log it).
- Shift tomorrow: a cleaner has a `job_zones` row (status not `deleted`) on a `jobs` row with `scheduled_date` = tomorrow (London) and `jobs.status <> 'cancelled'`. WF-16 creates these at 04:00 UTC from recurring schedules, so by 18:00 the day before they exist. Facility name: `facilities.name`.
- Unconfirmed pay: `pay_records.status = 'draft'` (values: draft, confirmed, paid; scoped by `facility_id` through `supervisor_facilities`).
- London time: all "when" logic uses `Europe/London`; `pg_cron` runs in UTC, so never schedule a London time with a fixed UTC cron expression.
- CLAUDE.md gotchas apply: `profiles` has column-level grants; `cleaning_logs` has no `company_id`; no `.toISOString().slice` for dates.

## What to build

### SQL (structure only: `docs/sql/2026-12-09-notifications-stage2.sql`, begin/commit, commented rollback; you do not run it)
- `public.notification_settings` (single row): `test_mode boolean default true`, `test_allow_list uuid[]` (starts empty; Claude fills it with Kevin's id at apply time), `quiet_start time default '22:00'`, `quiet_end time default '06:00'`, `extra_recipient_ids uuid[]` (people who also receive supervisor alerts: Kevin). RLS on; no client access.
- `public.notification_queue`: `id, kind text, recipient_id uuid references profiles on delete cascade, channel text check in (push, email), params jsonb` (data only, never rendered text), `send_after timestamptz, dedupe_key text unique, status text (pending, sending, sent, failed, dropped), attempts int, last_error text, created_at, sent_at, url text`. A claim function (`for update skip locked`) so two overlapping runs can never send one row twice. RLS on, no client access. Service role only.
- Enqueue functions and triggers (`security definer`, empty `search_path`):
  - `complaints` AFTER INSERT: one push row per recipient, where recipients are ALL supervisors of that facility (`supervisor_facilities`) plus `extra_recipient_ids`, each de-duplicated by `dedupe_key = 'complaint:<id>:<recipient>'`. Also one bell row per recipient, in the recipient's language, with `metadata` holding the deep link. This trigger becomes the single source of the "filed" alert.
  - `cleaning_logs` AFTER UPDATE when status changes to `reclean_requested`: one push row to the cleaner, key `reclean:<log id>:<updated_at epoch>`. NO bell row (WF-11 writes it).
  - Evening reminder and payroll reminder enqueue function(s) called by cron (below).
- Cron: ONE job every minute that (a) runs the timed enqueues, (b) calls the `send-notifications` edge function with `net.http_post` ONLY if at least one row is due (`status = 'pending' and send_after <= now()`), header secret from Vault via a helper like `purge_secret()`. The timed enqueues decide "is it 18:00 London now" from `now() at time zone 'Europe/London'` so winter and summer both work, and rely on `dedupe_key` so running every minute is safe.
- Evening reminder: at 18:00 London, for each cleaner with a shift tomorrow (definition above), one push row, key `evening:<cleaner>:<tomorrow date>`. Do not send if the cleaner has no zones tomorrow after cancellations.
- Payroll reminder (Claude's reading of "Monday of the last week of the month", please confirm in the report): at 09:00 London on the Monday of the ISO week that contains the last day of the month, for each supervisor who has at least one `draft` pay record dated in that month at their facilities, plus `extra_recipient_ids`, one push row, key `payroll:<yyyy-mm>:<recipient>`, with the count of drafts. Nobody with zero drafts is messaged (my call: no noise).
- Quiet hours (default 22:00 to 06:00 London): rows created in the quiet window get `send_after` = next 06:00 London. Complaint is held too (the design only exempts absence and cover, which come in later stages). Make the quiet window data, not code.
- Drop rule at send time: a held complaint is dropped if the complaint no longer exists; a reclean row is dropped if the log is no longer `reclean_requested`; an evening row is dropped if the cleaner no longer has a shift tomorrow; a payroll row is dropped if the recipient has no drafts left. Dropped rows record `status = 'dropped'` and a reason.
- Test mode: when `test_mode` is true, the sender (and enqueue, whichever is cleaner) refuses any recipient not in `test_allow_list`, recording `status = 'dropped'`, reason `test_mode`. This is the guard against messaging real people while we prove it.
- Retention: delete `sent`/`dropped`/`failed` queue rows older than 30 days from the same cron job.
- Settings readout for Kevin: a small function or view `notification_queue_health()` (service role or supervisor S0003 only; your call, say which) returning counts by status for the last 24 hours and the oldest pending age, so a stuck queue is visible. Show it on the supervisor Profile notification area, only to Kevin's account if you can scope it safely; otherwise report and skip the UI.

### Edge function `supabase/functions/send-notifications` (secret header, not JWT, like `purge-storage`)
- Claims due rows in small batches; for each, renders the message from `kind` and `params` in the recipient's language (en, es, pt; a small dictionary in the function, tested) and the recipient's active subscriptions (`disabled_at is null`).
- Push: reuse the stage 1 sending code (extract a shared module; do not copy it) and the endpoint allow-list. Per-subscription success or error is recorded; 404 and 410 delete or disable the subscription. Treat "accepted by the push service" as `sent`, never claim "delivered".
- Email: for the urgent kind (complaint) when the recipient has NO working push subscription (none, or all disabled), send an email from `mrbrushandco@gmail.com` to `contact_email`, in their language. Method: Gmail SMTP with an app password, secret `GMAIL_APP_PASSWORD` (Kevin creates it; never in git or logs). VERIFY from current Supabase documentation which outbound SMTP ports edge functions allow (ports 25 and 587 are commonly blocked) and which Deno SMTP library actually works there, and say what you found. If SMTP from an edge function is not possible, STOP and report with the alternatives (Gmail API with an OAuth refresh token; a different sender) instead of inventing a workaround.
- Retries: up to 3 attempts with growing delay (1, 5, 15 minutes), then `failed` with the error. Never retry a row marked `sent`. A failure of one row never blocks others. Never log tokens, endpoints in full, emails, or notification text.
- Constant-time secret comparison; refuse anything without the header; do not accept recipient or message content from the request body (it only says "run now").

### App and worker
- `scripts/offline-worker.js`: generalise the push handler for real kinds: show `title` and `body` from the payload, a `tag` per kind (so a repeat replaces rather than stacks), `icon /icon-192.png`, and on click open or focus the `url` from the payload (same origin only, validated), defaulting to the role's Home. Keep the stage 1 test message working. Keep the cache and intercept rules unchanged.
- `Complaints.tsx`: stop calling `notify_complaint_event` for `filed` (the trigger is now the single source; otherwise the supervisor gets two bell rows). Leave the `deleted` (withdrawn) call alone. Change `notify_complaint_event` in SQL so `filed` is a no-op, so old app versions still open on phones cannot create duplicates.
- Supervisor bell list (`SupervisorNotifications.tsx`) and the cleaner bell must show the new rows correctly and deep-link; nothing else changes.
- All text in `src/lib/i18n` (en, es, pt) where the app renders it; message copy for the function lives next to its tests.

## Message copy (short, plain, no jargon; Codex to write es and pt)
- Complaint: "New complaint at <facility>: <title>" (title truncated to 80 characters).
- Reclean: "Reclean needed: <zone> at <facility>. Open the app to see the note."
- Evening: "You have a shift tomorrow at <facility>. If you can't make it, tell your supervisor." (Absence reporting in the app arrives in stage 4; the copy changes then. Do not mention a button that does not exist.)
- Payroll: "Payroll reminder: <n> shifts to confirm for <month>."

## Out of scope
Texts, shift times, "Start my shift", the three shift-day alerts, absence reporting, cover, client notifications, any n8n change, the old unread SLA rows, changing WF-11, marking or deleting existing notifications.

## Where to work
New working copy: `git fetch origin && git worktree add ../mr-brush-app-notify2 -b feature/notifications-stage2 origin/main`; copy `.env` from the main folder (gitignored; never print or commit it); `npm ci`. One writer per checkout. The old `mr-brush-app-notify` worktree belongs to stage 1; do not reuse it.

## How to check your work (report each separately)
- `npx tsc -b`, `npm test`, `npm run build`, ESLint on changed files, Deno check of the function.
- Unit tests: message rendering in all three languages; quiet-hour `send_after` across the clocks change (28 March and 31 October 2027 included) and for a message created at 22:00:00, 05:59:59 and 06:00:00; payroll "Monday of the last week" for months ending on each weekday; dedupe; drop rules; test-mode filtering; retry timing; the secret check.
- A local or mocked end-to-end of enqueue, claim and send with a fake push service: success, 410 removes the subscription, a transient error retries then fails, two overlapping runs send once.
- Playwright (iPhone WebKit and Pixel Chromium, mocked): worker push click opens the right screen, a repeat replaces the previous one, an off-origin or malformed url is ignored.
- State clearly that real push delivery, real email and the cron schedule cannot be proven here. List the SQL cases Claude should prove in the trial: the complaint trigger fires once per supervisor of the facility and once for Kevin (and Kevin once if he is also the facility supervisor), nothing for a client, a withdrawn complaint is dropped, a reclean enqueues a push and no bell row, evening list is exactly the cleaners with a live shift tomorrow, payroll list is exactly supervisors with drafts, nothing is readable or writable by authenticated or anon, and test mode blocks a non-allow-listed recipient.

## Secrets and gates (list exactly what Kevin must do)
- `NOTIFY_SECRET` (a Vault secret used by the cron job and the function): Claude can generate it and store it in Vault during release; Kevin does nothing.
- `GMAIL_APP_PASSWORD`: Kevin must turn on 2-step verification for mrbrushandco@gmail.com if it is not on, create an app password, and set it as a function secret himself. Say precisely where.
- Lifting test mode later is Kevin's decision after he has seen the alerts on his own phone.

## Report back with
Branch and commit hashes, checks, files changed, the SMTP findings, the exact secrets to create, your reading of the payroll rule, the SQL trial cases, anything not verified, and anything awkward. Do not merge, push to `main` or create tags.
