# Build brief: Make "I can't submit a photo" really send the reason to the supervisor

Written 2026-12-07 by Claude for Codex. Kevin directed that Codex builds these Roberto fixes (role confirmed by Kevin 2026-12-07). Claude reviews. Do not merge: report back and wait for Kevin.

## Result (what Kevin must see when this works)
A cleaner opens a zone, taps "I can't submit a photo", types a reason, and submits. Within seconds:
- the zone shows as "No photo" (status `flagged_no_photo`) on the supervisor's Dashboard, Jobs, History and Evidence screens, and the supervisor's done count (for example 8/17) includes it;
- the supervisor gets a notification that includes the reason, translated to English when the cleaner wrote another language;
- if the cleaner has no signal, the submission is queued on the phone and sent on reconnect, exactly like a normal photo submission, and the cleaner is told it is saved and waiting.
The cleaner must never see "success" for something that was not saved.

## The point (what would make this technically correct and still wrong)
Today the screen is a placeholder. `src/pages/cleaner/NoPhotoNote.tsx` lines 67-73: `handleSubmit` waits 900 ms, calls `markZoneComplete(zoneId)` (local React state only) and navigates to the success screen. Nothing is sent. The database has never had a single `flagged_no_photo` zone. Roberto (R001) used it on 2026-12-07 for two zones blocked by filming; his phone showed 10/17, the supervisor correctly saw 8/17, and the reasons were lost. A fix that only changes the wording, or marks the zone complete locally, or shows success before the server accepted the submission, is wrong. The fix must go through the same submission pipeline as photos.

## What already exists (read these first, do not rebuild)
- n8n workflow WF-5 (id `0nA4k6q2zyYSeKlj`, "Proof of Cleaning Submission") already has the whole no-photo branch: node "Has Photos?" false output goes to "Insert Flagged Log", then "Update Zone Flagged" and "Insert Flag Notification", then "Has Flag Note?" and "Translate Flag Note". So you only POST the normal payload with an empty `image_urls` array, `video_url: null` and the reason in `note`. Do NOT edit n8n or the database. If you believe WF-5 will not handle an empty submission, stop and tell Claude with your evidence; do not change it yourself.
- `src/lib/webhooks.ts`: `postZoneSubmission(payload)` and `ZoneSubmissionPayload`.
- `src/pages/cleaner/ZoneSubmission.tsx` `handleSubmit` (about lines 138-216) is the pipeline to mirror: offline branch calls `enqueueOfflineSubmission` (`src/lib/offlineQueue.ts`) then navigates to `/cleaner/offline-queued?...`; online branch awaits `postZoneSubmission`, then `markZoneComplete`, then navigates to the success route; a `catch` sets an error state.
- Offline-first work is live (cleaner Home, job and zones saved on the phone; `useCleanerJob`, `useQueuedZones`, `SavedWorkNotice`, `src/lib/cleanerCache.ts`). A queued no-photo submission must show as waiting (not done and not open) exactly like a queued photo zone.
- Supervisor screens already count `flagged_no_photo` as done and label it "No photo" (`Jobs.tsx` line 40). Verify, do not redesign.

## What to build
1. In `NoPhotoNote.tsx`, replace the fake submit with a real one:
   - online: `await postZoneSubmission({ cleaner_id, job_id, zone_id, company_id, image_urls: [], video_url: null, note: reason.trim(), timestamp })`. Only after it resolves: `markZoneComplete(zoneId)` and navigate to the existing success route. If it throws, log with `console.error`, keep the typed reason, show a clear error with a Retry (reuse the pattern and strings from `ZoneSubmission`/`SubmitError` where they exist; add i18n keys for en/es/pt if you need new text; no bare `catch {}`).
   - offline or weak signal: use `enqueueOfflineSubmission` with `photos: []` and the reason as `note`, then navigate to the same offline-queued screen. Check `flushOfflineQueue` and the reconnect retry accept a queue entry with zero photos and post it with `image_urls: []`; fix that path if it assumes at least one photo. Check that the queued-zone detection (`useQueuedZones`) shows this zone as waiting.
   - disable the button while sending and prevent double submit.
2. Remove the hard-coded `ZONE_NAMES` map in `NoPhotoNote.tsx` and use the real zone name from the job data the screen already can read (`useCleanerJob` or the same source `ZoneSubmission` uses), so the heading is correct for every zone.
3. Keep `MIN_CHARS` and the existing wording unless it is wrong. Both layouts (mobile and desktop) in the file must work.
4. Make sure nothing else in the cleaner app treats a no-photo submission as a normal completed zone with evidence (for example the shift-complete banner, History counts). Report what you find; fix only what is clearly wrong and small.

## Out of scope (do not touch)
n8n, the database or any SQL, Storage policies, the offline guide (it is rolled back and on hold), `feature/guide-readiness`, the photo camera work (live as of main `e5da580`), supervisor screens beyond verifying they show the flagged zone and its reason.

## Where to work
Do not use the main folder (it has `feature/guide-readiness` checked out). Make your own working copy from the live code:
`git fetch origin && git worktree add ../mr-brush-app-nophoto -b feature/no-photo-submission origin/main`
Copy `.env` from the main folder into the new one (it is gitignored; never print or commit it) and run `npm install` or link `node_modules`. One writer per checkout: this folder is yours alone.

## How to check your work (all of these, report each separately)
- `npx tsc -b`, `npm test`, `npm run build`, ESLint on the files you changed. Four existing `react-hooks/set-state-in-effect` errors in `Evidence.tsx` and `EvidenceFeed.tsx` are known and not yours.
- Add unit tests for any new pure logic (for example building the payload, the queue entry with zero photos). Mock the network. **Do not submit anything to the live database or the live n8n webhook from your tests or by hand**: Claude will run the one live check on the Demo Cleaner (C0005) test zone with Kevin's approval.
- Playwright WebKit is installed on this PC (`npx playwright install webkit` if missing). Smoke-test the no-photo screen on an iPhone profile and a Pixel-sized Chromium profile, both layouts: the screen renders, the button is disabled until the minimum length, a failed send shows the error and keeps the text, and an offline send ends on the queued screen (mock the network for these). Desktop WebKit has no camera; this screen does not need one.
- Anything stored on the phone must be tested on an iPhone engine: no Blobs in IndexedDB for this change (it has no photos).

## Report back with
Branch and commit hashes; the five check results; the exact files changed; what you found for item 4; anything you did not verify; any doubt about WF-5 with evidence. Do not merge, push to `main`, or create tags. Claude reviews, builds the rollback tag (`pre-no-photo-20261207`), and Kevin approves the merge.
