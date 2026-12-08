# Build brief: Offline site guide, rebuilt as a hybrid (live first, saved copy as insurance)

Written 2026-12-08 by Claude for Codex. Kevin approved the hybrid approach on 2026-12-07 after the first version failed on a cleaner's iPhone. Codex builds, Claude reviews. Do not merge, tag, run SQL, or touch n8n, Supabase or live data: report back and wait for Kevin.

## Result (what Kevin must see when this works)
1. A cleaner assigned to Journey, with signal, sees the site guide exactly as today: live text and live photos. Nothing about the online guide gets slower or different.
2. The same cleaner at the door with no signal, or very slow signal, still sees the whole guide, including door codes and every photo, from a copy saved on the phone.
3. No photo ever appears as a broken-image icon, in any state. On an iPhone as well as an Android phone.
4. Their Profile screen shows one plain line such as "Site guide on this phone: 29 of 29 photos ready", so a new starter can read it out before a shift.

## The point (what would make this correct and still wrong)
On 2026-12-07, the first shift of a new cleaner on an iPhone, every guide photo was broken, and tapping one opened a `blob:` address with ERR_FAILED, while the same account looked perfect on Android. The cause: the cleaner guide displayed photos ONLY from saved copies (Blobs kept in IndexedDB), even with signal; iOS read those Blobs back broken, and because the saved map said the photo existed it was never fetched again. It passed all tests because they ran in Chromium. So: a build that works in Chromium and shows saved copies when online is the same failure again. The saved copy is insurance, never the primary path. "Saved" must mean "checked that it opens", not "written without an error".

## Facts to read first
- The rolled-back version is commit `f7adce9` (merged as `f52861f`, reverted by `98c1bbb`). Read it: `src/lib/cleanerGuide.ts`, `src/hooks/useCleanerGuide.ts`, and the guide parts of `src/lib/cleanerCache.ts`, `GuideView.tsx`, `GuideEntryCard.tsx`, `SignOutConfirmButton.tsx`, `cleanerSession.ts`, `ShiftCompleted.tsx`. Its access rules were sound and must be kept; its photo storage and display were not.
- Today on `main`: `src/lib/facilityGuide.ts` and `src/components/guide/` (`GuideView`, `GuideSection`, `GuideStep`, `GuideEntryCard`) load the guide online; photos come from the private `facility-guide` bucket via signed URLs. Content is `facility_guide_sections` (columns `id, facility_id, sort, slug, title, summary, time_label, steps`), 29 photos, bilingual.
- Offline-first for Jobs is live: service worker scope `/` and `/cleaner/*`, saved cleaner work in `cleanerCache`. The app auto-updates (`holdAppUpdate()` in `src/lib/appUpdateWork.ts`).

## What to build

### Loading order (the core rule)
- Online: fetch sections and signed URLs and show them live. Quietly save or refresh the offline copy afterwards; saving must never block or change what is on screen.
- If the live load has not produced content within 3 seconds, or fails, or the device is offline: show the saved copy, and swap to live if it arrives later without losing the reader's scroll position or ticked tasks.
- Each photo, independently: live URL; if the image fires `error` or there is no live URL, the saved bytes; if those are missing or do not decode, a plain tile with the photo's step text hint and "Photo unavailable, follow the text" (en/es/pt). Never an empty frame or a broken icon. Opening a photo full screen follows the same chain.

### Saving
- Store each photo as bytes (`ArrayBuffer`) plus its mime type and size. NEVER store Blobs or object URLs. Rebuild a fresh `Blob` and object URL when needed, and revoke it on unmount.
- A photo counts as saved only after it has been read back from storage and decoded successfully (for example `createImageBitmap` or an `Image` `decode()`). A photo that fails is re-downloaded on the next refresh. Check saved photos again before relying on them offline.
- Download resumably and a few at a time; partial progress is kept; a reload or app update in the middle simply continues later.
- Remove the broken copies left by the old version (whatever keys `f7adce9` wrote) once, on start.

### Access and privacy (keep from the old version, verify each with a test)
Saved only for the signed-in cleaner who is assigned to the facility; keyed by user; deleted at sign-out, on 401 or 403, and when the live guide returns no sections (access removed); expires after 60 days without a refresh; another user on the same phone never sees it. Door codes are in this data: no logging of content, nothing in the service worker cache, nothing in `localStorage`.

### Status line
On the cleaner Profile screen (only for cleaners who have a guide): "Site guide on this phone: N of M photos ready" with the date of the last good save, or "not saved yet: open the app with signal". It reflects the decode-checked count, not the download count.

### Staged rollout (required)
Offline saving and the offline fallback are enabled only for an allowlist of display ids held in one constant: `C0004` and `C0005` in this build. Everyone else keeps today's online behaviour untouched. Widening to `R001` and then to all cleaners will be one-line changes after real-phone tests. The "never a broken icon" tile applies to everyone.

## Out of scope
Supervisor and client offline guides; the guide readiness feature (branch `feature/guide-readiness`, which waits for this); guide wording or content; the database; n8n; PWA install.

## Where to work
New working copy from the live code, not the main folder: `git fetch origin && git worktree add ../mr-brush-app-guide -b feature/hybrid-offline-guide origin/main`. Copy `.env` from the main folder (gitignored; never print or commit it); `npm ci`. One writer per checkout.

## How to check your work (report each separately)
- `npx tsc -b`, `npm test`, `npm run build`, ESLint on changed files.
- Unit tests for the loading decision, the photo fallback chain, bytes round-trip, decode rejection of a corrupt photo, access deletion cases, expiry, allowlist.
- Playwright **WebKit (iPhone profile) and Chromium (Pixel profile)**, mocked network, with real small image fixtures and real IndexedDB: online shows live photos even when a corrupt saved copy exists; offline shows saved photos that actually render (assert `naturalWidth > 0` on every image); a corrupt saved photo shows the tile, not a broken image; slow network falls back after 3 seconds then upgrades; sign-out removes the copy. Desktop WebKit has a known internal error on a fully offline reload: if you hit it, say which checks you could and could not run in WebKit, and do not report an offline pass from Chromium as a WebKit pass.
- Screenshots of the guide online, offline and with one unavailable photo, on both profiles.

## Report back with
Branch and commit hashes, the checks, every file changed, screenshot paths, the storage size of a full saved guide, and anything not verified. Do not merge, push to `main` or create tags. Claude reviews; then Kevin tests on his Pixel (C0004); then a real iPhone test before `R001` is added to the allowlist.
