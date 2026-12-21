import assert from 'node:assert/strict'
import test from 'node:test'
import { alertDestination, eligibleAlerts, type AlertRow } from '../src/lib/alertPopupPolicy.ts'

const now = new Date('2027-01-04T10:00:00Z')
const hoursAgo = (h: number) => new Date(now.getTime() - h * 3_600_000).toISOString()
const row = (id: string, type: string | null, created: string, read = false): AlertRow =>
  ({ id, title: 't', message: 'm', is_read: read, created_at: created, metadata: type ? { type } : {} })

test('only the agreed important types pop up, per role', () => {
  const rows = ['shift_nudge', 'reclean', 'complaint', 'shift_not_started', 'shift_finished', 'shift_unfinished',
    'shift_summary', 'evening', 'payroll', 'complaint_ack'].map((type) => row(type, type, hoursAgo(1)))
  assert.deepEqual(eligibleAlerts(rows, 'cleaner', now).map((r) => r.id).sort(), ['reclean', 'shift_nudge'])
  assert.deepEqual(eligibleAlerts(rows, 'supervisor', now).map((r) => r.id).sort(),
    ['complaint', 'shift_finished', 'shift_not_started', 'shift_unfinished'])
})

test('read rows, empty metadata and legacy JSON-string metadata', () => {
  const legacy = { ...row('a', null, hoursAgo(2)), metadata: '{"type":"reclean"}' }
  assert.equal(eligibleAlerts([row('r', 'reclean', hoursAgo(1), true)], 'cleaner', now).length, 0)
  assert.equal(eligibleAlerts([row('n', null, hoursAgo(1))], 'cleaner', now).length, 0)
  assert.equal(eligibleAlerts([legacy], 'cleaner', now).length, 1)
})

test('freshness: 11 h shows, 13 h and a future time do not; shift alerts need today in London', () => {
  assert.equal(eligibleAlerts([row('a', 'reclean', hoursAgo(11))], 'cleaner', now).length, 1)
  assert.equal(eligibleAlerts([row('a', 'reclean', hoursAgo(13))], 'cleaner', now).length, 0)
  assert.equal(eligibleAlerts([row('a', 'reclean', hoursAgo(-1))], 'cleaner', now).length, 0)
  const late = new Date('2027-01-04T02:00:00Z')
  const yesterdayEvening = new Date('2027-01-03T22:00:00Z').toISOString()
  assert.equal(eligibleAlerts([row('a', 'shift_nudge', yesterdayEvening)], 'cleaner', late).length, 0)
  assert.equal(eligibleAlerts([row('a', 'reclean', yesterdayEvening)], 'cleaner', late).length, 1)
  assert.equal(eligibleAlerts([row('a', 'complaint', yesterdayEvening)], 'supervisor', late).length, 1)
})

test('London date decides "today" in summer time too', () => {
  const summer = new Date('2027-07-10T23:30:00Z') // 00:30 on 11 July in London
  const before = new Date('2027-07-10T22:30:00Z').toISOString() // 23:30 on 10 July in London
  assert.equal(eligibleAlerts([row('a', 'shift_nudge', before)], 'cleaner', summer).length, 0)
})

test('newest first, and destinations are approved links only', () => {
  const rows = [row('old', 'complaint', hoursAgo(5)), row('new', 'complaint', hoursAgo(1))]
  assert.deepEqual(eligibleAlerts(rows, 'supervisor', now).map((r) => r.id), ['new', 'old'])
  assert.equal(alertDestination({ ...row('x', 'reclean', hoursAgo(1)) }, 'cleaner'), '/cleaner/notifications/x')
  assert.equal(alertDestination({ ...row('y', 'complaint', hoursAgo(1)), metadata: { type: 'complaint', url: '/supervisor/issues' } }, 'supervisor'), '/supervisor/issues')
  assert.equal(alertDestination({ ...row('z', 'complaint', hoursAgo(1)), metadata: { type: 'complaint', url: 'https://evil.example' } }, 'supervisor'), '/supervisor/notifications')
})
