# Build brief: Make phones and browsers pick up a new app version quickly and safely

Written 2026-12-08 by Claude for Codex. Kevin directed that Codex builds (role confirmed 2026-12-07). Claude reviews. Do not merge, tag or touch the database, n8n or Supabase: report back and wait for Kevin.

## Result (what Kevin must see when this works)
After a release, a cleaner, supervisor or client who already has the app open, or who comes back to it later, gets the new version within about ten minutes without being asked, at a moment that cannot lose their work. A safety fix (for example the no-photo fix) reaches everyone fast. Nothing about offline use gets worse.

## The point (what would make this technically correct and still wrong)
On 2026-12-07 a no-photo fix went live, but Kevin tested it on a device that kept running the old page and the old placeholder behaviour: it showed "success" and sent nothing. A fresh browser worked first time (verified end to end). So the code was right and the delivery was wrong. A fix that only adds a banner nobody reads, or that reloads the page in the middle of a photo or a typed reason, is wrong. A forced reload that loses an unsent photo is worse than a stale page.

## Facts to read first (verified 2026-12-08)
- `src/components/cleaner/OfflineAppUpdate.tsx`: cleaners only; the "update available" box shows only on `/cleaner/home`; it calls `registration.update()` once when mounted (and when online status changes), never again; accepting posts `APPLY_APP_UPDATE`, the worker calls `skipWaiting()`, and `controllerchange` reloads the page. It is mounted in `src/App.tsx` line 55.
- `scripts/offline-worker.js` (built by `vite.config.ts`, cache name `mr-brush-shell-<version>`): navigations to `/` and `/cleaner/*` are network first with a 3.5 second timeout, so an online reload normally fetches the new page; if the network is slow or offline it serves the saved shell (old assets). The single-page app itself never reloads on its own, so a tab or phone app left open runs the old JavaScript indefinitely. Supervisors and clients have no worker and no update mechanism at all.
- Offline-first is live: queued submissions are in IndexedDB (`offlineQueue.ts`) and survive a reload. Photos and drafts in React memory do NOT.
- Hosting is Cloudflare Pages (`public/_headers`).

## What to build
1. A build id. Generate one per build (git commit hash or timestamp) in `vite.config.ts`, expose it to the app (for example `import.meta.env`-style define) and write `dist/version.json` containing `{ "id": "<build id>", "critical": false }`. Serve `/version.json` with `Cache-Control: no-store` (add a rule in `public/_headers`). Do not put secrets in it. The `critical` field is for Kevin or Claude to flip by hand in a future release; default false.
2. One shared hook, mounted once at the top of the app for every role (cleaner, supervisor, client, and the login screen): checks `/version.json` (fetch with `cache: 'no-store'`, short timeout, ignore failures quietly, log with `console.warn`) when the app starts, when the page becomes visible again if the last check was over 5 minutes ago, when the device comes back online, and every 10 minutes while the page is visible. If the live id differs from the running id, mark "update ready". Never check while offline.
3. Apply policy (this is the important part), in one small testable function with unit tests:
   - Safe moment = no unsent work in progress. Treat as NOT safe: the zone submission screen with a photo or video taken or a note typed, the no-photo screen with typed text, the camera or video recorder open, any "submitting" or uploading state, and a supervisor form with unsaved edits you can detect cheaply. Everything else (Home, lists, history, pay, profile, guide, evidence viewing) is safe.
   - When update ready and the moment is safe: apply automatically. For cleaners with the worker, activate the waiting worker (the existing `APPLY_APP_UPDATE` flow) and reload; for everyone else, reload the page. Reload at most once per detected build id (guard against loops) and never while offline.
   - When update ready but not safe: show a small non-blocking banner (reuse the existing styling and `offline_update_*` strings; add i18n keys in en/es/pt) with an "Update now" button, and apply at the next safe moment automatically. If `critical` is true, keep the banner more visible but still never discard unsent work.
   - Coming back to a page that was hidden for more than 15 minutes counts as a safe moment if nothing is in progress.
4. Keep the cleaner worker behaviour: the `/cleaner/home` banner can be replaced by the shared mechanism; do not remove the kill switch (`mr-brush-offline` meta) or break offline launches. If you change the worker file, bump nothing else and test an offline launch.
5. Do NOT show anything new to a user in the middle of a photo, video or typed reason.

## Out of scope
The database, n8n, Supabase functions, the hybrid offline guide (still on hold), the PWA install work (later), `feature/guide-readiness`.

## Where to work
New working copy from the live code, not the main folder: `git fetch origin && git worktree add ../mr-brush-app-fresh -b feature/fresh-app-versions origin/main`. Copy `.env` from the main folder (gitignored; never print or commit it) and run `npm ci` in the new folder (it needs its own `node_modules`; the main folder's lacks the drag-and-drop library). One writer per checkout.

## How to check your work (report each separately)
- `npx tsc -b`, `npm test`, `npm run build`, ESLint on changed files (four known `set-state-in-effect` errors in `Evidence.tsx` and `EvidenceFeed.tsx` are not yours).
- Unit tests for the apply policy: each safe and not-safe screen, critical flag, offline, reload-once-per-build, hidden for over 15 minutes.
- Playwright, iPhone WebKit and Pixel Chromium (installed on this PC): serve one build, open the app, then change the served `version.json` id (mock the response) and show: on Home it reloads by itself; on the zone screen with a typed note it shows the banner and does NOT reload, then reloads after the note is submitted or left; offline it does nothing. Also an offline launch still works (desktop WebKit has a known internal error on a fully offline reload; report it again if it recurs).
- Confirm no secrets or personal data appear in `version.json` or the built files.

## Report back with
Branch and commit hashes, the checks, every file changed, what counts as "unsent work" in the code and any case you could not detect cheaply, and anything you did not verify. Do not merge, push to `main` or create tags. Claude reviews, makes the rollback tag, and Kevin approves the merge.
