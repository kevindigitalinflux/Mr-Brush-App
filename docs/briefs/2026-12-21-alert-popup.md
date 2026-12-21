# Build brief: in-app pop-up for unread important alerts (cleaners and supervisors)

Project: Mr Brush app, repository `kevindigitalinflux/Mr-Brush-App`. Worktree: create your own from `origin/main` (never the main folder). Suggested branch `feature/alert-popup`. Base: `origin/main` at or after `2a86e5f`. Build this after, and separately from, the SMS stage 2 brief (`docs/briefs/2026-12-21-sms-stage2-fallback.md`); the two do not share files except the optional link described in item 6.

Role and limits: you may edit app code, tests and docs on your branch and commit. You may NOT push, merge, tag, deploy, run SQL against the live database, send any notification, or spend money. This brief needs no database change. Never put keys, tokens, phone numbers or emails in code, tests, docs or chat.

## Purpose

Cleaners have not been opening their notifications, so important alerts go unseen even when the phone received them. Kevin wants an alert that cannot be missed: when a cleaner or supervisor opens the app, any unread important alert appears as a pop-up they must acknowledge. Supervisors get the same, so a supervisor who sees an alert is recorded as having seen it.

## The point

Done correctly, a person who opens the app and has an unread important alert sees it straight away, reads it in their own language, and can dismiss it in one tap, and it never appears again once acknowledged. It would be technically correct and still wrong if it popped up in the middle of a task (taking a photo, recording a video, an upload, typing a note), if it kept returning after being acknowledged, if it showed stale alerts from days ago, if it fought with the existing "connect notifications" prompt so neither could be used, or if it trapped the person with no way out.

## Result and acceptance

1. Which alerts count as important (nothing else ever pops up): for a cleaner, bell rows whose `metadata->>'type'` is `shift_nudge` or `reclean`; for a supervisor, `complaint`, `shift_not_started`, `shift_finished`, `shift_unfinished`. Not `shift_summary`, `evening`, `payroll`, or old complaint-status notices. Check: unit test over the type list, and a browser test with one unimportant unread row that must not pop up.
2. Freshness: only unread rows created within the last 12 hours; shift alert types additionally only if created on today's London date (use `src/lib/dateRange.ts`, never `toISOString().slice`). Check: unit tests with rows at 11 h, 13 h and yesterday.
3. Where and when it appears: on the cleaner Home screen and the supervisor Dashboard, when the screen first loads, when the app returns to the foreground (`visibilitychange`), and when a matching row arrives while the screen is open (reuse the realtime pattern in `src/hooks/useUnreadNotifCount.ts`). It never appears on the camera, zone submission, video recorder, no-photo note, login or language screens, or while an upload or offline queue flush is in progress. Check: browser tests that visit those screens with an unread important row and see no pop-up.
4. What it shows: the newest eligible alert, with the row's own `title` and `message` (already stored in the recipient's language, do not retranslate), and a count such as "1 of 3" when several are waiting. Two buttons, labelled through the i18n dictionary in en, es and pt: "Got it" (marks this alert read and shows the next, or closes) and "Open" (marks it read, then navigates to the row's `metadata.url` only if it is one of the app's known routes). Keyboard and screen-reader behaviour: focus moves into the dialog, `role="alertdialog"` with a labelled title and body, Escape does the same as "Got it", focus returns afterwards. The pop-up must not block the rest of the page from loading and must never be impossible to dismiss.
5. Acknowledging marks only that row read, using the same update the Notifications screens already use (`supabase.from('notifications').update({ is_read: true }).eq('id', id)`), with real error handling: on failure show a short inline error and a retry, log the error, never a bare `catch`. A row that was marked read elsewhere (another device, the bell list) disappears from the pop-up without a flash. The unread bell count stays in step.
6. Optional link to SMS stage 2: if the stage 2 branch is already on `main` when you build, acknowledging a row should rely on stage 2's database trigger to set `opened_at`; you add no code for that. If stage 2 is not on `main`, do nothing about it. Either way this brief must not edit stage 2's files or SQL.
7. Priority and stacking with the existing prompts: the alert pop-up takes priority over the "connect notifications" prompt (`src/components/notifications/NotificationHomePrompt.tsx`, `NotificationPromptDialog.tsx`); the connect prompt waits until no alert is showing, then behaves as today (including its 24-hour "Not now"). Only one dialog is ever visible. Check: browser test with both conditions true.
8. The pop-up works offline for rows already loaded and does not hold the app-update mechanism hostage: it counts as unsent work only while an acknowledgement is being saved (use `holdAppUpdate()` from `src/lib/appUpdateWork.ts` for that moment only).
9. Dark and light screens, 480 px mobile column and the 240 px desktop sidebar layout both render correctly; brand tokens exactly as in `CLAUDE.md`. Components stay under 150 lines, named exports, Tailwind only, no new dependencies.
10. Nothing else changes: the bell screens, the Notifications list, the connect-notifications logic, push handling, the service worker, the sender, stage 3 shift logic, and every database object.

## Current state (read, not assumed)

- Bell rows live in `notifications(user_id, title, message, is_read, metadata)`. The cleaner list and detail screens mark rows read with the update shown in item 5: `src/pages/cleaner/Notifications.tsx:179-181`, `src/pages/cleaner/NotificationDetail.tsx:178-179`. The supervisor equivalent is `src/pages/supervisor/SupervisorNotifications.tsx` (not yet read by Claude in detail; read it).
- Unread count with realtime: `src/hooks/useUnreadNotifCount.ts:1-39` (counts `is_read = false` for the signed-in user and refetches on any change).
- Existing Home prompt: `src/components/notifications/NotificationHomePrompt.tsx` (78 lines) and `NotificationPromptDialog.tsx` (141 lines, a Home-only dialog without a backdrop that intercepts the page, with its own focus handling and a daily "Not now").
- `metadata.type` values written today: `complaint` (`enqueue_filed_complaint`), the five shift kinds, `evening`, `payroll` (`record_notification_reminder` in `docs/sql/2026-12-18-notifications-stage3.sql:576`). Bell rows exist only for recipients who passed test mode, so in test mode only S0003 and C0004 can see pop-ups.
- Row policies already let a person read and update their own rows; the Notifications screens depend on it. Unverified: confirm by reading a screen, not by assuming.
- Any screen that holds unsent work must call `holdAppUpdate()` (`CLAUDE.md`, "App versions"); this pop-up only does so while saving.

## Surface

New: a pop-up component and a small hook under `src/components/notifications/` and `src/hooks/`, new strings in `src/lib/i18n/index.ts` (en, es, pt), a pure policy file (types, freshness, screens) with unit tests, browser tests in the existing `tests/*.browser.mjs` style. Edited: the cleaner Home page, the supervisor Dashboard page, `NotificationHomePrompt.tsx` (priority only), `docs/AUTOMATIONS.md` (short note), a HANDOFF entry. Recheck the callers of every file you edit.

## Do not change

Anything listed in item 10, plus RLS, SQL files, edge functions, `public/_headers`, WF workflows, test mode, the allow-list, brand colours.

## Steps

1. Pure policy functions and unit tests (items 1, 2, 3).
2. The hook (fetch, realtime, foreground return, acknowledged-elsewhere) with tests.
3. The dialog component (items 4, 5, 9) and strings.
4. Wire into Home and Dashboard, priority over the connect prompt (items 3, 7, 8).
5. Browser tests in iPhone 13 WebKit and Pixel 7 Chromium: appears; one tap clears it; several in order; stale and unimportant rows ignored; not shown on excluded screens; both prompts true shows only the alert; acknowledged-elsewhere; error and retry; Escape; Spanish and Portuguese.
6. Full existing suites: Node tests, Deno tests, `tsc`, build, scoped ESLint on changed files, stage 2 and stage 3 notification browser suites, `installButtons.browser.mjs`. Repo-wide lint has 45 existing errors; add none.
7. Docs and small commits. Do not push.

## Stop and ask if

The supervisor notification screen marks rows read in a way this cannot reuse; a pop-up would need a database change or a new permission; you cannot make it dismissible on every screen size; you find rows with a `metadata.type` not listed here that look important; the work would exceed this scope.

## Report back

Use the brief-execution report format: Done, Tested, Reviewed (pending), Deployed (no); an acceptance table with evidence for items 1 to 10; what was not verified (real iPhone and Pixel behaviour, a real alert arriving while the app is open on a phone); deviations and open questions.
