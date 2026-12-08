# Build brief: Notifications stage 1 (first sign-in setup, installable app, push permission and a test notification)

Written 2026-12-08 by Claude for Codex. Kevin approved the design the same day: `docs/superpowers/specs/2026-12-08-notifications-design.md` (read it; this brief is stage 1 of 5 only). Codex builds, Claude reviews. Do not merge, tag, run SQL, deploy functions, create secrets or touch n8n or live data: report back and wait.

## Result (what Kevin must see when this works)
1. A cleaner or supervisor without a phone number or email is asked for both, once, the next time they open their Home screen; the photo can be skipped. It takes under a minute on a phone.
2. The same flow helps them install the app on their home screen and allow notifications, in plain words, in English, Spanish or Portuguese.
3. On their Profile screen they can tap "Send me a test notification" and their phone shows it, with the app closed (installed app on iPhone; installed or browser on Android).
4. A supervisor can see which of their cleaners have not finished setup or have notifications off.

## The point (what would make this correct and still wrong)
The people are non-technical cleaners who start at 06:30. A setup screen that traps someone before a shift, loops, or fails offline is worse than no setup. A "notifications on" tick that was never proven by a received notification is false. And staff phone numbers and emails must never be readable by clients or other cleaners.

## Facts to read first (verified 2026-12-08)
- `public.profiles` columns: `id, display_id, role, full_name, phone, language_preference, company_id, is_active, created_at, contract_type, supervisor_id, contracted_hours, tutorial_seen_at`. It uses column-level grants and `phone` is NOT selectable by `authenticated` (checked). Clients can read the names of cleaners at their facilities, so any new column must not be granted for select. There is an existing helper `cover_normalize_phone` (read its definition before using it).
- Roles: cleaner, supervisor, client. Supervisor facility scope is `supervisor_facilities`.
- Photos: `StaffPhotoEditor`, `src/lib/staffPhotos.ts`, `set_profile_photo`; Profile screens exist for all three roles (`src/pages/Profile.tsx`).
- The service worker is `scripts/offline-worker.js` (built by `vite.config.ts`, marker meta `mr-brush-offline`, kill switch), registered today only for cleaners (`src/lib/offlineAppWorker.ts`, `src/components/AppUpdate.tsx`). It intercepts navigations only for `/` and `/cleaner/*`.
- `/` renders `AppLaunch` then `SplashScreen`. There is no web app manifest and no apple touch icon today. The only logo file is `src/assets/logo/logo.png` (check its size before making icons).
- Other prompts already appear on cleaner Home (tutorial video, camera check). Do not stack them: setup comes first, then the others.
- The app auto-updates: anything with unsent typed input must call `holdAppUpdate()`.

## What to build

### SQL (structure only, `docs/sql/2026-12-08-notifications-stage1.sql`, begin/commit, commented rollback; you do not run it)
- `alter table public.profiles add column contact_email text` with a sane format check; NO column grant to `anon` or `authenticated`.
- Functions (`security definer`, empty `search_path`, caller verified, revoke from public and anon): `get_my_contact()` returning phone, contact_email, has_photo and whether setup is complete; `save_my_contact(p_phone text, p_email text)` for the caller's own row only, cleaners and supervisors only, normalising UK numbers and rejecting nonsense with clear error codes; `supervisor_team_setup()` returning, for cleaners connected to the calling supervisor's facilities, id, name, phone, email, has_photo, setup complete, and whether any active push subscription has had a successful send.
- `public.push_subscriptions`: `id, profile_id references profiles on delete cascade, endpoint text unique, p256dh text, auth_key text, user_agent text, created_at, last_success_at, last_error_at, disabled_at`. RLS on. The owner may select and delete their own rows; writes go through `save_push_subscription(...)`, which assigns the endpoint to the CURRENT user even if another user had it on that device. Service role may read and update all.

### Edge function `supabase/functions/send-test-notification` (JWT verified)
Sends one push to the caller's own subscriptions only, in the caller's language; at most one every 30 seconds per user; records success or error per subscription; deletes subscriptions that return 404 or 410. VAPID: private key from the function secret `VAPID_PRIVATE_KEY` (never logged or returned), public key from the function secret `VAPID_PUBLIC_KEY`, subject `mailto:mrbrushandco@gmail.com`. In the app the public key lives in one constant file `src/lib/pushPublicKey.ts` with a clearly marked placeholder: Claude generates the real pair at release. Choose a web push library that actually runs in Supabase's Deno runtime, type-check with Deno, and say which and why.

### Installable app
- `public/manifest.webmanifest` (name "Mr Brush & Co", short name "Mr Brush", `display: standalone`, `start_url: "/"`, brand ivory background and charcoal or brass theme from `CLAUDE.md`), icons 192, 512, a maskable 512 and a 180 apple touch icon generated from the logo, the matching `<link>` and apple meta tags, and any `_headers` change needed (check the CSP).
- Opening the installed app signed in lands on the right Home for the role; signed out lands on sign-in.
- Install helper: on Android and desktop Chrome use `beforeinstallprompt` with an Install button; on iPhone show picture-simple steps for Safari (Share, Add to Home Screen) and say what to do if they are in another browser (verify what iOS currently allows and say what you found). Detect when already installed and say so.

### Service worker and permission
- Add `push` and `notificationclick` handlers (click opens or focuses the app on the right screen, same origin only). Register the worker for supervisors as well as cleaners WITHOUT widening what is cached or intercepted; keep the kill switch; make sure the auto-update flow still works for both.
- Ask for notification permission only from a tap, after saying in plain words why. On iPhone ask only inside the installed app. If blocked, show how to turn it back on; never loop. On sign-out remove this device's subscription (server and browser) so the next user does not get this person's alerts.

### Setup flow
- Steps: 1 phone and email (required), 2 photo (Skip), 3 install (Skip), 4 notifications (Skip), then the test button. Cleaners and supervisors only, never clients.
- Appears only on the role's Home screen, only online, never in the middle of a task or a deep link. If the check of "is setup complete" fails or times out, do NOT block anything.
- A cleaner who has a shift today gets "Do this later" on step 1, so setup can never stand between them and their work; it returns the next day. (Claude's addition to protect shifts; report if it is awkward.)
- Existing accounts see it the next time they open Home. Required fields already filled are pre-filled, not asked again.
- Profile screen (cleaner and supervisor): edit phone and email, notifications on or off for this device, send test, install help.
- Supervisor Workers list or cleaner profile: small chips "Setup not finished" and "Notifications off", and the contact details there.
- All text in `src/lib/i18n` in en, es and pt; brand tokens; components under 150 lines.

## Out of scope
The message queue and every real notification (stage 2 onwards), email sending, texts, shift times, Start my shift, absence reporting, cover.

## Where to work
New working copy: `git fetch origin && git worktree add ../mr-brush-app-notify -b feature/notifications-stage1 origin/main`; copy `.env` from the main folder (gitignored; never print or commit it); `npm ci`. One writer per checkout.

## How to check your work (report each separately)
- `npx tsc -b`, `npm test`, `npm run build`, ESLint on changed files, Deno check of the function.
- Unit tests: phone and email validation, when the setup appears and when it must not (client, offline, check failed, shift today, task in progress), subscription reassignment logic.
- Playwright iPhone WebKit and Pixel Chromium with mocked network: the whole flow, skip paths, a failed save, permission granted and denied (mocked), sign-out removing the subscription, offline launch still working for cleaners, manifest and icons served and valid. Screenshots of each step on both. State clearly that real push delivery cannot be proven here.
- Confirm the new SQL grants nothing to clients and that no contact detail appears in logs.

## Report back with
Branch and commit hashes, checks, files changed, screenshots, the library chosen, the exact secrets to create, SQL cases Claude should prove in the trial, anything not verified. Do not merge, push to `main` or create tags.
