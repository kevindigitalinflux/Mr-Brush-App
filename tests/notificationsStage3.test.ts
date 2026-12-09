import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { notificationLink } from '../src/lib/notificationLinks.ts'
import { canStartShift, londonShiftTime, validScheduleTimes } from '../src/lib/shiftTiming.ts'
import { renderNotification } from '../supabase/functions/send-notifications/copy.ts'
import { runNotificationQueue, type PreparedNotification, type Sender } from '../supabase/functions/send-notifications/sender.ts'
import { shiftKinds, type ShiftKind } from '../supabase/functions/send-notifications/shiftCopy.ts'

const migration = readFileSync(new URL('../docs/sql/2026-12-10-notifications-stage3.sql', import.meta.url), 'utf8')
const fixtureShift = { start_at: '2027-03-28T05:30:00Z', end_at: '2027-03-28T13:30:00Z' }
const person = { cleaner: 'Fixture Cleaner', facility: 'Fixture Site', start: '06:30', end: '14:30', total: 9, remaining: 2 }
const params = { ...person, shifts: [person] }

test('the Start window is inclusive and uses elapsed hours across the clocks change', () => {
  for (const [iso, expected] of [
    ['2027-03-28T04:29:59Z', false], ['2027-03-28T04:30:00Z', true],
    ['2027-03-28T04:29:00Z', false], ['2027-03-28T04:31:00Z', true],
    ['2027-03-28T15:30:00Z', true], ['2027-03-28T15:30:00.001Z', false],
  ] as const) assert.equal(canStartShift(fixtureShift, Date.parse(iso)), expected)
  assert.equal(londonShiftTime(fixtureShift.start_at), '06:30')
  assert.equal(londonShiftTime('2027-10-31T06:30:00Z'), '06:30')
  assert.match(migration, /p_reported_at <= at_time and allowed @> p_reported_at/)
  assert.match(migration, /p_shift_date <> today/)
  assert.match(migration, /on conflict \(cleaner_id, schedule_id, shift_date\) do nothing/)
})

test('validates same-day times in five-minute steps and allows clearing both', () => {
  for (const [start, end, expected] of [
    ['', '', true], ['06:30', '', false], ['', '14:30', false], ['06:30', '14:30', true],
    ['06:31', '14:30', false], ['06:30', '06:30', false], ['22:00', '02:00', false], ['22:00', '24:00', false],
  ] as const) assert.equal(validScheduleTimes(start, end), expected)
})

test('alert timing and stale conditions are declared in SQL, using the same shift authority', () => {
  for (const [kind, window] of [
    ['shift_summary', /time '06:00'[\s\S]*?time '06:30'/],
    ['shift_nudge', /p_start and p_when <= p_start \+ interval '15 minutes'/],
    ['shift_not_started', /'30 minutes'.*'90 minutes'/],
    ['shift_unfinished', /'30 minutes'.*'120 minutes'/],
    ['shift_finished', /true/],
  ] as const) {
    const expression = migration.match(new RegExp(`when '${kind}' then ([\\s\\S]+?)(?=when '|else false)`))?.[1]
    assert.match(expression ?? '', window)
  }
  for (const marker of ['public.recurring_zones_due(p_date)', 'shift_cancelled_or_out_of_scope',
    'no_shifts_in_scope', 'shift_already_started', 'shift_not_done', 'all_zones_done', 'test_mode',
    'p.has_submission', "new.status in ('completed', 'flagged_no_photo')",
    'r.recipient_id = p_recipient', 'p.company_id = p_company', 'settings.quiet_start, settings.quiet_end']) {
    assert(migration.includes(marker), marker)
  }
  assert.match(migration, /'shift_result', s.schedule_id, s.cleaner_id, p_date, r.recipient_id/)
  assert.match(migration, /when event.kind = 'shift_unfinished' then 'shift_result'/)
  assert.match(migration, /notification_queue.kind = 'shift_unfinished' and not notification_queue.bell_written/)
  assert.match(migration, /select s.cleaner_id, s.facility_id, s.start_at from timed s\s+union/)
  assert.match(migration, /bool_or\(j.status <> 'cancelled' and z.status <> 'deleted'\)/)
})

test('renders each shift kind, timed evening sites and safe links in all three languages', () => {
  for (const [locale, summary, nudge, late, finished, unfinished] of [
    ['en', 'Today’s shifts', 'Time to start your shift', 'Shift not started', 'Shift ready for review', 'Zones still open'],
    ['es', 'Turnos de hoy', 'Es hora de empezar tu turno', 'Turno sin empezar', 'Turno listo para revisar', 'Zonas pendientes'],
    ['pt', 'Turnos de hoje', 'Está na hora de iniciar o turno', 'Turno por iniciar', 'Turno pronto para revisão', 'Zonas por concluir'],
  ]) {
    assert.deepEqual(shiftKinds.map((kind) => renderNotification(kind, params, locale).title),
      [summary, nudge, late, finished, unfinished])
    assert.match(renderNotification('shift_summary', params, locale).body, /Fixture Cleaner 06:30.*14:30, Fixture Site/)
    assert.match(renderNotification('shift_finished', params, locale).body, /9/)
    assert.match(renderNotification('shift_unfinished', params, locale).body, /2.*9/)
    assert.match(renderNotification('evening', { sites: [person, { facility: 'Other Site' }] }, locale).body,
      /Fixture Site.*06:30, Other Site/)
  }
  for (const kind of shiftKinds) {
    const role = kind === 'shift_nudge' ? 'cleaner' : 'supervisor'
    const url = role === 'cleaner' ? '/cleaner/home' : '/supervisor/jobs'
    assert.equal(notificationLink({ type: kind, url }, role), url)
    assert.equal(notificationLink({ type: kind, url }, role === 'cleaner' ? 'supervisor' : 'cleaner'), null)
    assert.equal(notificationLink({ type: kind, url: '//example.invalid' + url }, role), null)
  }
})

type Row = { item: PreparedNotification; stale: boolean; status: string }
function fakeQueue() {
  const rows = new Map<string, Row>()
  const bells = new Set<string>()
  const accepted: string[] = []
  return {
    add(key: string, kind: ShiftKind, stale = false) {
      if (rows.has(key)) return
      const role = kind === 'shift_nudge' ? 'cleaner' : 'supervisor'
      rows.set(key, { item: { id: key, kind, role, params, language: 'es', email: null,
        recipient_id: 'fixture', url: role === 'cleaner' ? '/cleaner/home' : '/supervisor/jobs' }, stale, status: 'pending' })
    },
    bells, accepted, rows,
    sender: {
      async claim() {
        const claims = []
        for (const [id, row] of rows) {
          if (row.status !== 'pending') continue
          row.status = 'sending'
          claims.push({ id, claim_token: id })
        }
        return claims
      },
      async prepare({ id }) {
        const row = rows.get(id)!
        if (row.stale) {
          row.status = 'dropped'
          return null
        }
        return row.item
      },
      async recordReminder({ id }, copy) {
        assert.equal(copy.title, renderNotification(rows.get(id)!.item.kind, params, 'es').title)
        bells.add(id)
      },
      async push(_claim, item) { accepted.push(item.id); return ['accepted'] },
      async email() { assert.fail('Shift alerts do not use email') },
      async finish({ id }, { status }) { rows.get(id)!.status = status },
    } satisfies Sender,
  }
}

test('each kind reaches a fake provider and bell once across conflicting enqueues and claims', async () => {
  const queue = fakeQueue()
  for (const kind of shiftKinds) {
    queue.add(kind, kind)
    queue.add(kind, kind)
  }
  await Promise.all([runNotificationQueue(queue.sender), runNotificationQueue(queue.sender)])
  assert.deepEqual(queue.accepted, shiftKinds)
  assert.deepEqual([...queue.bells], shiftKinds)
  for (const row of queue.rows.values()) assert.equal(row.status, 'sent')
})

test('send-time cancellations, starts, submissions, no zones and test mode prevent delivery', async () => {
  const queue = fakeQueue()
  queue.add('summary-no-assignment', 'shift_summary', true)
  queue.add('nudge-cancelled', 'shift_nudge', true)
  queue.add('start-tapped', 'shift_not_started', true)
  queue.add('photo-submitted', 'shift_not_started', true)
  queue.add('out-of-scope-supervisor', 'shift_not_started', true)
  queue.add('finish-zone-reopened', 'shift_finished', true)
  queue.add('open-zones-finished', 'shift_unfinished', true)
  queue.add('test-mode-denied', 'shift_nudge', true)
  await runNotificationQueue(queue.sender)
  assert.deepEqual(queue.accepted, [])
  assert.equal(queue.bells.size, 0)
  assert([...queue.rows.values()].every((row) => row.status === 'dropped'))
})
