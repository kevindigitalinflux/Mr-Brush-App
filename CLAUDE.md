# Mr Brush & Co. — Cleaning Operations App

## What This Is
An internal field operations app for Mr Brush & Co., a commercial cleaning company. The app enables cleaners (field workers), supervisors, and building managers (clients) to manage and verify cleaning jobs in real time. The system is role-based: a user's `display_id` prefix (C = cleaner, S = supervisor, CL = client/building manager) determines which portal they access on login. The app never holds automation logic — it sends events to n8n, which handles all processing, database writes, and notifications.

---

## Tech Stack

| Layer | Default |
|---|---|
| Framework | React 18 with TypeScript |
| Build Tool | Vite (latest) |
| Styling | Tailwind CSS v3 — utility classes only, no custom CSS |
| Routing | React Router v6 |
| Database + Auth | Supabase |
| Hosting | Cloudflare Pages (auto-deploy from GitHub main) |
| Version Control | GitHub |
| Component Reference | 21st.dev |
| AI Dev Environment | Claude Code |
| Automation | n8n (webhook-triggered, self-hosted or cloud) |
| PDF Generation | jsPDF — client-side payslip PDF download |
| Translation | Google Translate API (free tier) |
| Offline Queue | localForage — queues submissions when offline, auto-retries on reconnect |

---

## Project Structure

```
src/
├── components/
│   ├── ImageViewer.tsx              # Full-screen photo/video viewer (portal to document.body)
│   ├── VideoRecorder.tsx            # Live camera recorder — 15s max, no file-picker fallback
│   ├── SignOutConfirmButton.tsx
│   ├── supervisor/
│   │   ├── SupervisorNav.tsx        # Mobile bottom nav (fixed)
│   │   ├── SupervisorDesktopSidebar.tsx
│   │   ├── LanguageSheet.tsx
│   │   ├── schedules/               # Named schedule cards, zones, assignments
│   │   ├── SortableZoneList.tsx     # Drag-handle ordering
│   │   ├── CleanerZoneGroups.tsx    # Collapsible per-cleaner zone blocks
│   │   └── DayOfWeekPicker.tsx
│   └── ui/                          # Base design system components
├── pages/
│   ├── cleaner/                     # All cleaner-side screens — COMPLETE
│   │   ├── Login.tsx
│   │   ├── LanguageSelect.tsx
│   │   ├── Home.tsx
│   │   ├── ZoneList.tsx
│   │   ├── ZoneSubmission.tsx
│   │   ├── NoPhotoNote.tsx
│   │   ├── ShiftCompleted.tsx
│   │   └── ShiftHistory.tsx
│   ├── supervisor/                  # All supervisor-side screens — COMPLETE
│   │   ├── Dashboard.tsx
│   │   ├── Jobs.tsx
│   │   ├── Evidence.tsx
│   │   ├── History.tsx
│   │   ├── Workers.tsx
│   │   ├── CleanerProfile.tsx
│   │   ├── Issues.tsx
│   │   ├── SupervisorNotifications.tsx
│   │   ├── Payslips.tsx
│   │   ├── PayRecords.tsx
│   │   ├── Absence.tsx
│   │   ├── Rates.tsx                # "Manage Facilities" — rates + worker hours
│   │   └── RecurringSchedule.tsx    # Per-facility recurring zone rules + manual WF-16 sync
│   └── client/                      # Client/building-manager portal — COMPLETE
├── supervisor-preview/              # Standalone phone-frame preview (mock data)
│   ├── App.tsx
│   ├── MockAppProvider.tsx
│   └── PreviewShell.tsx
├── hooks/
│   └── useIsDesktop.ts              # Breakpoint hook (≥768px = desktop layout)
├── lib/
│   ├── supabase.ts
│   ├── gsap.ts                      # GSAP + useGSAP re-exports
│   ├── useTranslation.ts
│   ├── i18n/index.ts                # All UI strings — en / es / pt
│   ├── webhooks.ts
│   ├── offlineQueue.ts
│   └── auth.ts
├── context/
│   └── AppContext.tsx               # user, language, active job — global state
└── main.tsx
```

---

## Coding Conventions

- Use **TypeScript strict mode** throughout — no `any`, cast to `unknown` first if needed
- **Components in PascalCase**, utility functions in camelCase
- **Named exports only** — no default exports
- Style exclusively with **Tailwind utility classes** — no custom CSS or inline styles
- Every component must handle **loading, error, and empty states**
- Keep components **under 150 lines** — extract sub-components if needed
- File extensions: `.ts` for logic, `.tsx` for components
- No JSDoc/comment blocks unless the WHY is genuinely non-obvious

---

## Brand & Design System

| Token | Value |
|---|---|
| Primary background | `#F4F4EE` (Soft Ivory) |
| Primary dark | `#1A1C19` (Near Black) |
| Action / highlight | `#B8A77A` (Muted Brass) |
| Success / completed | `#2F4A3D` (Deep Green) |
| Error / alert | `#BA1A1A` (Deep Red) |
| Secondary text | `#737874` (Warm Grey) |
| Card border | `#D0CFCA` |
| Heading font | Poppins (Bold / SemiBold) |
| Body font | Lato (Regular / Light) |
| Border radius (cards) | 12px |
| Border radius (buttons) | 8–12px |
| Button height | 56px (primary), 40–52px (secondary) |
| Mobile horizontal padding | 24px (`px-6`) |
| Content max-width (mobile) | 480px centred |
| Content max-width (desktop forms) | 672px (`max-w-2xl`) |
| Content max-width (desktop lists) | 1280px (`max-w-5xl`) |

Mobile-first. Desktop = same screens with 240px left sidebar (`pl-60`), wider content columns. No dark mode.

---

## Data Architecture (Live Schema)

### Key Tables

**profiles** (extends Supabase auth.users)
- `id` (uuid) — matches auth.uid()
- `display_id` (text) — e.g. `C0002`, `S0001`, `CL0003` (4-digit; `R001` replacement cleaners are 3-digit)
- `role` (text) — `cleaner` | `supervisor` | `client` (NOT `manager` — live constraint, see Role-Based Routing note)
- `full_name` (text), `phone`, `language_preference` (`en`|`es`|`pt`, default `en`)
- `company_id` (uuid → companies)
- `supervisor_id` (uuid → profiles, nullable) — cleaner's assigned supervisor
- `contract_type` (`contracted`|`replacement`, nullable), `contracted_hours`

**facilities**
- `id`, `display_id` (e.g. `F0001`), `name`, `address`, `org_id` (→ client_organisations), `company_id`

**client_organisations** — the client company that owns a facility (e.g. "Journey London Office"); `client_org_members (profile_id, org_id)` links a `client`-role profile to the orgs they can see.

**supervisor_facilities** (added 2026-08-17) — `(profile_id, facility_id)` many-to-many. Controls which facilities show up on a supervisor's Jobs screen. RLS-enabled, admin-managed only (no app-facing write policy yet — assignments are made directly via SQL). Without a row here, a supervisor sees nothing on that screen, even if they have jobs at that facility — see Known Patterns & Gotchas.

**jobs**
- `id`, `supervisor_id`, `facility_id`, `company_id`
- `scheduled_date` (date), `status` (text)

**job_zones**
- `id`, `job_id`, `cleaner_id`, `zone_name`
- `status`: `not_started` | `in_progress` | `completed` | `flagged_no_photo` | `deleted`

**cleaning_logs**
- `id`, `job_id`, `cleaner_id`, `job_zone_id` — **no `company_id` column** (get it via `jobs.company_id` if needed; a supervisor-update query once filtered on `cleaning_logs.company_id` directly and silently errored — see Known Patterns & Gotchas)
- `note`, `note_translated`, `note_language`, `submitted_at`, `created_at`
- `status`: `pending` | `approved` | `needs_attention` | `reclean_requested`

**evidence_files**
- `id`, `cleaning_log_id`, `public_url`, `storage_path`, `file_type` (MIME type, e.g. `image/jpeg` or `video/webm` — used to distinguish video from photo rows in evidence review screens)

**recurring_zone_rules** (added 2026-08-18; since 2026-12-08 grouped by `recurring_schedules`, see Gotchas) — `(id, facility_id, cleaner_id, zone_name, days_of_week int[], notes, active, created_by, created_at)`. A supervisor-authored template; WF-16 turns due rules into real `jobs`/`job_zones` rows each day (or on manual sync). RLS scoped like other supervisor-facing config tables.

**cleaner_facility_hours** (added 2026-08-19) — `(id, cleaner_id, facility_id, company_id, expected_hours, created_at)`, `unique(cleaner_id, facility_id)`. Per-cleaner, per-facility expected shift length — a cleaner's hours can differ by site. WF-6 reads this first when building a pay record, falling back to `profiles.contracted_hours`, then `8.0`.

**feedback_comments**
- `id`, `cleaning_log_id`, `supervisor_id`, `comment`, `status`, `company_id`

**complaints**
- `id`, `facility_id`, `filed_by`, `title`, `description`, `photo_urls[]`
- `status`: `received` | `acknowledged` | `in_progress` | `resolved` (legacy: `open`)
- `supervisor_note`

**notifications**
- `id`, `user_id`, `title`, `message`, `is_read`, `created_at`

**pay_records**
- `id`, `cleaner_id`, `supervisor_id`, `facility_id`, `job_id`, `company_id`, `shift_date`, `role_type` (`cleaner`|`supervisor`), `is_replacement`, `notes`
- `hours_worked`, `hourly_rate`, `gross_pay` (GENERATED column — never pass in INSERT)
- `status`: `draft` | `confirmed` | `paid`
- RLS (added 2026-08-19): supervisor access is scoped by `facility_id` via `supervisor_facilities`, not just `company_id` — a supervisor can no longer see/edit pay records for a facility they aren't assigned to, even within the same company.

**jobs.recurring_job_key** / **job_zones.recurring_assignment_key** (added 2026-08-19) — nullable `text`, plain `UNIQUE` constraints (deliberately *not* partial/conditional indexes — PostgREST's `on_conflict` upsert doesn't reliably target those). WF-16 upserts against these to avoid duplicate job/zone creation on repeated runs.

**payslips**
- `id`, `pay_record_id`, `cleaner_id`, `supervisor_id`, `company_id`
- `pay_period_start/end`, `hours_worked`, `hourly_rate`, `gross_pay`
- `status`: `draft` | `sent` | `acknowledged`

**cleaner_ratings** — supervisor ratings for cleaners (1–5 stars + notes + evidence photos)

> RLS enabled on every table. Queries must always scope to `company_id`, `supervisor_id`, or `user_id` as appropriate.

---

## Critical Query Patterns

### Flat sequential queries (NEVER nested joins on ambiguous FKs)
`cleaning_logs` has FKs to both `jobs` and `job_zones` — nested joins silently return empty arrays. Always query flat and join in JS:
```typescript
// Round 1 — parallel, independent
const [jobsRes, notifRes] = await Promise.all([...])
// Round 2 — depends on IDs from Round 1
const [logsRes] = await Promise.all([
  supabase.from('cleaning_logs').in('job_id', jobIds)...
])
```

### Count queries
```typescript
supabase.from('table').select('*', { count: 'exact', head: true }).eq(...)
// result.count gives the number
```

---

## App Data Flow

```
Cleaner submits zone → evidence_files uploaded to Supabase Storage →
App POSTs to n8n webhook: { cleaner_id, job_id, zone_id, image_urls[], note } →
n8n: inserts cleaning_log, updates job_zone status, sends supervisor notification →
Supervisor reviews in Evidence screen → inserts feedback_comment, updates cleaning_log.status
```

The app must **never** write directly to `cleaning_logs` during initial submission or update `job_zone.status` itself during submission. That is n8n's job.

---

## Role-Based Routing

| ID Prefix | Role | Portal | Status |
|---|---|---|---|
| `C` | Cleaner | `/cleaner/*` | Complete |
| `S` | Supervisor | `/supervisor/*` | Complete |
| `CL` | Client (building manager) | `/client/*` | Complete |
| `A` | Admin (business owner) | `/admin/*` | Planned — future build |

---

## Supervisor Portal — Screen List

| Screen | Route | Status |
|---|---|---|
| Dashboard | `/supervisor/dashboard` | Complete — live data, realtime, bell badge |
| Jobs (facility list + zone builder) | `/supervisor/jobs` | Complete |
| Pending Approvals / Job Evidence | `/supervisor/evidence` + `/supervisor/evidence/:jobId` | Complete — pagination, realtime, retroactive "Mark Shift Complete" banner for unpaid cleaners |
| Job History | `/supervisor/history` | Complete |
| Workers | `/supervisor/workers` | Complete |
| Cleaner Profile + Ratings | `/supervisor/workers/:cleanerId` | Complete |
| Client Issues | `/supervisor/issues` | Complete — realtime, status workflow |
| Notifications | `/supervisor/notifications` | Complete — mark read, complaint link |
| Payslips | `/supervisor/payslips` | Complete — PDF download via jsPDF |
| Pay Records | `/supervisor/pay-records` | Complete — facility-scoped |
| Absence | `/supervisor/absence` | Complete |
| Recurring Schedule | `/supervisor/jobs?action=recurring&facility=:id` | Complete — includes manual "Sync Today's Zones Now" (WF-16) |

Desktop layout: 240px fixed sidebar + main content area. All screens use `useIsDesktop()` to conditionally render sidebar vs bottom nav.

---

## Cleaner Portal — Screen List

| Screen | Route | Status |
|---|---|---|
| Language Select | `/` | Complete |
| Login | `/login` | Complete — display_id prefix routing |
| Home (Job List) | `/cleaner/home` | Complete |
| Zone List | `/cleaner/job/:jobId` | Complete |
| Zone Submission | `/cleaner/job/:jobId/zone/:zoneId` | Complete |
| No Photo Note | `/cleaner/job/:jobId/zone/:zoneId/note` | Complete |
| Shift Completed | `/cleaner/job/:jobId/complete` | Complete |
| Shift History | `/cleaner/history` | Complete |
| Offline Banner | (persistent overlay) | Complete |

---

## Client Portal (Building Manager) — COMPLETE

Route prefix: `/client/*` — role detected from `CL` prefix on login. CL prefix must be checked before C in parseDisplayId. (Internal role value in `profiles.role` is `client`, not `manager` — this doc previously said `manager` throughout; the schema and routes have always used `client`.)

---

## Admin Portal — PLANNED (future build)

For Kevin (business owner) and future business admins. Not building managers — those use the client portal above.

Route prefix: `/admin/*` — role detected from `A` prefix on login (e.g. `A001`).

Scope TBD — likely: cross-company overview, user management, company-wide reporting, system config. Build when operationally needed.

---

## Known Patterns & Gotchas

- **CSS containing block**: Any element with a CSS `transform` (including GSAP animations) becomes the containing block for `position: fixed` children. Never apply transform animations to elements that contain fixed-position descendants (e.g. `SupervisorNav`). Keep `pageRef` on inner content wrappers only.
- **`gross_pay` is GENERATED**: Never include it in INSERT statements on `pay_records`.
- **Legacy complaint status**: Old data may have `status = 'open'` — treat as `'received'` in the UI.
- **UUID validation**: UUIDs must be hex-only (0–9, a–f). Characters like `j`, `z` are invalid and will be rejected by Postgres.
- **Desktop scrollbar pattern**: Use `min-h-screen` + `pl-60` on main content, not `flex h-screen overflow-hidden` + `flex-1 ml-60 overflow-y-auto` (the latter creates a mid-screen trapped scrollbar).
- **CSP `connect-src` must list every external domain the app calls, including `data:`**: any URL `fetch()`-ed from the app that isn't in `connect-src` fails silently in the browser with a generic `TypeError: Failed to fetch` — no console warning that names CSP as the cause unless you check devtools. Forgetting the n8n webhook domain broke all three webhook calls (zone submission, shift completion, reclean ack) with no server-side trace at all (n8n showed zero executions). Forgetting `data:` broke the offline queue's `fetch(dataUrl)` blob conversion the same way, silently, after the n8n domain fix. Whenever a new external call is added anywhere in the app, check `public/_headers` first.
- **Never use a bare `catch {}` on a multi-step async operation**: it collapses genuinely different failures (network/CSP block, RLS denial, bad column reference) into one generic user-facing message, which is exactly what made both bugs above take real investigation instead of a 30-second console check. Always `catch (err) { console.error(...) }` at minimum.
- **`cleaning_logs` has no `company_id` column** — don't filter or scope queries on it directly; go through `jobs.company_id` (RLS policies already do this via a join, so app-side filters usually don't need to duplicate it).
- **Supervisor facility visibility is scoped via `supervisor_facilities`, not `company_id`**: a supervisor with real jobs at a facility still won't see it on the Jobs screen (and RLS will hide the `facilities` row entirely) unless there's a matching `supervisor_facilities` row. This is enforced at both the app-query and RLS level — assign new supervisors to their facilities as part of onboarding them, not as an afterthought.
- **Verify Cloudflare Pages' GitHub integration is actually connected before assuming a push will deploy** — it can silently disconnect (happened 2026-08-17) with no notification; pushes succeed on GitHub's side but nothing builds. Check the Pages project dashboard for a "disconnected from Git" banner if a deploy seems stuck.
- **New `VITE_*` env vars need to be added to Cloudflare Pages' own dashboard, not just `.env`** — `.env` is gitignored and never reaches the deployed build. A webhook helper gated on a new env var that's only local will silently no-op in production with zero error, since `import.meta.env.VITE_X` is just `undefined` there. Hit this 2026-08-19/20 with `VITE_N8N_RECURRING_SYNC_WEBHOOK` — the button looked like it "did nothing," and the fix was two parts: add the var in Cloudflare's dashboard (Workers & Pages → mr-brush-app → Settings → Environment variables) *and* redeploy (env var changes don't apply retroactively to an already-built deployment).
- **A webhook helper that's the direct subject of user-facing success/failure feedback must throw on missing config, not silently no-op** — the existing `postX()` helpers in `lib/webhooks.ts` intentionally no-op when their URL is unset (they're fire-and-forget side effects after some other action already succeeded). `postRecurringSync()` is different: the button's entire purpose *is* that call, so a silent no-op produced a false "Synced!" message. Match the no-op-vs-throw behavior to whether the caller shows the user a direct success/failure state.
- **`Permissions-Policy` in `public/_headers` can silently kill `getUserMedia` app-wide** — it shipped with `camera=(), microphone=()...` from an earlier security pass, before any feature used the camera. Once `VideoRecorder.tsx` needed it, every `getUserMedia` call failed with `NotAllowedError` *before the browser ever showed a permission prompt* — indistinguishable from a real user-denied permission unless you think to check this header. Fixed to `camera=(self)`; microphone stays blocked since video capture is `audio: false`. Check this header first for any future feature needing camera/mic/geolocation/payment.
- **CSP needs an explicit `media-src` directive for any `<video>`/`<audio>` playback** — `img-src` already allowed `blob:` (why photo previews always worked), but there was no `media-src` at all, so it fell back to `default-src 'self'`, which blocks both `blob:` URLs (the in-page recording preview) *and* cross-origin Supabase Storage URLs (the actual uploaded evidence video). Chrome reports a CSP-blocked media source as the generic `MEDIA_ERR_SRC_NOT_SUPPORTED` (error code 4) on the `<video>` element — indistinguishable from a genuinely corrupt/unsupported file unless you check the CSP directly. Fixed: `media-src 'self' blob: https://*.supabase.co https://*.supabase.in;`.
- **`MediaRecorder.start()` with no timeslice can produce a blob Chrome-on-Android's own `<video>` element refuses to play** — even though the exact same bytes decode fine in a native video player outside the page (confirmed by downloading and opening it directly). Symptom is `MEDIA_ERR_SRC_NOT_SUPPORTED` despite a real, non-empty, correctly-typed blob. Recording with an explicit timeslice (`recorder.start(1000)`) instead of relying on the single stop-time chunk fixed it. This took three failed hypotheses to isolate (codecs-qualified Blob type, missing CSP `media-src`) — both were verified-deployed-but-ineffective before landing on this one, which is why the download-and-test-natively step was the decisive piece of evidence.
- **A ref can't be attached to a conditionally-rendered element before that render happens** — `VideoRecorder`'s live preview `<video>` only mounts once `stage === 'live'`, but the code originally set `liveVideoRef.current.srcObject = stream` synchronously *before* calling `setStage('live')`, while the element didn't exist yet. The guard (`if (liveVideoRef.current)`) silently no-op'd rather than erroring, producing a permanently black preview with no error at all. Fix: attach the stream in a `useEffect` keyed on the state that reveals the element, not inline in the async function that fetches the stream.
- **A job showing "Part" in History even with every zone done doesn't mean zones are incomplete — it means WF-6 (shift completion + pay record) never fired.** Until 2026-09-14 that webhook could only be triggered from the live Jobs screen's per-cleaner "Mark Complete" button, scoped to *today's* job only — a supervisor who forgot on the day had no in-app way to recover it, and the cleaner's `pay_records` row silently never got created. Fixed with a completion banner on `/supervisor/evidence/:jobId` — see session update below.
- **`#root` in `src/index.css` must use `align-items: stretch` and `min-height: 100%`, never `center`/`height: 100%`** — `align-items: center` shrinks every flex-child page to its own content width instead of stretching to the viewport (desktop `min-h-screen` layouts affected; mobile's `fixed inset-0` layouts are immune, since fixed positioning ignores the parent's flex alignment entirely). `height: 100%` (fixed, not `min-`) caps `#root`'s own box at exactly one viewport even when a page's actual content is taller — the page still renders fully via normal overflow, but past that boundary the background is no longer reliably painted, showing up as a seam. Confirm any suspected instance of this via DevTools measuring `#root`'s actual box against the page's real content height — a from-scratch CSS repro of the bug description didn't reproduce the height half, so this needs real measurement, not just reasoning about the CSS.
- **Seeding a new `auth.users` row directly via SQL is not enough for password login — two more things are required, both silently missing if you only insert the columns that look load-bearing:**
  1. A matching **`auth.identities`** row (`provider = 'email'`, `provider_id = user_id`, `identity_data` with `sub`/`email`/`email_verified`/`phone_verified`). `email` on that table is a GENERATED column — never include it in an INSERT list, only `identity_data->>'email'`.
  2. The token columns — **`confirmation_token`, `recovery_token`, `email_change_token_new`, `email_change`** — must be empty string `''`, not `NULL` (Postgres's own default when the column is omitted from an INSERT). Every real seeded account has `''` here; `NULL` breaks Supabase Auth's row scan and login fails with a generic "invalid login credentials"/"Incorrect ID or password" that gives no hint which of the two causes it is.

  Both hit in the same 2026-09-27 session creating Cristina Arichavala's account (`C0007`) — the identities fix alone wasn't enough; the token-column fix (found by diffing her full `auth.users` row against a known-working account's) was what actually fixed her login. **When manually seeding an account going forward, copy a working account's full `auth.users` row shape rather than inserting only the columns that seem relevant.**
- **Never build a date-only string with `date.toISOString().slice(0, 10)` / `.split('T')[0]` — always use `src/lib/dateRange.ts` (`todayString()`, `toDateString(d)`, `monthRange('YYYY-MM')`, `currentMonthKey()`).** `toISOString()` converts to UTC first, so in London during BST (late March–late Oct) a local-midnight Date lands on the *previous* day. Found 2026-10-01: the Pay Records month filter computed September's end as `2026-09-29`, so every 30 Sept record (Cristina's first shift) was invisible in the app while sitting correctly in the DB — clearing the month filter revealed it. The same bug was in cleaner Pay, Shift History, Client History, and Client Overview, and "today" was wrong 00:00–01:00 BST in ~15 more places. Calendars differ every year (leap years, which weekday the 31st falls on), so this is guarded three ways: (1) `npm test` runs `monthRange`/`toDateString` over every month of 1990–2100 in 9 timezones (UTC+14 to UTC−8, DST and half-hour zones) and includes a check that the old idiom is genuinely wrong under `Europe/London`, so the test can't silently pass on a machine where TZ switching fails; (2) an ESLint `no-restricted-syntax` rule fails on `.toISOString().slice/split/substring/substr` anywhere in `src/` — if you hit it, use the helpers, don't disable it; (3) run `npm test` before merging any change that touches dates. Note the test script relies on Node ≥ 23.6 native TypeScript type-stripping (Node 24 locally) — it is deliberately NOT wired into `npm run build`, since Cloudflare Pages' build Node version isn't pinned.
- **`pay_records` has `UNIQUE (cleaner_id, job_id)`** — one pay record per cleaner per job. A manual "Log Pay" for a shift WF-6 already created fails with Postgres `23505`; the modal now says so explicitly. If a record "doesn't exist" in the UI, check the month/cleaner filters before assuming WF-6 failed (and remember the SQL editor bypasses RLS, so a row visible there but not in the app can also be an RLS/`supervisor_facilities` issue — compare `facility_id`/`company_id` against the supervisor's).

---

## Language & Translation

- Supported: English (`en`), Spanish (`es`), Portuguese (`pt`)
- All UI strings in `src/lib/i18n/index.ts` — no hardcoded English in components
- `useTranslation()` hook returns the `t(key)` function scoped to the user's language
- Cleaner notes translated to English by n8n (Google Translate API) → stored in `cleaning_logs.note_translated`

---

## AIXD Engineering Rules

### Prompting
- One task per prompt — complete and commit before moving to the next
- Give full context: file path, component name, expected behaviour, screen size if relevant

### Development Loop
1. Focused prompt → Claude Code builds → review the diff → test at localhost → commit

### Git Discipline
- Always start from a clean `git status`
- Commit after every meaningful piece of work
- Commit message format: `feat:`, `fix:`, `refactor:`, `chore:`

### Security (Non-Negotiable)
- Secrets in `.env` only — never in code, chat, or docs
- RLS enabled on every table without exception
- Queries scoped to `auth.uid()` or `company_id` — never return data for other companies
- Never use sequential IDs in URLs for private resources — use UUIDs
- CORS whitelisted to exact domain only in production

---

## Environment Variables

| Variable | Source |
|---|---|
| `VITE_SUPABASE_URL` | Supabase → Project Settings → API |
| `VITE_SUPABASE_ANON_KEY` | Supabase → Project Settings → API |
| `VITE_N8N_WEBHOOK_URL` | n8n → Proof of Cleaning (WF-5) webhook URL |
| `VITE_N8N_SHIFT_COMPLETE_WEBHOOK` | n8n → Shift Completion + Pay Record (WF-6) webhook URL |
| `VITE_N8N_RECLEAN_ACK_WEBHOOK` | n8n → Reclean Acknowledgement (WF-12) webhook URL |
| `VITE_N8N_RECURRING_SYNC_WEBHOOK` | n8n → Recurring Zone Auto-Assignment (WF-16) manual-trigger webhook URL |
| `VITE_GOOGLE_TRANSLATE_API_KEY` | Google Cloud Console → Translate API |

**Every n8n webhook domain must be in `public/_headers`' CSP `connect-src`, and `data:` must be there too** (the offline queue converts saved photos back to blobs via `fetch(dataUrl)`, which needs it). **`media-src` must separately allow `blob:` and the Supabase Storage domains** for video playback (see Known Patterns & Gotchas). **New `VITE_*` vars must also be added directly in Cloudflare Pages' dashboard** — `.env` is gitignored and never reaches the deployed build.

---

## Current Status (as of 2026-08-20 — see session updates below for detail)

**All three portals complete and production-ready:** Cleaner (`/cleaner/*`), Supervisor (`/supervisor/*`), Client (`/client/*`).

**First commercial client — Journey London Office:** Deep clean ran 2026-08-17 (physical only, app not used that day). Rolling contract onboarding is 2026-08-18. Facility `F0003`, org "Journey London Office" created 2026-08-16. Accounts:
- `CL0003` — Karis Reed (building manager)
- `S0003` — Kevin Zamora-Saenz (2nd account, separate from his existing `C0004` cleaner account — supervises Journey remotely)
- `C0006` — Andres Figuereo (cleaner, es)
- `C0007` — Cristina Arichavala (cleaner, en; replaced the original seeded Myriam on 2026-09-27 — see the cleaner-swap session update below)

All four are seeded directly via SQL (`crypt()` + `gen_salt('bf')` on `auth.users`, matching how earlier seed users were created) — there's no in-app account creation flow yet.

**Bugs found and fixed this session (2026-08-16/17), all verified live in production:**
1. CSP `connect-src` didn't include the n8n webhook domain → all three webhook calls (zone submission, shift completion, reclean ack) silently failed client-side with zero server-side trace, surfaced to cleaners as a misleading "check your connection" message from a bare `catch {}`.
2. CSP `connect-src` also needed `data:` → the offline queue's `fetch(dataUrl)` blob conversion was silently blocked the same way, discovered only after fixing #1. Added a real "Upload Failed" state with a Retry button to `ZoneOfflineQueued.tsx` — previously a failed flush spun on "Uploading…" forever with no feedback.
3. Supervisor "not accepted" feedback flow updated `cleaning_logs` filtered on `.eq('company_id', ...)`, but that table has no such column — PostgREST rejected the query. Fixed by dropping the redundant filter (RLS already scopes it via the `jobs` join).
4. Every supervisor could see every company facility (unscoped query) — added `supervisor_facilities` join table + RLS policies, scoped `Jobs.tsx`'s facility list query through it. S0001's 16 pre-existing demo jobs at Downtown Corporate Hub were reassigned to S0002 as part of the same migration (S0001 is a real account reserved for near-term use and needed a clean slate).
5. Cloudflare Pages' GitHub integration had silently disconnected at some point — pushes to `main` weren't deploying at all. Reconnected via the dashboard.

**Rollback tags** left on each commit from this session (`pre-csp-webhook-fix-20260816`, `pre-evidence-status-fix-20260816`, `pre-facility-scoping-20260817`, `pre-offline-queue-fix-20260817`) in case any need reverting.

**Cloudflare hosting:** The app's Pages project (`mr-brush-app`) stays on the kevindigitalinflux@gmail.com account — no full migration to mrbrushandco@gmail.com was needed. **Update 2026-10-01: the app is now also served at `https://app.mrbrushandco.co.uk`** (the old `mr-brush-app.pages.dev` still works and is kept deliberately). Done by adding `app.mrbrushandco.co.uk` as a custom domain on the `mr-brush-app` Pages project (kevindigitalinflux account) plus a proxied CNAME `app` → `mr-brush-app.pages.dev` in the `mrbrushandco.co.uk` zone (mrbrushandco account) — cross-account works. The n8n CORS step from the earlier migration plan was not needed: none of the 8 live webhooks restrict origins (default `*`), confirmed by a preflight from the new origin. Kevin's Cloudflare login has super-admin on the mrbrushandco account. To undo: delete the custom domain on the Pages project and the `app` CNAME.

**n8n automations — all live:**
- WF-5: Proof of Cleaning submission ✓ (updated 2026-08-20 for video evidence)
- WF-6: Shift Completion + Pay Record creation ✓ (updated 2026-08-19 for per-facility hours lookup)
- WF-8: Monthly Payslip Roll-up ✓
- WF-10: Zone Assignment Notification ✓
- WF-11: Evidence Feedback Notification ✓
- WF-12: Reclean Acknowledgement ✓
- WF-15: Weekly Report Compilation ✓
- WF-16: Recurring Zone Auto-Assignment ✓ (since 2026-12-08 calls `recurring_zones_due`; 04:00 UTC schedule + manual webhook)
- WF-A/B/C: WhatsApp absence flows — built, still need Google Sheets → Supabase node swap

**Known plan limitations (free tier — revisit as Journey's usage grows):**
- Supabase PITR backups, leaked password protection — Pro plan only ($25/mo)
- Cloudflare WAF / Rate Limiting — paid add-on (Supabase Auth rate limits cover auth endpoints)
- Watch Supabase Storage usage (Project Settings → Usage) now that real cleaning-verification photos are landing — that's the trigger point for upgrading to Pro

**Key data note — pay_records.status values (live DB constraint):**
`draft` | `confirmed` | `paid` — NOT `approved`.

---

## Session update (2026-08-19) — first live shift, bugs found + fixed, WF-16 built

Journey's rolling contract had its first officially-used shift today. Feedback surfaced four issues, all fixed and merged to `main`:

1. **History screen excluded today's shifts** — `.lt('scheduled_date', today)` on both "My Shifts" and "All Workers" tabs meant a shift completed *today* never showed up, only from the next day onward. Changed to `.lte`.
2. **Pay records had no edit path once logged** — draft records had no edit action at all, and "confirmed" ones were permanently static (an accidental Approve click was unrecoverable). Added an Edit action on drafts and a "Revert to Draft" action on confirmed records; "paid" stays locked since money's already moved.
3. **Rates screen was read-only** ("Contact an administrator to update rates") even though supervisors already had full RLS write access — the restriction was frontend-only. Turned it into "Manage Facilities": rates are now inline-editable, and a new `cleaner_facility_hours` table (per cleaner, per facility) backs a per-worker expected-hours list, since a cleaner's hours can differ by site.
4. **Evidence full-screen viewer showed a cropped, boxed-in image, not true full-screen** — root cause: `ImageViewer` used `position: fixed`, but was rendered as a child of cards with `hover:-translate-y-px` (`Evidence.tsx`'s `evidence-ticket`). A transformed ancestor becomes the containing block for `fixed` descendants — this is the *exact* class of bug already documented above from the SupervisorNav incident. Fixed at the root by rendering `ImageViewer` through a React portal to `document.body`, so no ancestor's transform can ever trap it again, in any of its call sites. Also added a download button (blob-fetch + save, new-tab fallback) since supervisors want to reuse evidence photos for social media.

**Root cause of #2/#3's underlying data problem:** Andres's first Aug 19 pay record auto-generated with 8h/£12.50 defaults (`profiles.contracted_hours` was unset, Journey had zero `facility_rates` rows) and got accidentally approved before anyone could fix it. Corrected directly in the DB as a stopgap (4h/£14.80) alongside the UI fixes.

**n8n — WF-6 updated (live, 2026-08-19):** the pay-record hours lookup now reads `cleaner_facility_hours.expected_hours` first, falling back to `profiles.contracted_hours`, then `8.0` — added a new "Get Cleaner Facility Hours" Supabase node feeding the existing "Build Pay Record" code node. Applied directly via the n8n REST API (`N8N_API_KEY` in `.env`, expires — see comment above the key). Local export refreshed at `n8n/WF-6-shift-completion-pay-record.json`.

**n8n — WF-16 built (NEW, inactive pending test run):** "Recurring Zone Auto-Assignment" — daily 05:00 schedule trigger that turns `recurring_zone_rules` into real `job_zones` each matching day. Built via direct REST API calls (id `24EqOIbqQiQze45K`), no interactive editor testing was possible from this session. **Left inactive deliberately** — recommend an "Execute Workflow" test run in the n8n editor before activating. Low risk either way right now since `recurring_zone_rules` has 0 rows in production (the app UI for supervisors to create rules lives on the still-parked `feature/recurring-zone-assignments` branch, not yet merged) — activating it today would just be a harmless no-op daily until that branch lands. Export at `n8n/WF-16-recurring-zone-auto-assignment.json`. Uses direct PostgREST HTTP Request calls (not the Supabase node) for the job/zone bulk reads and inserts, matching WF-6's `Insert Pay Record` pattern — needed because `job_zones` has real historical duplicate `(job_id, zone_name, cleaner_id)` rows (from the app's own "Duplicate Zone" feature) so a DB unique-constraint-based upsert wasn't safe to add; dedup is done explicitly in a Code node instead.

---

## Session update (2026-08-19/20) — recurring zones shipped, pay records locked to assigned facilities, video evidence built and debugged end-to-end

Continuation of the same day's work above. Three previously-parked/half-built things landed, plus a real multi-fix debugging chain on video evidence.

**1. Recurring zone assignments — merged and live.** The `feature/recurring-zone-assignments` branch (Recurring Schedule screen, `RecurringRuleForm`, `DayOfWeekPicker`) is merged to `main`. WF-16 is now **active** (was deliberately left inactive in the 2026-08-19 note above — its 5am schedule had never actually fired until this). Added a webhook trigger alongside its schedule trigger so a supervisor can materialize today's due zones on demand via a "Sync Today's Zones Now" button on the Recurring Schedule screen — this button is global (fires WF-16 for every due facility company-wide, not just the one you're viewing), styled as a filled Muted Brass CTA distinct from the primary black "Add Recurring Zone +" button. Two real bugs surfaced and got fixed post-merge:
   - The button silently no-op'd in production because its webhook URL env var was never added to Cloudflare Pages' dashboard (see Known Patterns & Gotchas) — also fixed `postRecurringSync()` to throw rather than silently succeed when unconfigured.
   - The button only rendered on desktop — a `replace_all` string-edit meant to add it to both desktop and mobile layouts silently missed the mobile one due to differing surrounding whitespace. Always verify both layouts individually rather than trusting a single find/replace across near-duplicate JSX blocks.

**2. Pay records facility-scoped.** Supervisors could previously see/edit any company's pay record regardless of facility assignment. Scoped `PayRecords.tsx` (list, filters, Log Pay modal's job dropdown) and tightened the `pay_records` RLS policies (select/update/insert) to require a matching `supervisor_facilities` row — verified against live data first (zero orphaned records) before tightening.

**3. Manage Facilities worker-hours UX.** Replaced the "every cleaner listed inline under every facility card" pattern with the existing searchable `CleanerPicker` (imported from `Jobs.tsx`) plus a single hours field for whichever cleaner is selected — avoids an ever-growing list as the roster scales.

**4. Video/photo evidence — merged, WF-5 updated, multiple real bugs fixed.** `feature/multi-photo-video-evidence` (up to 5 photos and/or one 15s live-recorded video per zone) is merged to `main`. WF-5 updated to insert an `evidence_files` row for video the same way it already does for photos (extended the "Build Evidence Items" code node), and fixed a real correctness bug in the process: the "Has Photos?" no-evidence flagging branch only checked `image_urls.length`, which would have wrongly flagged every video-only submission (explicitly allowed by the app — `canSubmit = photos.length > 0 || video !== null`) as having no evidence and falsely alerted the supervisor.

   Getting the recorder actually working end-to-end on a real Android phone took five sequential bugs, each confirmed with real evidence before moving to the next (not guessed) — see the corresponding entries in Known Patterns & Gotchas for the technical detail on each: `Permissions-Policy: camera=()` blocking the permission prompt outright; a `<video>` ref attached before its conditionally-rendered element existed (permanently black live preview); a missing CSP `media-src` directive (blocked both blob: preview and the eventual Supabase-hosted playback); a `MediaRecorder.start()`-with-no-timeslice quirk on Android Chrome that produced a blob no in-page `<video>` element would play despite being valid, non-empty, correctly-typed data (confirmed by downloading and playing it natively before landing on the fix). Two intermediate hypotheses (stripping the Blob's codecs-qualified type, adding CSP media-src) were each verified deployed-and-ineffective via direct evidence before moving on, rather than stacking speculative fixes.

**5. Desktop background didn't fill the viewport — two-part root cause, both in `src/index.css`.** Found on the cleaner Zone Submission desktop screen, but the underlying bug affected every desktop page taller than one viewport, app-wide.
   - **Width:** `#root` had `align-items: center` — flex children center at their intrinsic content width instead of stretching, so every `min-h-screen` desktop layout shrank to roughly its sidebar+content width, revealing `#root`/body's own background past that boundary. Fixed to `align-items: stretch` (the flexbox default).
   - **Height (found after the width fix, on the same screen, via direct DevTools measurement — not guessed):** `#root` also had `height: 100%`, a *fixed* height, so its own box stayed capped at exactly one viewport even when its child's actual content was taller. The child still rendered its full content below that via normal overflow, but past `#root`'s own boundary the background was no longer reliably `#root`'s own painted box — visible as a horizontal seam partway down any page taller than 100vh. Confirmed directly in DevTools (`#root` measured exactly one viewport tall, box stopping precisely at the seam) before fixing — an isolated CSS repro of the naive bug description hadn't reproduced it, so this one needed real measurement, not just reasoning. Fixed by changing `#root` from `height: 100%` to `min-height: 100%` — still fills at least one viewport on short pages (splash, login) but grows to match content on taller ones. `html`/`body` keep `height: 100%` as the base viewport anchor.

   Mobile was never affected by either half of this — every mobile layout uses `fixed inset-0`, which sizes to the viewport directly regardless of the parent's flex alignment or height.

**Rollback tag:** `checkpoint-before-video-evidence` on `main`, pointing at the commit immediately before the video-evidence merge — `git reset --hard checkpoint-before-video-evidence && git push origin main --force` if needed.

**Branch cleanup done:** `feature/recurring-zone-assignments`, `feature/wf16-trigger-facility-scoping-dropdown`, and `feature/multi-photo-video-evidence` — all fully merged into `main`, deleted locally and on GitHub (the recurring/wf16 branches were never pushed remotely to begin with).

**Still pending / not yet done:**
- Stale local n8n JSON exports (`n8n/WF-16-...json` reflects an early v1 design, not the final working version; WF-5 has no local export at all) — only matters if you want them as accurate reference docs, not functionally load-bearing.

---

## Session update (2026-09-14) — retroactive "Mark Shift Complete" on supervisor History/Evidence

The only way to fire WF-6 (shift completion + pay record) was the live Jobs screen's per-cleaner "Mark Complete" button, scoped to *today's* job only. When a supervisor misses that click, the job stays permanently stuck as "Part" in History with zero in-app recovery path — the only prior fix was a direct DB edit. Hit for real this session: Christian Chiliquinga's 10 Sept shift at Journey had all 7/7 zones done and approved, but the supervisor (S0003) never clicked complete that day, so no pay record was ever created.

Added a completion banner to `/supervisor/evidence/:jobId` (reached from any History row) that surfaces for any cleaner on that job who still has no `pay_records` row: zones done, a "Mark Shift Complete" button, and an inline "This will log pay for this shift — confirm?" step before it fires. Wired to the exact same `job_zones` update + `postShiftComplete` (WF-6) webhook call the Jobs screen already uses — no new n8n workflow, no schema changes. New i18n keys added for en/es/pt (`sv_shift_not_logged_title`, `sv_shift_not_logged_body`, `sv_shift_complete_confirm_body/yes/cancel`, `sv_pay_logged`); reused the existing `mark_shift_complete` label for the button itself.

Verified live against Christian's real 10 Sept shift and used to actually fix his missing pay record. Built on `feature/retroactive-shift-complete`, merged to `main` and deployed 2026-09-14.

**Process note:** an unstaged, unread `CLAUDE.md` edit from before this session started was accidentally lost mid-session via `git reset --hard origin/main` (run to move a mistaken direct-to-main commit onto a feature branch, without stashing first). Unrecoverable — no commit, no stash, no editor local history existed for it. If anything about this file reads as missing recent context, that's most likely where it went.

---

## Session update (2026-09-27) — Journey cleaner swap: Christian Chiliquinga -> Cristina Arichavala

Christian Chiliquinga (`C0008`) left Journey London Office; Cristina Arichavala replaces him 1:1 (same role, facility, supervisor, recurring schedule). No in-app account-management flow exists yet, so done directly via SQL against `bstohwxzufebufbybxtd`, same seeding pattern as prior accounts:

- Initially created her as `C0009`, then per Kevin's request re-pointed her to **`C0007`** instead (`c0007@internal.mrbrush.app`; password set separately by Kevin, not recorded here — see project secrets handling) — that ID had belonged to Myriam, a seeded `es`-language cleaner who never actually used the account (verified zero rows across `job_zones`, `cleaning_logs`, `pay_records`, `recurring_zone_rules`, `cleaner_facility_hours` before removing her `profiles`/`auth.users` rows entirely). `C0009` no longer exists.
- Cloned Christian's `company_id`, `supervisor_id` (`S0003`), `contract_type` (`contracted`), `language_preference` (`en`) onto her profile.
- Moved all 9 of Christian's `recurring_zone_rules` rows to her — WF-16 will materialize her jobs from these going forward. He had 0 future/in-progress `job_zones` at the time, so no job reassignment was needed there.
- Copied his 1 `cleaner_facility_hours` row (Journey) to her.
- Banned Christian's `auth.users` row (`banned_until = infinity`) rather than deleting — his historical `cleaning_logs`, `evidence_files`, and `pay_records` (including the 10 Sept fix from the prior session) stay intact and attributed to him for audit/payroll history.

**How to apply:** any future "cleaner leaves, replacement starts" case can follow this same pattern — clone `profiles` shape, move `recurring_zone_rules` + `cleaner_facility_hours`, move only non-completed future `job_zones`, ban (don't delete) the old `auth.users` row unless it's verified to have zero linked data anywhere, as Myriam's did here.

**Status: DONE.** Login for `C0007` confirmed working by Kevin on 2026-09-27, after two follow-up fixes to the account-seeding pattern (see Known Patterns & Gotchas above) — the account-seeding SQL pattern documented elsewhere in this file (`crypt()`/`gen_salt('bf')` on `auth.users` alone) is now known-incomplete; any future manual account creation should also add the `auth.identities` row and the `''`-not-`NULL` token columns from the start.

---

## Session update (2026-10-01) — month-end date bug, n8n timezone audit

**Scope decision:** the app is **UK-only** for now. Europe/London (GMT/BST) is the only timezone that matters; overseas/multi-timezone support is out of scope until expansion actually happens.

**Bug (fixed, merged to `main` 2026-10-01):** Cristina's (`C0007`) first shift, 30 Sept, had a correct `draft` pay record in the DB (WF-6 worked) but it was invisible on Pay Records — the month filter computed September's end as `2026-09-29` (see the `toISOString` gotcha above for the mechanism and the three guards: `npm test`, the ESLint rule, `src/lib/dateRange.ts`). Her manual "Log Pay" attempt then failed on `UNIQUE (cleaner_id, job_id)` with a generic "Could not save". Fixed in Pay Records, cleaner Pay, Shift History, Client History, Client Overview, plus ~15 "today" sites; Log Pay now logs the real error and explains duplicates. Debugging was only possible because Kevin ran diagnostic SQL in the Supabase SQL Editor — **the Supabase MCP in Claude Code has no access to this project** (it's under the client-owned `mrbrushandco` account; every call returns "permission denied"). Ask Kevin to run queries rather than trying to work around it.

**n8n timezone audit (read-only, via the REST API + `N8N_API_KEY`; nothing in n8n was changed):** 11 live workflows. Five use the same `toISOString()` idiom (WF-6, WF-8, WF-14, WF-15, WF-16) but all currently produce correct dates, because **n8n's Code nodes run in UTC while its schedule triggers run on the server's UTC+2 clock** (WF-8's `0 6 1 * *` cron actually fires at 04:00 UTC). Confirmed from real execution output — WF-8 computed `2026-09-01`→`2026-09-30`, WF-15 computed Mon 21→Sun 27 Sept. Left as-is deliberately (UK-only; works today); it would only break if the n8n server's process timezone were ever changed to something ahead of UTC. Local `n8n/*.json` exports are stale for WF-16 (early v1) and WF-5 (predates the video-evidence update) — the live instance is the source of truth.

**Payroll gotchas learned:**
- **WF-8 (monthly payslip roll-up) only counts `confirmed`/`paid` pay records.** A shift still in `draft` when it runs (1st of month, 04:00 UTC) is silently left out of that month's payslip. Approve the month's draft pay records *before* the 1st, or add any late ones to the payslip manually afterwards.
- **Don't re-trigger WF-8 to catch up a single cleaner** — its payslip upsert (`on_conflict=cleaner_id,period_start`) appears to write `status: draft`, which could reset payslips already sent/acknowledged. (Seen in the node's body, not fully confirmed — check before relying on it.)
- **Approving evidence in History ≠ completing the shift.** Pay records are only created by WF-6, triggered by "Mark Shift Complete" (the banner on `/supervisor/evidence/:jobId` or the Jobs-screen button). The banner's `postShiftComplete` call is fire-and-forget (`Evidence.tsx:65`) so a failed webhook still shows "Pay logged" — known, not yet fixed.
- WF-6's rate lookup compares `effective_from` to UTC "today", not the shift date — only matters for a rate created and a shift completed within the same day edge case; left as-is.

**Open:** Cristina's September payslip — her 30 Sept record was still `draft` when WF-8 ran on 1 Oct, so it was excluded. Approve the record, then add her payslip from the Payslips screen.

**Also done this session (2026-10-01):**
- **New subdomain live** — `https://app.mrbrushandco.co.uk` (details under "Cloudflare hosting" above); Kevin tested it and it works. Supabase Auth → URL Configuration was not checked (login is ID + password, so low risk) — if any auth redirect ever misbehaves on the new domain, check there first.
- **Sales/context document** — `docs/MR-BRUSH-APP-SALES-CONTEXT.md`: a detailed, fact-checked description of everything the app does per role, the automations, security, a "what it does NOT do" list, demo script and prospect Q&A, written to be pasted into other AI chats/platforms. Re-check it against the code whenever features change. Section 12 is internal-only — strip it before sharing externally. Notable accuracy points: client-portal screens are English-only; WhatsApp absence flows (WF-A/B/C) and emailed payslips (WF-9) are not live; the app calculates pay but does not make payments.

---

## Session update (2026-11-20) — Journey cover (R001), Journey guide, tutorial video (IN PROGRESS)

Full detail and exact next steps: **`docs/HANDOFF.md`** (read it first). Short version:
- **Cleaner tutorial video: MERGED to `main` and live 2026-11-20** (Loom, Spanish): first-visit Watch/Skip prompt plus a permanent Home card; `profiles.tutorial_seen_at` and `mark_tutorial_seen()` are live; `public/_headers` allows `frame-src https://www.loom.com`. Rollback tag `pre-tutorial-video-20261120`.
- **R001 (Ze Roberto Mejia) covers Journey's in-house cleaner Miryam**: Mon-Fri 7-18 Dec 2026 and 4-15 Jan 2027, 06:30-14:30, 8 paid hours assumed at £14.80/h (client rate answer pending). Zones are numbered in the name in chronological order, with Spanish notes. Cristina's rules are NOT touched (she still does "Helping Myriam", Wed/Thu). R001 does the reception zones only Mon/Tue/Fri. 18 Dec is a separate, later-start set, times pending. APPLIED 2026-11-20: R001 profile/hours/password, 20 jobs (7-18 Dec, 4-15 Jan) and 316 zones created at Journey with Spanish notes; no reception zones for R001 on Wed/Thu (Cristina does them); R001 login tested OK; WF-16 untouched. Details in `docs/HANDOFF.md`.
- **Journey guide (built 2026-11-20/21, branch `feature/journey-guide`, not merged)**: bilingual (EN/ES) site guide for Journey staff at `/cleaner/guide` and `/supervisor/guide`, with a tickable daily task list. Content (incl. door codes) is in table `facility_guide_sections` behind RLS (`can_view_facility_guide`), photos in the private `facility-guide` bucket served by signed URLs; codes are never in the repo, `.env` or the vault. Schema: `docs/sql/2026-11-20-facility-guide.sql`. Details in `docs/HANDOFF.md`.
- **Supabase access**: the plugin connector cannot reach this project. A separate local-scope connector `supabase-mrbrush` was added; Kevin restarted Claude Code and signed in via `/mcp` as mrbrushandco@gmail.com (2026-11-20, "Signed in and connected"). VERIFIED 2026-11-20 from a `mr-brush-app` session: `get_project_url` returned `https://bstohwxzufebufbybxtd.supabase.co` and `list_tables` returned 22 public tables, all with RLS on (read-only calls; nothing changed). The same server was also added to local scope for `C:/Users/kevin` (same URL with `project_ref`; `claude mcp get` shows Connected there). Local scope applies to that exact folder only, not subfolders. VERIFIED 2026-11-20 from a live `C:\Users\kevin` session too (`list_tables` returned the same 22 tables; execute_sql reads and writes worked). If a call fails, Kevin runs SQL in the SQL Editor.
- **Later**: notifications (supervisors and cleaners) and an in-app absence-and-cover flow to replace WF-A/B/C. Decide SMS versus WhatsApp first, then plan with Opus in Fable mode.

---

## Do Not Touch
- Data flow architecture — app sends to n8n, n8n writes to Supabase. No direct `cleaning_logs` writes from the app during submission.
- Role routing logic in `lib/auth.ts` — the C/S/M prefix system is fixed
- RLS policies once set — any change requires a full security review
- Brand colour tokens — exact hex values only

## Update 2026-11-23: Journey guide MERGED and LIVE
feature/journey-guide merged to main (b01cc92, pushed; live bundle verified to contain the guide; rollback tag pre-journey-guide-20261123). 26/26 photos in the private facility-guide bucket, 15 sections seeded. Still to do: phone test; confirm alarm A vs ENT, "change code", big bins location, 06:30 vs 06:45 with the client.

## Update 2026-11-23 (later): Kevin tested the guide on his phone and is happy ("looks amazing"). Guide wording changed live in the database (not in git): alarm steps on all three floors now say press A, or ENT if the keypad shows ENT, and call the Building Manager if unsure (EN and ES). Start time confirmed 06:30 (task list from 06:45 is the client schedule). Still open for the client email: pay rate/8h, handover day, 18 Dec times, meaning of "change code", big bins location. To-do note: vault "Mr Brush & Co/To-do 2026-11-24.md" (kept open for Kevin to send the questions).

## Update 2026-11-24: Kevin sent the client email with the 6 questions (alarm key A vs ENT, paid hours and rate, handover day, 18 Dec times, "change code", big bins). Awaiting the reply; when it arrives, update the guide text in facility_guide_sections (database only) and the R001 pay setup. Next task started: cover automation for absent cleaners (kickoff pending).

## Update 2026-11-25 (cover automation kickoff, Fable mode on): Task = in-app absence-and-cover automation. Decided with Kevin: both cleaners and supervisors report absences; cover candidates = a replacement pool (contacts Kevin will supply; R001 is the first) plus existing cleaners with no clashing shift; you or the supervisor approve before anything is sent (review-before-send); hybrid = SMS with a link to a Mr Brush page where the candidate applies and shares location; ranking by rating, nearest London station, English level (1-5). Planned profile work: phone numbers (cleaners and supervisors, asked on first login), profile photo, facilities shown (permanent or covering), nearest station, English level. WhatsApp NOT needed (Kevin). SMS provider: leaning The SMS Works (4.4p per UK SMS ex VAT, undelivered refunded, JWT REST API /message/send /batch/send, delivery webhooks, no sender ID registration but some restricted terms, Zapier app); Twilio verified at USD 0.056 per UK SMS, number USD 2.50/month. Mr Brush is NOT VAT registered. Decision pending: confirm sender name MrBrush is allowed and look for cheaper UK providers. n8n: keys live in Windows user env vars and ~/.env as N8N_API_KEY (REST/builder) and N8N_MCP_KEY (instance MCP); on 2026-11-25 all stored values returned 401, so Kevin must re-enter the new ones with C:/Users/kevin/.claude/set-n8n-keys.ps1 (hidden prompts, never in chat) then restart Claude Code. User-scope MCP servers registered: n8n-mcp (instance MCP, uses N8N_MCP_KEY) and n8n-builder (czlonkowski n8n-mcp 2.63.2, uses N8N_API_KEY). No app code or live data changed today. Next: run the key script, verify n8n API list, finish provider check, then write the build plan (Opus or Fable review) and stop for review.

## Update 2026-11-25 (later): SMS provider research, read from provider pages: The SMS Works 4.4p ex VAT per UK SMS (3.1p at high volume), undelivered refunded, REST + JWT, /message/send, delivery webhooks, free custom sender ID with a restricted-terms list, BACS min GBP 10, no contract. SendMode 4.3p (1k and 5k packs), 4p at 10k, packs from GBP 43; API only described as enterprise HTTP/SMPP, docs and refunds not verified. BulkSMS: UK standard route 1.45 credits per SMS (economy 1.02), basic-auth API token, REST JSON, webhooks; GBP credit price and sender ID rules not verified. Twilio USD 0.056. Recommendation: The SMS Works; keep the provider behind one n8n sub-workflow so switching later means changing one node. Kevin is not VAT registered. The key script needs powershell -ExecutionPolicy Bypass -File because scripts are disabled on his machine.

## Update 2026-11-25 (n8n connected, SMS provider chosen): Kevin ran set-n8n-keys.ps1 (with -ExecutionPolicy Bypass); Claude then verified from the Windows user variables: n8n REST API key HTTP 200 and instance MCP token HTTP 200. Live active workflows in n8n: WF-5, WF-6, WF-8, WF-10, WF-11, WF-12, WF-13 (complaint resolved), WF-14 (SLA breach alert), WF-15, WF-16, WF-LEAD-NOTIFY. Claude Code must be restarted so n8n-mcp and n8n-builder pick up the new values. DECISION (Kevin): SMS provider = The SMS Works (REST + JWT, webhooks, 4.4p ex VAT, undelivered refunded; Mr Brush not VAT registered). Kevin opens the account and creates the API token himself; nothing is stored in git or the vault. Send via ONE n8n sub-workflow so the provider can be swapped by changing one node. Next: after restart, confirm the n8n MCP connection, test sender name MrBrush, then write the cover-automation build plan (Opus or Fable review) and stop for review.

## Update 2026-11-25 (end of session): Kevin is comparing other SMS providers before committing; The SMS Works stays the working baseline. A paste-ready Gemini research prompt is saved at vault "Mr Brush & Co/SMS provider research prompt (for Gemini).md". Kevin restarted Claude Code and is uploading cover-pool contact details and cleaner/supervisor phone numbers (handle as personal data: store only in the database, never in git or the vault). On resume: (1) check n8n-mcp and n8n-builder connect; (2) bring any Gemini results back and re-verify the top two from their own pages; (3) create the The SMS Works API token via a hidden-prompt script (not in chat); (4) write the cover-automation build plan for Opus or Fable review and stop for Kevin before building.

---

> **2026-12-14 addendum:** Supabase is back on the Free plan (Pro tried 12-14, downgraded the same day). Storage 0.534 GB of 1 GB. No dashboard backups on Free: run the monthly backup script `C:/Users/kevin/.claude/scripts/mrbrush-backup.py` (details in `docs/HANDOFF.md`, newest entry) until the first big contract moves us back to Pro. Guide readiness is live on main (`b490383`, tag `pre-guide-readiness-20261214`); supervisors see it for cleaners switched on for the offline guide (C0004, C0005) and a neutral "not switched on yet" for everyone else.

> **2026-12-15 addendum:** Cleaner contact release is live (`main` `1c852a8`, tag `pre-cleaner-contact-20261214`): a cleaner needs only a valid +44 phone to be "set up" (email optional; supervisors need both), so the notification popup now reaches cleaners; reclean also sends an email copy to cleaners who saved an email (`notification_settings.cleaner_email_mode`: `always`/`fallback`/`off`); the cleaner evening reminder is off (`evening_reminders_enabled = false`). Test mode is still ON (allow-list S0003 and C0004); push and email delivery were proven on a Pixel. Details and the live test: `docs/HANDOFF.md` (newest entry).
>
> **2026-12-15 (evening) addendum, SMS stage 1:** the full Mr Brush logo is now the tab and home-screen icon (`pre-logo-icons-20261215`), the sign-in screen has a phone-matched install card plus a shareable `/install` page (`pre-install-buttons-20261215`), and supervisors can text a cleaner the install link from the cleaner profile (`main` `a5fff78`, tag `pre-sms-stage1-20261215`). SMS runs through the existing notification queue (channel `sms`, kind `install_link`), the edge function `send-notifications` and provider The SMS Works (secret `SMSWORKS_TOKEN`; delivery reports arrive at the public edge function `sms-delivery-report`, protected by a token derived from the notification secret; log table `sms_log` keeps only a hash of the number). Gates: `notification_settings.sms_enabled` (default OFF, daily cap 20) and test mode (allow-list S0003 and C0004). **State at close: SMS is OFF and has never sent a text.** The SMS Works balance is 0, their purchase page says "Purchase not available", and Kevin has asked their customer service for activation and trial credits. When credit arrives: switch `sms_enabled` on, temporarily link C0004 to F0003 in `cleaner_facility_hours` (C0004 belongs to no supervisor's team), press Text install link as S0003, and delete today's failed queue row for C0004 first (a failed attempt uses up the day's dedupe key). Unproven until then: the saved token, the `MrBrush` sender name, per-message `deliveryreporturl`. Known gap: the sender records only `sms_refused`, not the provider's HTTP status or error code, so a refusal cannot be diagnosed from the logs; add the status code (never the body) before relying on SMS. Stages 2 (missed-alert fallback) and 3 (cover offers) are unbuilt. Details: `docs/HANDOFF.md` (newest entry) and `docs/AUTOMATIONS.md`.

> **2026-12-16 addendum, SMS refusal diagnosed (still no text sent):** The SMS Works verified the account and added 50 free credits (balance 50 confirmed through their API). Two live presses as S0003 for C0004 were still refused. The sender now records the provider's HTTP status and numeric error code in the failed queue row (`last_error`, for example `sms_refused_http403_e4033`; never the message body or token), merged to `main` as `ab61e7d` (tag `pre-sms-refusal-code-20261216`, edge function `send-notifications` version 9). Result: **HTTP 403, errorCode 4033**, which is not in the provider's public error list (they list 4031, 4032 and 4034). It happened with the original token and with a freshly generated key and token (a bad token would be 401), and a test text from The SMS Works' own dashboard also failed with "Something's gone wrong". So the account itself is restricted; the cause is not our code, the number, the text or credit. Kevin emailed their support asking what 4033 means and whether the `MrBrush` sender must be approved. Kevin saved the new token as `SMSWORKS_TOKEN` in Supabase; the old key and token are invalid; the Windows variable `SMSWORKS_JWT` Claude used for balance checks is now stale. Whether these tokens expire is unknown: a later 401 means check the token first. **State at close: `sms_enabled` OFF, test mode ON, temporary C0004 link removed, one failed C0004 queue row kept as a record (delete it before any retry because it uses up the day's dedupe key).** Retry steps are as in the 2026-12-15 addendum above once support replies.
>

> **2026-12-17 addendum, SMS works and install guides live:** The SMS 403 / 4033 block was The SMS Works' filter: the Spanish install text contains the word "tu", which matched a protected sender ID or brand name, so their system disabled the account. Their support whitelisted "tu" (Kevin explained it is Spanish for "your"). Retest on 17 Dec: the first real text (Spanish, to C0004) arrived; the queue row is `sent` and `sms_log` shows `delivered`, which proves the saved token, the `MrBrush` sender and the per-message `deliveryreporturl` (no global webhook needed). Guardrails confirmed live: a press for C0005 was refused (test mode) and a second press for C0004 the same day said already sent; neither wrote a queue row. State at close: `sms_enabled` OFF, test mode ON, temporary C0004 link removed, the sent row and one `sms_log` row kept as record. The old retry steps above are now only the recipe for the next live test. Lesson for stages 2 and 3: the provider filters message words against protected brand names, so send every new Spanish or Portuguese message once to Kevin's own phone before relying on it. The install page and sign-in install card are now illustrated, collapsible guides (`main` `c13ad33`, rollback tag `pre-install-steps-20261217`): iPhone has Safari and Chrome sub-sections (Chrome detected by `CriOS/`), Android has the install button route plus a Chrome-menu fallback, all with drawn SVG pictures in en/es/pt (`src/components/install/`). On Android Chrome one tap on the Android button opens the guide and starts Chrome's install pop-up when offered. Briefs and the approved drawings: `docs/briefs/2026-12-17-install-steps-visual.md`, `2026-12-17-install-steps-fixes.md`, `docs/briefs/assets/install-steps/`. Unverified until used: a real iPhone (ask Roberto, R001, to check the Safari and Chrome pictures), the Spanish and Portuguese Android pop-up and menu words (Google's translations, not seen on a real phone), and notifications from a shortcut added through Chrome on iPhone. Repo-wide `npm run lint` has 45 pre-existing errors on `main` (the earlier note of 4 was out of date).
> **2026-12-18 addendum, notifications stage 3 live but OFF, install page fix:** The install page now starts with both phone sections collapsed and a bigger logo (`main` `a5fd2ee`, tag `pre-install-collapsed-20261217`; the old behaviour opened the detected phone and then closed it when Chrome's install offer arrived). Notifications stage 3 (shift times and shift-day alerts) is released: SQL applied 18 Dec (`docs/sql/2026-12-18-notifications-stage3.sql`, rolled-back trial passed with no FAIL), edge function `send-notifications` version 11, app merged as `main` `5ffbdc0` (tag `pre-notifications-stage3-20261218`). **The master switch `notification_settings.shift_alerts_enabled` is OFF, and test mode is ON.** While it is off nothing is queued, the Start my shift card and the supervisor "Started" line do not show, and cleaner Home checks the switch once and then at most every 5 minutes. Each recurring schedule has optional start and end times (London time, no overnight shifts), edited on the schedule screen: Kevin set Cristina's "Part time Wed/Thu" 06:30 to 10:30 and Roberto's "Full time cover" 06:30 to 14:30. Alerts when on: 06:00 summary, cleaner nudge at start, not-started 30 minutes after start, finished when the last zone is done, unfinished 30 minutes after the end. Recipients = supervisors assigned to the facility (`supervisor_facilities`) plus the managers in `notification_settings.extra_recipient_ids` (S0003 today); to restrict to assigned supervisors only as the company scales, empty that list. Push and bell only (no email or SMS). Test mode lets only the allow-list receive anything (a nudge to Cristina is dropped), BUT the Start my shift card is visible to any cleaner with a timed shift once the switch is on: tell the cleaner first. Release lessons: never replace a live database function from an old copy (the 9 Dec stage 3 branch would have switched evening reminders back on and removed `install_link`); build from the newest definition in `docs/sql` and compare live checksums before and after. **State and plan:** Journey's office closed after 18 Dec until 4 Jan 2027. Kevin deleted Roberto's old schedule dates and kept 4 to 15 Jan; Cristina's schedule "Part time Wed/Thu" is PAUSED (inactive) and must be un-paused before 4 Jan or WF-16 will not create her zones. Planned first real run: switch the alerts on the evening of Sun 3 Jan 2027 after telling Roberto and Cristina about the Start my shift button, with test mode still on, then check the queue on Mon 4 Jan (Roberto, 06:30 to 14:30) and Wed 6 Jan (Cristina). Not yet seen live: the finished and unfinished alerts, push on a real phone, the offline Start tap on a real iPhone. Briefs: `docs/briefs/2026-12-17-notifications-stage3-rework.md`, the rolled-back trial `docs/sql/2026-12-18-notifications-stage3-trial.sql` exists only on the local branch `docs/notifications-stage3-trial` (not pushed).
> **Recurring zones gotchas (updated 2026-12-15, guardrails live `8604804`):** WF-16 creates a task only if the key `job_id::zone_name::cleaner_id` does not already exist (`recurring_assignment_key`, ignore-duplicates). (1) Renaming a rule now renames its unstarted tasks and their keys too (trigger `rename_unstarted_recurring_tasks`; only today and later, no cleaning log, only cleaners assigned to that schedule), so rename-then-Sync no longer duplicates. A hand-made task whose name differs from its rule still gets a second copy; the amber note on the Recurring Schedule screen (`recurring_duplicate_check`) flags it. (2) A soft-deleted zone keeps its key and blocks the schedule from creating a same-named task for that day: set `recurring_assignment_key` to null on deleted zones you want regenerated. (3) Roberto (R001) is fully schedule-driven ("Full time cover", 7 to 18 Dec and 4 to 15 Jan); his 20 Nov hand-seeded zones from 16 Dec on were removed. (4) Staff can send themselves a test email (3 per London day); reclean and test emails are sent as "Mr Brush & Co" with the first name.

## Current state (2026-12-08) — read this first; it supersedes "Current Status (as of 2026-08-20)" and every dated update above

Detail and history: `docs/HANDOFF.md` (authoritative, newest at the bottom). Briefs for Codex: `docs/briefs/`. Cover plan: `docs/COVER-AUTOMATION-PLAN.md`. Vault copy of status: `DI Dreamlabs Context Brain/Mr Brush & Co/` (Handoff, Status, Decisions, Log, Backlog).

**How we work:** Kevin directs. Claude architects, writes briefs and reviews; Codex builds in its own git worktree from `origin/main` (never the main folder, which still has the unmerged `feature/guide-readiness` checked out); Kevin carries briefs and reports between them. Every live release gets a pushed rollback tag (`pre-<name>-<date>`) and Kevin's OK. Database changes: SQL in `docs/sql/`, Claude builds a rolled-back trial ending in "TRIAL FINISHED, NOTHING SAVED", Kevin runs trial then apply in the Supabase SQL Editor. Test phone-facing work in Playwright WebKit as well as Chromium (Roberto has an iPhone, Kevin a Pixel).

**Live on `main` (2026-12-08)**
- Cleaners: in-app live camera for photos and video with guided help when the camera is blocked (no photo library); "I can't submit a photo" really sends the reason (zone `flagged_no_photo`, supervisor notified); zones in the supervisor's order; zone titles translated to es/pt once and saved (edge function `translate-titles`, secret `GOOGLE_TRANSLATE_API_KEY`); offline Jobs screens and queue; Journey guide with live photos (online only).
- Supervisors: named recurring schedules with dated or open-ended assignments; collapsible per-cleaner zone blocks with drag-only ordering; cover stage 1 (candidates, commute; no SMS yet); profiles and staff photos.
- All roles: the app checks `/version.json` and updates itself at a safe moment.
- Clients: assigned staff with photos, guide, live status.

**Recurring schedules today:** "Part time Wed/Thu" (C0007, open-ended), "Full time cover" (R001, 7 to 17 Dec and 4 to 15 Jan, no fruit task), "Demo test" (C0005) at two facilities. Each cleaner has their own task list (Kevin: no shared lists). WF-16 runs at 04:00 UTC (04:00 London in winter).

**Open / next**
- Cleaner photos in the supervisor zone blocks are live (main `50a31f9`, tag `pre-cleaner-photos-20261208`). Only the Demo Cleaner has a photo today; others show initials until one is added.
- 9 Dec: check WF-16's 04:00 run (Cristina's 9 zones created, nothing doubled for Roberto): first real creation through `recurring_zones_due`.
- **Supabase plan deadline:** the dashboard shows Storage 1.449 GB against 395 MB of real files (replaced originals probably still counted) and warns of restriction from 12 Dec 2026. Support request sent 7 Dec; if not resolved by **10 Dec, Kevin upgrades to Pro**.
- **Hybrid offline guide merged and live (8 Dec, `629df63`, tag `pre-hybrid-guide-20261208`), offline part ONLY for C0004 and C0005** (constant in `src/lib/guidePolicy.ts`). Live first; saved copy (ArrayBuffer, decode-checked) only offline, on failure or after 3 s; never a broken icon. Kevin's Pixel test passed on 8 Dec (temporary Journey access for C0004 removed afterwards). Next: on Friday 11 Dec if there is time, add R001 to the allowlist and have him read the Profile line (26 of 26 means his iPhone saved and decoded every photo); then everyone. Then guide readiness (branch `feature/guide-readiness`), supervisor notifications; PWA later.
- Cloudflare once failed to publish a push (8 Dec): after a release, confirm the new code is actually in the live bundle; an extra commit retriggers the build.
- **Notifications stage 1 live (9 Dec, `82d9199`, tag `pre-notifications1-20261209`):** staff setup on Home (phone and email required, photo, install, notifications; cleaners with a shift today can defer), installable app, push permission and test (`send-test-notification`, secrets `VAPID_PUBLIC_KEY`/`VAPID_PRIVATE_KEY`; public key in `src/lib/pushPublicKey.ts`; the pair is also in the main folder `.env`). Contact email is `profiles.contact_email`, readable only through RPCs. Real push delivery still to be proven on a phone. Design and stages 2 to 5: `docs/superpowers/specs/2026-12-08-notifications-design.md`. WF-14 SLA alert is switched off.
- **Notifications stage 2 live (9 Dec, merge `e9f891a`, tag `pre-notifications2-20261209`):** queue `notification_queue`, settings `notification_settings` (test mode ON, only S0003 allowed until Kevin lifts it), cron job `notifications-stage2` every minute, Vault secret `NOTIFY_SECRET`, edge function `send-notifications` (no JWT, secret header; deployed through the connector with the `_shared` files). Alerts: complaint filed (database trigger is now the only source; the old `notify_complaint_event('filed')` RPC is a no-op), reclean push (WF-11 still writes the bell row), evening reminder 18:00 London (window to 19:00), payroll reminder Monday of the last week 09:00 (window to 12:00), quiet hours 22:00 to 06:00, email backup for complaints (needs secret `GMAIL_APP_PASSWORD`, not set yet). Triggers never block the real action (they log a warning). Details: `docs/AUTOMATIONS.md`, brief `docs/briefs/2026-12-09-notifications-stage2.md`. A device registration is removed on sign-out, so a phone needs notifications re-enabled after signing back in.
- **Notification prompt live (9 Dec, merge `5c12255`, tag `pre-notification-prompt-20261209`):** cleaner Home and supervisor Dashboard show a popup when this phone is not connected (after contact setup; "Not now" hides it 24 h, a denied permission gets a weekly how-to, iPhone browser tabs get install steps). The connect tap succeeds only after the app reads the registration back from the server; a phone that still holds a browser subscription but lost its server row is repaired silently (`restoreDevicePush`). Fixes found: completed contact details used to bypass any prompt, and a slow service worker could end the tap before the save (4 s timeout, now 12 s with an active-worker shortcut).
- Cover stages 2 and 3 (absence reports, SMS dry runs, sending with test mode); `C0004` is still the only person switched on for cover (restore SQL in HANDOFF, 4 Dec).
- Follow-ups: global Pending Approvals hides flagged no-photo logs; the no-photo notification shows the original-language reason; Roberto's two filming zones of 7 Dec are unrecorded; Journey client has not answered the six questions of 24 Nov.

**Incidents worth remembering (7 Dec, Roberto's first shift, iPhone):** saved guide photos broke on iOS (rolled back); Safari had the camera blocked (fixed with the in-app camera and guidance); a fix looked broken because an open tab ran old code (fixed by the version check). Rules: anything stored on a phone is tested on an iPhone engine; a saved copy never replaces a working live path; never show success for something not saved.

**Gotchas learned**
- `public.profiles` has column-level grants: every new column needs an explicit `GRANT SELECT`.
- `job_zones` has two foreign keys to `profiles`: name the embed `profiles!job_zones_cleaner_id_fkey` or PostgREST returns PGRST201.
- Storage files cannot be deleted with SQL (`protect_objects_delete`); use the Storage API (the purge function does).
- A Storage download first makes an info lookup labelled `object.get_authenticated_info`; restrictive policies must allow that label as well as `storage.object.get_authenticated`.
- TfL's API rejects Python's default User-Agent with 403: send a plain client name. TfL needs coordinates, not hub IDs, for journeys.
- A future job can be pre-created holding only some cleaners' zones, so schedule logic works per cleaner, not per job.
- ESLint reports 4 `react-hooks/set-state-in-effect` errors in `Evidence.tsx` and `EvidenceFeed.tsx` that were already on the live version; do not treat them as regressions.
- iPhone camera: a blocked camera shows a black screen or a no-permission error. Request the camera at the tap, say what the browser prompt is for, and show browser-specific steps when blocked. Test with Playwright WebKit (`npx playwright install webkit`; the Windows build has no camera, so camera work still needs a real iPhone). A git worktree has no `.env`: copy it from the main folder for local builds (gitignored).
- App versions: the app checks `/version.json` (no-store, build id per build) and updates itself at a safe moment for every role (`src/components/AppUpdate.tsx`, policy in `src/lib/appUpdatePolicy.ts`). Any new screen that holds unsent work (typed text, captured media, an upload in progress) must call `holdAppUpdate()` from `src/lib/appUpdateWork.ts` while the work exists, or an update could reload it away. Devices running a pre-2026-12-08 bundle need one online refresh before they auto-update. A no-photo-style fix reached users late on 2026-12-07 because an open tab keeps old code.
- Recurring work (since 2026-12-08): `recurring_schedules` (named, per facility) hold `recurring_zone_rules` (`schedule_id`, own weekdays and order; `cleaner_id` is legacy and unread) and `recurring_schedule_assignments` (person, optional inclusive from/until, no overlap per schedule). The database function `recurring_zones_due(date)` is the only place that decides what is created; WF-16 calls it at 04:00 UTC and on the Sync button, inserts with ignore-duplicates and `sort_order = 0`. Never add zone-creation logic in n8n or the app. Deleting a cleaner account needs their assignments removed first.
- **n8n Supabase node: with two or more filter conditions, "Must Match" defaults to ANY (OR), not ALL.** Set `matchType: allFilters` on every Get Many lookup with 2+ conditions. Found 9 Dec 2026: WF-6's "Get Cleaner Facility Hours" (cleaner AND facility) returned every cleaner's row at the facility, so the first row (Cristina's 4 h) was used for Roberto and his pay records came out at 4 h instead of 8 (fixed live; R001's 7, 8 and 9 Dec records corrected to 8 h). "Get Facility Rates" in WF-6 had the same flaw (fixed). WF-6 is now also protected in code ("Build Pay Record" uses only the row matching this cleaner and facility; "Pick Active Rate" only this facility's cleaner rates), so it no longer depends on the node setting; tested against a real past run's data. WF-15 (weekly report) had the same flaw and got `matchType: allFilters` on both lookups (9 Dec): before, it aggregated every completed job ever and notified whichever profile came first. Its notification now goes to `public.report_managers` (applied 9 Dec; view over `notification_settings.extra_recipient_ids`, service role only), one notification per manager per facility report; verify on the Sunday 13 Dec run. Recipient list:  (view over `notification_settings.extra_recipient_ids`: S0003 now, a second manager later; only those accounts are "managers"). Check any new n8n lookup against its real output, not only that it ran.
- iOS (WebKit) can return broken Blobs from IndexedDB: store bytes (ArrayBuffer) and rebuild the Blob, and never show only the saved copy when a live URL works.
- `evidence-photos` is a public bucket (unguessable paths); consider signed URLs in a later security pass.

**Tools:** `/di-dreamlabs-maintenance-cleaner` (global skill: scans for leftovers, deletes only approved groups to the Recycle Bin). `C:/Users/kevin/.claude/scripts/recompress-evidence.py` (one-off photo shrinker, service key at a hidden prompt, keep for reuse). SMS provider decision: The SMS Works (160 characters, review before send).
> **2026-12-21 addendum, duplicate warning fix live:** the amber "N more tasks than the schedule calls for, check for duplicates" note on the Recurring Schedule screen now stays quiet for a cleaner the schedule does not call for today (dates edited, ended or paused after the tasks were made, or hand-made tasks only). It had fired for Roberto on 18 Dec after Kevin removed his schedule dates (16 finished tasks against 0 due). Database only: `recurring_duplicate_check()` changed in `docs/sql/2026-12-18-duplicate-check-zero-due.sql` (applied 18 Dec after a passing rolled-back trial; `main` `f65a610`; rollback = `create or replace` with the 2026-12-16 definition). Real duplicates where work is due still warn; not yet seen on live data because nobody had scheduled work on the days checked. Re-check on Wed 6 Jan.

> **2026-12-21 addendum, SMS stage 2 (text fallback) and the alert pop-up are live, both switched off or harmless by default:**
> **Role record.** Codex's credits ran out on 21 Dec, so Kevin told Claude "you execute this": Claude (Sonnet 5.5) built stage 2 and the pop-up itself, on Kevin's explicit instruction. Codex has since renewed (Kevin, 21 Dec). Any further change of who builds still needs Kevin's confirmation and a note here. The briefs are `docs/briefs/2026-12-21-sms-stage2-fallback.md` and `docs/briefs/2026-12-21-alert-popup.md`.
> **Stage 2, text fallback for missed supervisor alerts** (`main` `7e9e684`, rollback tag `pre-sms-fallback-20261221`, `git revert -m 1 7e9e684`). SQL `docs/sql/2026-12-21-sms-fallback.sql` (applied by Kevin after a rolled-back trial; its rollback block is at the end of the file). A supervisor or manager gets one short text when a complaint or a shift alert (`shift_not_started`, `shift_finished`, `shift_unfinished`) was missed, meaning there was no working device, the push was refused, or it was sent at least 15 minutes ago and never opened. Texts are queue kind `alert_text` (channel `sms`, dedupe `smsfb:<source id>`), created by the sweeper `enqueue_sms_fallbacks` inside the existing minute tick, and sent by edge function `send-notifications` (live version 13; version 12 had a Portuguese typo, "Abra la app", fixed in 13; previous good version 11). Send-time checks in `prepare_notification`: stale or opened alerts are dropped, supervisors and managers only, test mode, quiet hours, global daily cap (20) and a cap of 5 fallback texts per person per London day. Language comes from `params.language` first, then the recipient's `language_preference`; wording is plain and accent-free in en/es/pt (`supabase/functions/_shared/smsCopy.ts`). Cleaners get no texts: they rely on push, email and the pop-up. Complaints keep their email backup.
> **"Opened" tracking:** `notification_queue.opened_at` is set by the bell-row-read trigger, by RPC `mark_notification_opened(uuid)`, and by tapping a push (`?n=<queue id>` or the service-worker message `MR_BRUSH_NOTIFICATION_OPENED`, handled by `NotificationOpenedTracker`). The pop-up's "Got it" marks the bell row read, which also counts as opened.
> **Switches:** `sms_enabled` and `sms_fallback_enabled` are both OFF; `test_mode` is ON (allow-list S0003 and C0004); `shift_alerts_enabled` is OFF. To turn the fallback on for real later, both SMS switches must be true and Kevin must say so.
> **Controlled live tests, 21 Dec (test mode on, switches on for about a minute each, then off):** two English complaint texts to S0003 at 17:17 UTC (one for a dropped push, one for an unopened push) arrived; Kevin confirmed. A Spanish and a Portuguese complaint text went at 19:29 UTC; the provider reported both delivered and Kevin confirmed both arrived "perfectly". Not yet tested against the provider's brand-word filter: the Spanish and Portuguese texts for the three shift alerts, which can only be sent with shift alerts on and real shift data; send each once to Kevin's own phone before relying on them. The test rows (`livetest-fb-*`, `livetest-lang-*`, the five `alert_text` rows) stay in the queue as a record. Balance on The SMS Works was 49 before these tests.
> **Alert pop-up** (`main` `1364d87`, rollback tag `pre-alert-popup-20261221`, `git revert 1364d87`; app only, no database change). A dark bottom-sheet card in the same style as the "turn on notifications" prompt (shared styles in `src/lib/promptStyles.ts`) appears on cleaner Home and the supervisor Dashboard for unread important bell rows under 12 hours old: cleaners see `shift_nudge` and `reclean`; supervisors see `complaint` and the three shift alerts. Shift alerts show only if created today (London). "Got it" marks the row read; "Open" goes to the alert's page (`notificationLink`). It takes priority over the connect prompt. Files: `src/lib/alertPopupPolicy.ts`, `src/hooks/useImportantAlerts.ts`, `src/components/notifications/AlertPopupDialog.tsx`, wiring in `NotificationHomePrompt.tsx`; tests `tests/alertPopupPolicy.test.ts` and `tests/alertPopup.browser.mjs`. Not verified: a real phone, a real alert arriving while the app is open, and the connect prompt and the pop-up both being due in a browser test (by code only). Escape does not close it; the buttons do.
> **Backlog from Kevin (21 Dec):** include a tap-to-open link in the fallback texts for better use. This needs a design pass first: 160 characters, GSM-7 only, the provider's brand-word filter, and a short link on the app's own domain (`app.mrbrushandco.co.uk`) so no third-party link shortener is needed.
> **Next:** SMS stage 3 (cover offers) starts with a planning conversation and review-before-send. Open gates unchanged: un-pause Cristina's schedule before 4 Jan 2027; on Sun 3 Jan tell Roberto and Cristina about "Start my shift", then switch `shift_alerts_enabled` on with test mode still on; check Mon 4 Jan and Wed 6 Jan.
