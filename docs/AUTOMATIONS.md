# Mr Brush app automations

## Staff test notification

- Trigger. A cleaner or supervisor taps Send me a test notification in setup or Profile. This is an explicit, staff-only test.
- Delivery. The `send-test-notification` Supabase Edge Function verifies the caller's JWT and selects the active subscription owned by that caller for the requested device. The database grants one test attempt per user every 30 seconds. There is no scheduled sender.
- State. The function records acceptance or failure and removes endpoints that return 404 or 410. The service worker independently records a receipt after presenting the notification on the matching signed-in device. The Profile UI distinguishes those outcomes.
- Owner. The Mr Brush app team owns the function and SQL. Release requires a reviewed SQL trial, the `VAPID_PUBLIC_KEY` and `VAPID_PRIVATE_KEY` function secrets, and the matching public key in `src/lib/pushPublicKey.ts`. Keys are provisioned at release.

## Complaints, recleans and reminders (stage 2)

- Trigger. Complaint inserts create a bell entry and queue push for active facility supervisors and configured extras in the same company. Entry into `reclean_requested` queues push. WF-11 continues to own the reclean bell entry.
- Schedule. `notifications-stage2` ticks every minute, evaluates 18:00 and 09:00 in London, and calls `send-notifications` when rows are due and Vault is configured. Evening reminders use saved jobs and non-deleted zones. Payroll uses Monday of the ISO week containing the month's last day, with draft counts scoped to each supervisor's facilities. An extra recipient gets the company-wide draft count once.
- Delivery. The queue rechecks event eligibility, test mode and quiet hours before delivery. Complaint email is the fallback when there is no active device or all devices expire. `sent` means the provider accepted a push or email. Explicit temporary refusals can retry after one minute and then five minutes, with three attempts total. An uncertain provider outcome is not retried. A claim left in flight for 15 minutes is marked failed with an unknown outcome. The scheduler removes terminal queue records after 30 days.
- Operations. The authorised supervisor's Profile shows 24-hour counts, oldest pending and overdue age, and a stale scheduler warning. The queue and settings tables are private. Keep `test_mode = true` with only Kevin's profile UUID in `test_allow_list`; include it in `extra_recipient_ids` and set it as `health_viewer_id`. In-app bell entries made by stage 2 respect the allow-list. Existing workflow notifications stay on their existing path.
- Owner. Claude owns the release trial and configures Vault `NOTIFY_SECRET` after the worker and sender are ready. The function reads the secret through a service-only RPC. Kevin sets `GMAIL_APP_PASSWORD` in Edge Functions Secrets for this project and later decides whether to lift test mode. Push reuses the existing VAPID secrets. The SMTP connection uses implicit TLS at `smtp.gmail.com:465`.

## Timed shifts and shift-day alerts (stage 3)

- Trigger. The current minute tick evaluates London shift windows. A job-zone transition to completed or flagged no photo also checks whether every live zone at that cleaner's facility is done. The tick revisits completions to cover concurrent final-zone updates. Both completion outcomes share one queue key per schedule, cleaner, date and recipient.
- Timing. `scheduled_shifts(date)` is the timed-shift authority. It takes assignments and weekdays from `recurring_zones_due`, and uses London wall-clock schedule times. The evening reminder includes timed shifts before their jobs are generated. A materialized cancellation for that cleaner, facility and day overrides the schedule unless another live zone remains there. The cleaner app saves the current day and the next two London dates for offline use.
- Delivery. Supervisors get a scoped 06:00 summary, the cleaner gets a start-time nudge, and supervisors get a missing-start or shift-result alert when applicable. Enqueue and delivery use Stage 2's test-mode and quiet-hour settings. The sender rechecks the event before sending and writes each bell entry once. Start taps are recorded by the cleaner RPC. The phone's captured time is retained when an offline tap syncs inside the server's allowed London shift date and window.
- Owner. Claude owns the Stage 3 SQL trial and release of the updated `send-notifications` sender and app. The existing cron job and secrets are reused. Kevin controls when test mode changes.
