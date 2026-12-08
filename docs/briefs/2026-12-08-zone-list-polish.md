# Build brief: Tidy the supervisor zone lists (matching buttons, drag only, collapsible cleaner blocks)

Written 2026-12-08 by Claude for Codex, from Kevin's own phone test of the new screens. Codex builds, Claude reviews. Do not merge, tag, run SQL or touch n8n or live data: report back and wait for Kevin.

## Result (what Kevin must see when this works)
On his phone, as a supervisor, on a facility's job screen: the "Recurring Schedule" and "Reorder zones" buttons are the same height and sit neatly together; every cleaner's zones are in their own block that opens and closes, in both the normal view and the reorder view; to reorder he presses the drag handle and drags, with no Up or Down arrows anywhere. With five cleaners on one day the screen stays short and scannable.

## The point (what would make this correct and still wrong)
Kevin: "we need collapsible blocks every time it shows the cleaner and their zones... it will get overwhelming once we have multiple cleaners on the same day", and "we shouldn't have the up and down buttons as it will confuse users, just the icon showing it's drag and drop". Reordering already works well (his words), so do not change how saving works, only how it looks and what you drag within. Each cleaner has their own tasks (decided): a zone is never dragged from one cleaner to another.

## Facts to read first (verified 2026-12-08)
- `src/pages/supervisor/Jobs.tsx`: the facility job view. About line 1328 the "Recurring Schedule" button uses `h-9` (36px) while the reorder toggle at about line 1337 uses `min-h-10` (40px). `CleanerGroupSection` (about line 1038) renders each cleaner's zones with Mark Complete and related controls; it is not collapsible. When `reordering` is on (about line 1370) the groups are replaced by one flat `SortableZoneList` with the cleaner name as a detail line. The Shift Builder (about line 657) also uses `SortableZoneList` with a remove button.
- `src/components/supervisor/SortableZoneList.tsx`: drag handle plus Up and Down buttons (lines 35 to 42), optional remove and actions; touch sensor with a 150 ms delay; keyboard sensor; `useAppUpdateWork` while saving or dragging. `src/components/supervisor/schedules/ScheduleZones.tsx` uses the same component, so removing the arrows changes the schedule screen too (intended).
- Order is saved job-wide with the database function `supervisor_reorder_job_zones(p_job_id, p_expected_zone_ids, p_zone_ids)`: `p_expected_zone_ids` must be ALL non-deleted zones of the job in current order, and `p_zone_ids` the same ids in the new order. So reordering inside one cleaner's block means: keep the full job list, and permute only that cleaner's zones within the positions those zones already occupy. Other cleaners' zones must not move. Unit-test this pure function.

## What to build
1. Buttons: make "Recurring Schedule" and the reorder toggle the same height (use the 40px size), same border, radius, font and spacing, side by side in one row that wraps cleanly on a narrow phone. Check the other pairs on the facility job view and the schedule screen for the same mismatch and fix what you find; list it in the report.
2. Remove the Up and Down buttons from `SortableZoneList` everywhere. Keep the drag handle (clear grip icon, at least 40px), touch and keyboard dragging, the saving and error messages, remove and actions. Update the hint text (en, es, pt) so it says to press and drag the handle. Remove unused strings.
3. Collapsible cleaner blocks:
   - One block per cleaner (unassigned zones in their own block). Header: cleaner name, number of zones and progress (for example "6 of 9 done"), a chevron; the whole header is a real button with `aria-expanded`. Reuse the existing Mark Complete and status controls inside the block, or in the header if they are needed while closed; do not lose any action that exists today.
   - Default: if there is one cleaner, open; with two or more, all closed. Remember what the supervisor opened while they stay on the screen (including switching between normal and reorder view).
   - Reorder view uses the same blocks; drag works within a block only.
   - The Shift Builder zone list gets the same blocks if it can show more than one cleaner; if it cannot, say so.
4. Apply the same block pattern to the job's Evidence screen (`/supervisor/evidence/:jobId`) if it lists zones or evidence per cleaner; if its layout makes that unsuitable, do not force it: describe what it shows in the report and leave it. List any other supervisor or client screen that shows several cleaners with their zones, without changing it.
5. Brand tokens from `CLAUDE.md`, mobile first, strings in en/es/pt, components under 150 lines where you create new ones (put the block in its own component).

## Out of scope
The database, n8n, saving logic, the schedule data model, the cleaner app, the hybrid offline guide.

## Where to work
New working copy from the live code: `git fetch origin && git worktree add ../mr-brush-app-polish -b feature/zone-list-polish origin/main`. Copy `.env` from the main folder (gitignored; never print or commit it) and run `npm ci` there. One writer per checkout.

## How to check your work (report each separately)
- `npx tsc -b`, `npm test`, `npm run build`, ESLint on changed files (the known inherited findings are not yours).
- Unit tests for the within-cleaner reorder function (first, middle and last positions, two interleaved cleaners, unassigned).
- Playwright iPhone WebKit and Pixel Chromium with mocked network and at least three cleaners: blocks open and close; touch drag inside a block saves the right full-job id list and leaves other cleaners' order unchanged; a rejected save rolls back; keyboard drag on desktop; no Up or Down buttons remain; the two buttons measure the same height. Update or replace existing tests that clicked the arrows.
- Take screenshots of the facility job view (normal and reorder, three cleaners) on both phone profiles and give their paths in the report.

## Report back with
Branch and commit hashes, the checks, every file changed, the screenshot paths, what you found for items 1, 3 (Shift Builder) and 4, and anything not verified. Do not merge, push to `main` or create tags.
