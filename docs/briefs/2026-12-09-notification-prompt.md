# Build brief: A friendly prompt to turn on notifications for new users and for devices that are not connected

Written 2026-12-09 by Claude for Codex. Kevin: "users should get a popup telling them to enable notifications if they're new users or if their devices aren't connected yet." Codex builds, Claude reviews. Do not merge, tag, run SQL, deploy functions or touch n8n or live data: report back and wait.

## Result (what Kevin must see when this works)
A cleaner or supervisor who opens their Home screen on a phone that is NOT connected for notifications sees a short, friendly popup in their language: why it helps (in one line for their role), a big "Turn on notifications" button, and "Not now". Tapping the button asks the phone for permission and connects the device in that one tap, then the popup says "You're all set" with an optional "Send me a test". People whose phone is already connected never see it. "Not now" hides it for a day, not forever and not on every screen.

## The point (what would make this correct and still wrong)
A prompt that nags on every screen, appears in the middle of a task, loops after the person refuses, or says "on" when the server has no record of the device is worse than none. Today this happened for real on 9 Dec: Kevin's phone was disconnected at 14:15 (sign-out or switch off removes the device on purpose) and when he later said notifications were "back on" the server never received a save. The prompt exists to close exactly that gap, so what the person sees must match what the server has.

## Facts to read first (verified 2026-12-09)
- `src/lib/devicePush.ts`: `pushAvailability()` ('install' for iPhone not installed, 'unsupported', 'blocked' when permission is denied, 'ready'); `liveDeviceState(id)` compares the browser subscription with the `push_subscriptions` row and the worker binding; `enableDevicePush(id)` must be called directly inside the tap (permission request first), reuses an existing browser subscription or subscribes, then calls the RPC `save_push_subscription`, then binds the worker; `disableDevicePush` (sign-out and the Profile switch) deletes the server row AND unsubscribes the browser.
- `src/lib/notificationSetup.ts` (`setupPolicy`, `classifyDevicePush`), `src/components/notifications/*` (`StaffSetup`, `DeviceNotifications`, `InstallHelp`, `ProfileNotificationSettings`), `src/components/AppUpdate.tsx` (calls `reconcilePushOwner`).
- The first-sign-in setup (phone and email) only shows while contact details are incomplete, and its notification step can be skipped, so someone whose contact details are complete (for example Kevin) NEVER sees any notification prompt. That is the gap.
- Logs show the real sequence on Kevin's Pixel (Chrome 159, Android): save at 00:28, working test 01:01, app deleted the registration at 14:15, then `get_my_contact` calls at 16:36 and NO `save_push_subscription` call at all until he used the Profile switch later. Find out why a tap on "turn on" can end without reaching the RPC (candidates: the permission was already `granted` so no prompt appeared and the flow stopped; `navigator.serviceWorker.ready` timing out at 4 s; `storedSessionUserId() !== id`; an error swallowed by the UI). Reproduce it in a test and fix the cause, not just the symptom.
- Apple: push on iPhone works only in the installed app, so on iPhone in a normal browser tab the right prompt is the install help, not a permission request.
- The app auto-updates; code that holds unsent work must call `holdAppUpdate()`. This popup holds none.

## What to build
1. **Popup policy (pure function, unit tested).** Show on the role's Home screen only, for cleaners and supervisors only (never clients, never signed-out), only online, only when `pushAvailability()` is 'ready' and the live device state is not connected, only after the contact-details setup is complete or skipped (never two prompts at once; the setup comes first), never over a camera or any task, never on a deep link. If the check itself fails or takes longer than 3 seconds, show nothing. A cleaner with a shift today still gets it (it is one tap and "Not now" is always there); it must never block the screen behind it.
2. **Frequency.** "Not now" hides it for 24 hours (stored on the device). It returns the next day until the device is connected. If the browser permission is `denied`, do not re-ask; show once a week at most a different, calm message with the steps to switch notifications back on in the browser, and a "Got it". It must never loop within one session.
3. **iPhone in a browser tab:** show the same popup but the button opens the existing install steps instead of asking for permission (say clearly why: iPhones only send notifications to the installed app).
4. **The button.** Call `enableDevicePush` straight from the tap. Show progress, then "You're all set" and an optional "Send me a test" (reuse `sendDeviceTest`, which already rate-limits). On failure show a plain reason and a "Try again" button; log the real error with `console.warn` (no bare catch, per CLAUDE.md), never a silent failure and never a success state unless the server confirms the row (read it back with the same query `liveDeviceState` uses).
5. **Quiet repair.** When permission is `granted`, the browser already holds a subscription for this user, and the server has no row, re-save it silently on Home open through `save_push_subscription` (idempotent), with no popup. Do the same check after sign-in. Never do it for a different signed-in user's subscription (the worker binding already prevents this; keep it that way).
6. **Wording (en, es, pt, in `src/lib/i18n`):** role-specific one-liners, plain, no jargon. Cleaner: "Get a reminder the evening before your shift and a message if something needs cleaning again." Supervisor: "Get alerts when a client files a complaint and reminders about payroll." Buttons: "Turn on notifications", "Not now", "Send me a test", "Try again", "Got it".
7. **Profile screen** keeps its switch; make sure the two places always agree (same state function) and that turning it on from Profile after the popup was dismissed clears the daily hide.
8. Brand tokens from CLAUDE.md, components under 150 lines, loading, error and empty states handled, accessible (focus trap, Escape closes, 44 px touch targets).

## Out of scope
SQL, edge functions, n8n, the setup flow's other steps, sending any notification other than the optional test, client accounts.

## Where to work
`git fetch origin && git worktree add ../mr-brush-app-notify3 -b feature/notification-prompt origin/main`; copy `.env` from the main folder (gitignored; never print or commit it); `npm ci`.

## Checks (report each separately)
`npx tsc -b`, `npm test`, `npm run build`, ESLint on changed files. Unit tests for the policy: new user, dismissed within 24 h, dismissed more than 24 h ago, connected device, permission denied (weekly message), iPhone in a browser tab, client, offline, setup showing, check timeout, a cleaner with a shift today. A test that reproduces the "tap does not reach the server" cause you find. Playwright iPhone WebKit and Pixel Chromium with mocked network and a mocked push API: popup appears, "Not now" hides it, button connects and shows "You're all set", failure shows "Try again", denied shows the how-to, already connected shows nothing, quiet repair re-saves without a popup. Screenshots of each state in all three languages (one language per screen is enough for the denied and failure states). State clearly that real push delivery and the real permission dialog cannot be proven here.

## Report back with
Branch and commit hashes, checks, files changed, screenshots, the root cause of the missed save, anything not verified. Do not merge, push to `main` or create tags.
