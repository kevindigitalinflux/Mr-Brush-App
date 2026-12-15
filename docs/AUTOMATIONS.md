# Mr Brush app automations

## Staff test notification

- Trigger. A cleaner or supervisor taps Send me a test notification in setup or Profile. This is an explicit, staff-only test.
- Delivery. The `send-test-notification` Supabase Edge Function verifies the caller's JWT and selects the active subscription owned by that caller for the requested device. The database grants one test attempt per user every 30 seconds. There is no scheduled sender.
- State. The function records acceptance or failure and removes endpoints that return 404 or 410. The service worker independently records a receipt after presenting the notification on the matching signed-in device. The Profile UI distinguishes those outcomes.
- Owner. The Mr Brush app team owns the function and SQL. Release requires a reviewed SQL trial, the `VAPID_PUBLIC_KEY` and `VAPID_PRIVATE_KEY` function secrets, and the matching public key in `src/lib/pushPublicKey.ts`. Keys are provisioned at release.

## Staff test email

- A staff member with a saved email taps Send me a test email in setup or Profile. The authenticated service sends only to the caller’s current saved address.
- The `claim_test_email` database function grants up to three attempts per staff member per London calendar day. It records attempts before sending so concurrent requests cannot exceed the limit.
- Uses the existing plain-text Gmail SMTP transport and `GMAIL_APP_PASSWORD`. Acceptance is reported only after SMTP accepts the message. This explicit self-test is separate from the notification queue.

## Complaints, recleans and reminders (stage 2)

- Trigger. Complaint inserts create a bell entry and queue push for active facility supervisors and configured extras in the same company. Entry into `reclean_requested` queues push. WF-11 continues to own the reclean bell entry.
- Schedule. `notifications-stage2` ticks every minute, evaluates 18:00 and 09:00 in London, and calls `send-notifications` when rows are due and Vault is configured. Cleaner evening reminders are off by default. Set `notification_settings.evening_reminders_enabled` to true to resume them. When enabled, they use saved jobs and non-deleted zones. Payroll uses Monday of the ISO week containing the month's last day, with draft counts scoped to each supervisor's facilities. An extra recipient gets the company-wide draft count once.
- Delivery. The queue rechecks event eligibility, test mode and quiet hours before delivery. Complaint email is the fallback when there is no active device or all devices expire. `sent` means the provider accepted a push or email. Explicit temporary refusals can retry after one minute and then five minutes, with three attempts total. An uncertain provider outcome is not retried. A claim left in flight for 15 minutes is marked failed with an unknown outcome. The scheduler removes terminal queue records after 30 days.
- Operations. The authorised supervisor's Profile shows 24-hour counts, oldest pending and overdue age, and a stale scheduler warning. The queue and settings tables are private. Keep `test_mode = true` with only Kevin's profile UUID in `test_allow_list`; include it in `extra_recipient_ids` and set it as `health_viewer_id`. In-app bell entries made by stage 2 respect the allow-list. Existing workflow notifications stay on their existing path.
- Owner. Claude owns the release trial and configures Vault `NOTIFY_SECRET` after the worker and sender are ready. The function reads the secret through a service-only RPC. Kevin sets `GMAIL_APP_PASSWORD` in Edge Functions Secrets for this project and later decides whether to lift test mode. Push reuses the existing VAPID secrets. The SMTP connection uses implicit TLS at `smtp.gmail.com:465`.

## Cleaner email copies

- Reclean notifications create an independent email queue row for eligible cleaners with a saved email. The row uses the push event key with an `:email` suffix. It follows the same test mode, quiet hours, retries, stale-event checks and retention. WF-11 still owns the bell entry. Evening reminders are push only.
- Set `notification_settings.cleaner_email_mode` to `always` (default) for push plus email, `fallback` to send only when push did not succeed and no active push subscription remains, or `off` to disable cleaner email. A queued email rechecks the mode and current address. In fallback mode, the email waits for its push row to finish. Switching modes does not backfill past events.
- The Mr Brush app team owns this queue. The sender uses `GMAIL_APP_PASSWORD`. Without it the email uses the existing retry schedule and push uses its own row.

## Supervisor install texts

- An authorized supervisor reviews the cleaner-language text on the worker profile and confirms. The database queues one request per cleaner per London day and rechecks the kill switch, test allow-list, phone, quiet hours and daily cap before the sender contacts The SMS Works. The queue reserves a daily slot while a provider request is in flight. The daily cap defaults to 20 and SMS defaults to disabled.
- The existing sender uses the `SMSWORKS_TOKEN` Edge Function secret and accepts basic GSM text of up to 160 characters. The provider tag is the compact queue UUID and the callback matches only the provider message ID. The private delivery log keeps the phone hash, provider ID, segment count and status. Reports that arrive early are attached when acceptance is recorded. An ambiguous timeout or transport reset is never automatically retried.
- The Mr Brush app team owns this automation. Claude owns the SQL trial and release review.
