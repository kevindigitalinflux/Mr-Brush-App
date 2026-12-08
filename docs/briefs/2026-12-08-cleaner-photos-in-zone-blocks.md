# Build brief: Show each cleaner's profile photo in the supervisor zone blocks

Written 2026-12-08 by Claude for Codex. Kevin: "only thing I would say is to add the cleaner's profile pic next to their name or above it". Small change. Do not merge, tag, run SQL or touch n8n or live data: report back.

## Result
On the supervisor's facility job screen (normal view and reorder view) and in the Shift Builder, each cleaner block header shows the cleaner's round profile photo to the left of the name. A cleaner without a photo shows their initials in the same circle. The Unassigned block shows a neutral placeholder. Header height and the progress text and chevron stay tidy on a 320 px wide phone.

## Facts to read first
- The block header is `src/components/supervisor/CleanerZoneBlock.tsx`, grouped by `src/components/supervisor/CleanerZoneGroups.tsx`.
- Reuse, do not rebuild: `src/components/StaffAvatar.tsx` (`name`, `url`, `size`; initials fallback), `src/lib/staffPhotos.ts` (`readStaffPhotoPath` reads `worker_details.photo_path`; `downloadStaffPhoto` downloads from the private `profile-photos` bucket) and the loading pattern in `src/hooks/useClientTeam.ts` (object URLs held in memory and revoked on unmount). Recurring Schedule cards may reuse the same hook for the assigned person if it is trivial; if not, leave them and say so.

## Requirements
- One shared hook for the supervisor screens: given the cleaner ids on screen, read the photo paths in ONE query (`in` on `profile_id`), download each photo once, cache by id while the screen is open, revoke object URLs on unmount. Do not refetch when blocks open or close or when switching normal and reorder views.
- Never block or delay the zone list for photos: names and zones render immediately, photos appear when ready. A failed read or download shows initials, logs with `console.warn`, and nothing else.
- Keep photos in memory only. Do not store them in IndexedDB or the service worker cache (iOS broke saved Blobs on 2026-12-07).
- Existing permissions decide what a supervisor can read; if a read is refused, report it and do not change policies.
- Alt text empty on the decorative avatar (the name is already written next to it). Brand tokens from `CLAUDE.md`.

## Where to work
New working copy: `git fetch origin && git worktree add ../mr-brush-app-avatars -b feature/cleaner-block-photos origin/main`; copy `.env` from the main folder (never print or commit it); `npm ci`.

## Checks (report each)
`npx tsc -b`, `npm test`, `npm run build`, ESLint on changed files; Playwright iPhone WebKit and Pixel Chromium with mocked network: photo shown, initials fallback, a failed download still shows the list, one query for many cleaners, no refetch on open/close; screenshots of the job screen with three cleaners (one without a photo) on both profiles.

## Report back with
Branch and commit hashes, checks, files changed, screenshot paths, anything not verified. Do not merge, push to `main` or create tags.
