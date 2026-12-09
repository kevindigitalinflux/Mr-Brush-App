# Build brief: Pending Approvals grouped by cleaner, in collapsible sections

Written 2026-12-09 by Claude for Codex. Kevin: "for better supervision on the pending approvals screen it should be organized by the cleaners and their sections as collapsible sections, similar to how the manage facility screen is, but respecting the current layout of the cards, so that it's easier to know whose work you're supervising." Codex builds, Claude reviews. Do not merge, tag, run SQL or touch n8n, Supabase or live data: report back and wait.

## Result (what Kevin must see when this works)
On `/supervisor/evidence` (Pending Approvals), the cards are no longer one long mixed list. Each cleaner has their own collapsible block: round photo, name, how many cards are waiting, and how long the oldest has waited. Opening a block shows that cleaner's evidence cards exactly as they look today. With three cleaners waiting, Kevin sees three short headers and opens the one he wants to review. The same grouping applies to `/supervisor/evidence/:jobId` (Job Evidence), which is the same screen.

## The point
Kevin supervises several cleaners at once and wants to review one person's work at a time. The cards themselves (photos, notes, approve and feedback controls, lightbox) must not change. Reviewing must stay fast: no extra taps for someone with a single cleaner.

## Facts to read first (verified 2026-12-09)
- `src/pages/supervisor/Evidence.tsx` (606 lines): `EvidenceTicket` renders one card; `useSupervisorEvidence(jobId, user)` loads `cleaning_logs` (selecting the cleaner's `full_name` and `display_id` through `profiles!cleaning_logs_cleaner_id_fkey`), ordered newest first; without a `jobId` it filters `status = 'pending'`. The screen shows a flat list paged by `Pager` (`PAGE_SIZE = 5`), with `ShiftCompletionCard`s above it on the job view, realtime updates (`supervisor-evidence` channel) and GSAP entrance animations on `.evidence-ticket`.
- Reuse the pattern and components from the facility job screen: `src/components/supervisor/CleanerZoneBlock.tsx` and `CleanerZoneGroups.tsx` (collapsible block, `aria-expanded`, progress in the header, default open only when there is one cleaner, remembered while on the screen), and the photo loader `src/hooks/useSupervisorCleanerPhotos.ts` with `StaffAvatar` (initials when there is no photo). Do not duplicate them: extract a small shared block if the existing one is too specific.
- Cleaner ids: the query does not select `cleaner_id` today; add it so grouping is by id, not by name (two cleaners can share a name).
- `holdAppUpdate()` rules and iPhone/Android testing conventions in `CLAUDE.md` apply.

## What to build
1. Group the loaded logs by cleaner. Header: photo or initials, name, "N waiting" (or "N submissions" on the job view), and the age of the oldest waiting card ("oldest 2 h 10 min", localised en, es, pt). Order the blocks by the OLDEST waiting card first, so the person who has waited longest is at the top. Inside a block keep newest-first, as today.
2. Default: one cleaner means the block starts open; two or more start closed. Remember which blocks were opened while the screen stays mounted, including across realtime refreshes (a new card arriving must not collapse or scroll the supervisor away; it only updates the count).
3. Paging moves inside each block: show 5 cards, then the existing `Pager` for that block when there are more. Reset a block's page only when its own list length changes.
4. Realtime and actions keep working: approving or giving feedback on a card updates the counts, and an emptied block disappears (or shows done) without a jump. Keep the GSAP entrance but not on every re-render.
5. Empty state, loading skeletons (show header-shaped skeletons) and error handling as today; the empty-state texts stay.
6. Flagged "no photo" reports (follow-up Kevin already knows about): since 2026-12-07 a cleaner's "I can't submit a photo" creates a cleaning log with status `needs_attention` and no evidence files, but the global Pending Approvals only loads `status = 'pending'`, so those reports are invisible there. INVESTIGATE FIRST, in the code and in the n8n export under `n8n/` if present, which transitions set `needs_attention` (no-photo flag, supervisor feedback, reclean) and report what you find. Then include in Pending Approvals only the no-photo reports that no supervisor has actioned yet (a log whose zone is `flagged_no_photo` and that has no feedback), shown with the existing card (it already renders a note without photos, as Job Evidence does today). If the data cannot tell actioned from unactioned reliably, say so and do not guess; report instead.
7. All text in `src/lib/i18n` in en, es and pt; brand tokens from `CLAUDE.md`; new components under 150 lines.

## Out of scope
The cards' internals, approval logic and webhooks, the database and n8n, the shift completion cards, the facility Jobs screen.

## Where to work
New working copy: `git fetch origin && git worktree add ../mr-brush-app-approvals -b feature/approvals-by-cleaner origin/main`; copy `.env` from the main folder (gitignored; never print or commit it); `npm ci`.

## Checks (report each separately)
`npx tsc -b`, `npm test`, `npm run build`, ESLint on changed files (the inherited `set-state-in-effect` findings in `Evidence.tsx` and `EvidenceFeed.tsx` are known; report if your change adds any). Unit tests for the grouping, ordering by oldest, age labels and default-open rules. Playwright iPhone WebKit and Pixel Chromium with mocked network and three cleaners: headers, open and close, per-block paging, a realtime arrival that keeps open blocks open, approving a card, one cleaner opening by default, the no-photo report appearing, and the Job Evidence view. Screenshots of the screen with three cleaners (normal, one block open) on both profiles.

## Report back with
Branch and commit hashes, checks, files changed, screenshot paths, your findings for item 6, anything not verified. Do not merge, push to `main` or create tags.
