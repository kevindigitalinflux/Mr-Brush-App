# Recurring Schedules redesign: named schedules, assignments with optional dates

Written 2026-12-08 by Claude with Kevin (design discussion, same day). Status: awaiting Kevin's approval. Nothing is built.

## Intent and why
Supervisors cannot see or edit Roberto's tasks on the Recurring Schedule screen, cannot group tasks by who does them, cannot move a cover from one person to the next without editing every task, and cannot reorder tasks. Today the screen is a flat list of single zones: each rule has one zone name, one person, some weekdays and a note (`recurring_zone_rules`). Roberto has no rules at all: his 299 upcoming zones (19 jobs from 2026-12-08) were created directly as dated jobs, so they never repeat and cannot be edited there. Kevin wants named schedules such as "Part time Wed/Thu" (Cristina) and "Full time cover" (Roberto), shown as collapsible groups, with the person assigned to the group, optionally between two dates, and a schedule that runs only when someone is assigned.

## Goals
1. A supervisor sees every schedule of a facility as a collapsible group with its zones, its current assignee and whether it runs today.
2. A schedule has any number of assignments: person, optional from-date, optional until-date (both inclusive). Open-ended assignment and dated assignment are both supported. Roberto's cover is one schedule with two assignments (7 to 17 Dec, 4 to 15 Jan); between them it is unassigned and creates nothing.
3. A schedule with no assignment covering today creates no zones. A paused schedule creates no zones.
4. Zones inside a schedule keep their own weekdays (Roberto's reception zones run Mon/Tue/Fri only) and can be reordered by drag or Up/Down; that order becomes the order cleaners see.
5. The daily 05:00 job (WF-16) and the manual "Sync Today's Zones Now" button keep working, create exactly the same zones as before for Cristina, and create Roberto's zones without doubling the ones that already exist.

## Non-goals
Changes to the cleaner app; notifications; payroll or pay records; one-off holiday exceptions or skip-a-day; schedules spanning several facilities; automatically moving zones that already exist when an assignment changes; the hybrid offline guide; the PWA.

## Anti-goals (technically works but is wrong)
Zones created for an unassigned or paused schedule. Roberto's days doubled on 9 Dec because rule names differ from the existing zone names. Cristina's Wed/Thu stopping tomorrow. A supervisor seeing another facility's schedules. WF-16 failing silently at 05:00.

## Approaches considered
- A. One person per schedule, dates on the schedule: simple, but a cover that returns later (Roberto 7 to 17 Dec and 4 to 15 Jan) needs hand edits and keeps no history.
- B. Keep flat rules and add a name and dates to each rule: cheapest, but assigning someone edits every row and groups drift apart. Rejected.
- C (chosen by Kevin): schedules plus assignments. Handles open-ended and dated cover, automatic gaps, history of who covered when, and a safe place to put the order.

## Data model (Postgres, RLS on everything, in `docs/sql/`)
- `recurring_schedules`: `id`, `company_id`, `facility_id`, `name` (1 to 80 chars), `active` (default true), `sort_order`, `created_by`, `created_at`.
- `recurring_schedule_assignments`: `id`, `schedule_id` (cascade), `cleaner_id` (a cleaner of the same company), `start_date` null, `end_date` null (inclusive; `end_date >= start_date`), `created_by`, `created_at`. No two assignments of the same schedule may overlap on dates (null start = from the beginning, null end = no end). Preferred: an exclusion constraint on `(schedule_id, daterange(coalesce(start_date,'-infinity'), coalesce(end_date,'infinity'), '[]'))`, which needs `btree_gist` (available on this project, not installed). If the builder prefers, enforce in the save function instead; either way the database must reject an overlap.
- `recurring_zone_rules`: add `schedule_id` (not null after backfill, cascade). `cleaner_id` becomes nullable and is no longer read by anything (keep the column for rollback; drop in a later cleanup). `days_of_week`, `notes`, `active`, `sort_order` stay and are used as today.
- RLS and grants: mirror the existing rule policies (supervisor select/insert/update/delete) but scope to the supervisor's facilities through `supervisor_facilities`, as pay records already do; add explicit column `GRANT SELECT` where the table uses column grants; new write paths that touch several rows (reorder, assign) go through `security invoker` functions like `supervisor_reorder_job_zones`.

## The rule that decides what is created (one place, in the database)
A function `recurring_zones_due(p_date date)` (callable by `service_role` only, `security definer`, empty `search_path`) returns one row per zone to create on that date: facility, company, supervisor (the schedule's `created_by`), zone name, notes, the covering cleaner, and an ordering key. A zone is due when: the schedule is active; the rule is active; the weekday of `p_date` is in `days_of_week`; and exactly one assignment of the schedule covers `p_date`. Rows are ordered by schedule `sort_order`, schedule `created_at`, rule `sort_order`, rule `created_at`, zone name. The manual sync and the 05:00 run both call it.

## WF-16 after the change (Claude edits n8n; backup exists)
`Get Active Rules` and `Compute Due Rules` are replaced by one HTTP call to `recurring_zones_due` with today's London date (compute it with `Intl.DateTimeFormat` for `Europe/London`; n8n code nodes run in UTC). The job upsert (`recurring_job_key = facility::date`) and zone upsert (`ignore-duplicates` on `recurring_assignment_key = job::zone_name::cleaner`) stay exactly as they are. Zones are inserted in the returned order with `sort_order = 0` so the database trigger appends them in that order; stop sending positive rule order numbers (they would collide with zones already in the job). Existing zones and manual order are never overwritten.

## Migration and cutover (Claude drafts and trials; Kevin applies, as for other SQL)
1. Create the tables, function and policies. Backfill: Cristina's 9 rules become schedule "Part time Wed/Thu" with one open-ended assignment to C0007. The Demo Cleaner's 4 rules become schedule "Demo test" with an open-ended assignment to C0005 (same behaviour as today; Kevin can unassign it).
2. Roberto: create schedule "Full time cover" with rules built from his existing zones using EXACTLY the same zone names and the weekdays they already run, ordered by the number prefix in the name, and two assignments to R001: 2026-12-07 to 2026-12-17 and 2027-01-04 to 2027-01-15. 18 Dec (a separate later-start set, client times still pending) stays as the one-off zones already created and is deliberately outside the first assignment, so it is not doubled. Existing zones already carry `recurring_assignment_key = job::name::cleaner` and jobs carry `facility::date`, so matching names mean WF-16's ignore-duplicates will skip them.
3. Switch WF-16 in the same sitting, never near 05:00. Until it is switched the old WF-16 still reads `rules.cleaner_id`, so the Roberto rules must carry `cleaner_id = R001` during the transition. Rollback: restore the saved WF-16 JSON; the old columns are untouched.
4. Verify on the next real run: executions, zones created for Cristina on a Wed/Thu, none doubled for Roberto, `sort_order` appended in schedule order.

## The screen (supervisor, per facility, mobile first; same entry point as today)
Each schedule is a collapsible card. Header: name (editable), assignee and dates summary ("Cristina · open-ended", "Roberto · 7 to 17 Dec, 4 to 15 Jan", "Unassigned"), a status chip ("Covering today", "Not running today: no one assigned", "Paused"), pause toggle. Open: its zones (name, weekdays, notes, drag handle and Up/Down, edit, delete), "Add zone" (the current rule form without the person field), then its assignments (list with dates, "Assign someone" with person picker and optional from and until dates, "End now", delete). Rejected overlaps show a plain message. "Add schedule" creates an empty one. Cards start collapsed except those running today. Keep the "Sync Today's Zones Now" button and its note. All texts in en, es and pt; loading, error and empty states; each component under 150 lines; the iPhone and Pixel profiles tested in Playwright WebKit and Chromium.

## Constraints
RLS on every table; no secrets in the app; the app never writes `cleaning_logs` or zone status (unchanged); unsent edits on this screen register with `holdAppUpdate()`; schedule names and zone names are free text, so any translation uses the existing company-scoped title translation (cleaners already see translated titles).

## Calls Claude made (Kevin, please check)
Demo schedule keeps today's behaviour. 18 Dec stays one-off. End dates are inclusive. The first Roberto assignment ends 17 Dec. A schedule belongs to one facility. Overlapping assignments are rejected, not merged. Changing an assignee never touches zones already created.

## Left to the builder
Exact SQL and policy text, component split, the save functions, test fixtures, the SQL trial scenarios (Claude will write the final trial), and the visual detail within the brand tokens in `CLAUDE.md`.

## Risks and how the design answers them
Doubled zones: identical names and keys, plus a rolled-back trial that counts what `recurring_zones_due` would create for the next 14 days and compares with existing zones. Silent failure at 05:00: switch and verify in one sitting, alert path unchanged. A crowded phone screen: collapsed cards, one expanded at a time on small screens if needed.
