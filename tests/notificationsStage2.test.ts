import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { notificationLink, notificationMetadata } from '../src/lib/notificationLinks.ts'
import { renderNotification } from '../supabase/functions/send-notifications/copy.ts'
import { runNotificationQueue, validNotifySecret } from '../supabase/functions/send-notifications/sender.ts'
import type { ClaimedNotification, PreparedNotification, PushResult, Sender } from '../supabase/functions/send-notifications/sender.ts'

const migration = readFileSync(new URL('../docs/sql/2026-12-09-notifications-stage2.sql', import.meta.url), 'utf8')

test('appears in the recipient language and keeps complaint titles to 80 Unicode characters', () => {
  for (const [locale, complaint, reclean, evening, payroll] of [
    ['en', 'New complaint', 'Reclean requested', 'Shift tomorrow', 'Payroll reminder'],
    ['es', 'Nueva queja', 'Se pide volver a limpiar', 'Turno mañana', 'Recordatorio de nómina'],
    ['pt', 'Nova reclamação', 'Pedido de nova limpeza', 'Turno amanhã', 'Lembrete de folha de pagamento'],
  ]) {
    const common = { facility: 'Fixture site', title: 'é'.repeat(81), zone: 'Fixture zone' }
    assert.equal(renderNotification('complaint', common, locale).title, complaint + ': ' + 'é'.repeat(80))
    assert.ok(renderNotification('reclean', common, locale).title.startsWith(reclean))
    assert.equal(renderNotification('evening', common, locale).title, evening)
    assert.ok(renderNotification('evening', common, locale).body.includes('Fixture site'))
    assert.equal(renderNotification('payroll', { month: '2027-12', count: 1 }, locale).title, payroll)
  }
  assert.throws(() => renderNotification('payroll', { month: '2027-13', count: 2 }, 'en'))
  assert.equal(renderNotification('complaint', { title: 'Example' }, null).title, 'New complaint: Example')
})

test('rejects missing, malformed and wrong secrets and unsafe bell destinations', () => {
  const secret = 'fixture-' + 'a'.repeat(36)
  assert.equal(validNotifySecret(secret, secret), true)
  for (const input of [null, '', secret.slice(1), secret.replace('a', 'b'), secret + '!', 'é'.repeat(44)]) {
    assert.equal(validNotifySecret(input, secret), false)
  }
  assert.equal(validNotifySecret(secret, null), false)
  assert.equal(notificationLink({ type: 'complaint', url: '/supervisor/issues' }, 'supervisor'), '/supervisor/issues')
  assert.equal(notificationLink({ type: 'complaint', url: '//example.invalid/supervisor/issues' }, 'supervisor'), null)
  assert.equal(notificationLink({ type: 'payroll', url: '/supervisor/pay-records' }, 'cleaner'), null)
  assert.equal(notificationLink({ type: 'evening', url: '/cleaner/home' }, 'cleaner'), '/cleaner/home')
  assert.equal(notificationMetadata('{"type":"reclean"}')?.type, 'reclean')
  assert.equal(notificationMetadata('{"type":'), null)
})

// Independent time oracle. The production quiet rule is SQL and is exercised in Claude's trial.
const clock = new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/London', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
function londonRelease(iso: string) {
  const at = new Date(iso)
  const local = clock.format(at)
  if (local >= '06:00' && local < '22:00') return iso
  at.setUTCSeconds(0, 0)
  do { at.setUTCMinutes(at.getUTCMinutes() + 1) } while (clock.format(at) !== '06:00')
  return at.toISOString()
}

test('London quiet-hour acceptance cases include both 2027 clock changes and exact bounds', () => {
  assert.match(migration, /quiet_start time not null default '22:00'/)
  assert.match(migration, /quiet_end time not null default '06:00'/)
  assert.match(migration, /p_when at time zone 'Europe\/London'/)
  for (const [at, release] of [
    ['2027-01-10T22:00:00.000Z', '2027-01-11T06:00:00.000Z'],
    ['2027-01-11T05:59:59.000Z', '2027-01-11T06:00:00.000Z'],
    ['2027-01-11T06:00:00.000Z', '2027-01-11T06:00:00.000Z'],
    ['2027-03-27T22:00:00.000Z', '2027-03-28T05:00:00.000Z'],
    ['2027-03-28T04:59:59.000Z', '2027-03-28T05:00:00.000Z'],
    ['2027-10-30T21:00:00.000Z', '2027-10-31T06:00:00.000Z'],
    ['2027-10-31T05:59:59.000Z', '2027-10-31T06:00:00.000Z'],
  ]) assert.equal(londonRelease(at), release)
})

test('the last-day ISO-week Monday oracle covers all seven end weekdays', () => {
  assert.match(migration, /date_trunc\('week', month_start \+ interval '1 month' - interval '1 day'\)/)
  const months = [
    [0, 25], [1, 22], [2, 29], [3, 26], [4, 31], [5, 28], [6, 26],
    [7, 30], [8, 27], [9, 25], [10, 29], [11, 27],
  ]
  const weekdays = new Set<number>()
  for (const [month, monday] of months) {
    const date = new Date(Date.UTC(2027, month + 1, 0))
    weekdays.add(date.getUTCDay())
    while (date.getUTCDay() !== 1) date.setUTCDate(date.getUTCDate() - 1)
    assert.equal(date.getUTCDate(), monday)
  }
  assert.equal(weekdays.size, 7)
})

type FixtureItem = PreparedNotification & { valid: boolean; attempts: number; after: number; status: string }

function queueFixture() {
  const rows = new Map<string, FixtureItem>()
  const allowed = new Set(['fixture-owner'])
  const pushes: string[] = []
  const mail: string[] = []
  const bell = new Set<string>()
  let time = 0
  let responses: PushResult[] = ['accepted']
  const email = 'fixture@example.invalid'
  function enqueue(id: string, kind: PreparedNotification['kind'], owner = 'fixture-owner') {
    if (rows.has(id)) return
    rows.set(id, { id, kind, recipient_id: owner, role: kind === 'complaint' ? 'supervisor' : 'cleaner',
      language: 'en', email, url: '/supervisor/issues', params: { facility: 'Fixture', title: 'Fixture', month: '2027-12', count: 1 },
      valid: true, attempts: 0, after: 0, status: allowed.has(owner) ? 'pending' : 'dropped' })
  }
  const sender: Sender = {
    async claim() {
      const claims: ClaimedNotification[] = []
      for (const item of rows.values()) {
        if (item.status !== 'pending' || item.after > time) continue
        item.status = 'sending'
        item.attempts++
        claims.push({ id: item.id, claim_token: String(item.attempts) })
      }
      return claims
    },
    async prepare(claim) {
      const item = rows.get(claim.id)!
      if (!item.valid || !allowed.has(item.recipient_id)) { item.status = 'dropped'; return null }
      return item
    },
    async recordReminder(claim) { bell.add(claim.id) },
    async push(_claim, item) {
      pushes.push(item.id)
      return responses
    },
    async email(item) { mail.push(item.id); return 'accepted' },
    async finish(claim, outcome) {
      const item = rows.get(claim.id)!
      if (outcome.status === 'retry' && item.attempts < 3) {
        item.status = 'pending'
        item.after = time + (item.attempts === 1 ? 60 : 300)
      } else item.status = outcome.status === 'retry' ? 'failed' : outcome.status
    },
  }
  return { rows, allowed, sender, enqueue, pushes, mail, bell,
    advance: (seconds: number) => { time += seconds },
    respond: (result: PushResult[]) => { responses = result } }
}

test('duplicate enqueues and overlapping runs give one accepted send', async () => {
  assert.match(migration, /on conflict \(dedupe_key\) do nothing/)
  assert.match(migration, /for update skip locked/)
  const f = queueFixture()
  f.enqueue('complaint:1:fixture-owner', 'complaint')
  f.enqueue('complaint:1:fixture-owner', 'complaint')
  await Promise.all([runNotificationQueue(f.sender), runNotificationQueue(f.sender)])
  assert.deepEqual(f.pushes, ['complaint:1:fixture-owner'])
  assert.equal(f.rows.values().next().value?.status, 'sent')
  assert.deepEqual(f.mail, [])
})

test('held events which are no longer true or allowed do not reach the fake provider', async () => {
  for (const reason of ['complaint_withdrawn', 'reclean_no_longer_requested', 'no_shift_tomorrow', 'no_drafts_remaining', 'test_mode']) {
    assert.ok(migration.includes(reason))
  }
  const f = queueFixture()
  for (const kind of ['complaint', 'reclean', 'evening', 'payroll'] as const) {
    f.enqueue(kind, kind)
    f.rows.get(kind)!.valid = false
  }
  f.enqueue('other-staff', 'complaint', 'other-owner')
  f.enqueue('former-allowed', 'complaint')
  f.allowed.clear()
  await runNotificationQueue(f.sender)
  assert.deepEqual(f.pushes, [])
  assert.deepEqual(f.mail, [])
  assert.ok([...f.rows.values()].every((row) => row.status === 'dropped'))
})

test('push refusal stays unsent, explicit transient failure retries twice, and a bell is written once', async () => {
  assert.match(migration, /when 1 then interval '1 minute' else interval '5 minutes'/)
  assert.match(migration, /interval '15 minutes'/)
  const f = queueFixture()
  f.enqueue('payroll', 'payroll')
  f.respond(['retry'])
  await runNotificationQueue(f.sender)
  f.advance(59)
  await runNotificationQueue(f.sender)
  assert.equal(f.pushes.length, 1)
  f.advance(1)
  await runNotificationQueue(f.sender)
  f.advance(299)
  await runNotificationQueue(f.sender)
  assert.equal(f.pushes.length, 2)
  f.advance(1)
  await runNotificationQueue(f.sender)
  assert.equal(f.pushes.length, 3)
  assert.equal(f.rows.get('payroll')?.status, 'failed')
  assert.equal(f.bell.size, 1)
  f.advance(3600)
  await runNotificationQueue(f.sender)
  assert.equal(f.pushes.length, 3)
  assert.deepEqual(f.mail, [])
})

test('only an urgent alert with no current working device falls back to email', async () => {
  const f = queueFixture()
  f.respond(['gone'])
  f.enqueue('complaint', 'complaint')
  f.enqueue('evening', 'evening')
  await runNotificationQueue(f.sender)
  assert.deepEqual(f.mail, ['complaint'])
  assert.equal(f.rows.get('complaint')?.status, 'sent')
  assert.equal(f.rows.get('evening')?.status, 'dropped')
  f.respond(['accepted', 'retry'])
  f.enqueue('partial', 'complaint')
  await runNotificationQueue(f.sender)
  assert.equal(f.rows.get('partial')?.status, 'sent')
  assert.deepEqual(f.mail, ['complaint'])
})
