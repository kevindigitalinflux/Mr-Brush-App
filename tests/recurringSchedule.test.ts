import assert from 'node:assert/strict'
import test from 'node:test'
import { londonTodayString } from '../src/lib/dateRange.ts'
import { coversDate, formatAssignmentPeriod, scheduleErrorKey, scheduleStatus, type ScheduleAssignment } from '../src/lib/recurringSchedule.ts'

function assignment(id: string, start_date: string | null, end_date: string | null): ScheduleAssignment {
  return { id, cleaner_id: 'worker-a', start_date, end_date }
}
const active = { active: true }
const first = assignment('first', '2026-12-07', '2026-12-17')
const second = assignment('second', '2027-01-04', '2027-01-15')

test('coverage includes both boundary days and leaves a real gap between assignments', () => {
  const cases = [
    ['2026-12-06', null], ['2026-12-07', first], ['2026-12-17', first], ['2026-12-18', null],
    ['2027-01-03', null], ['2027-01-04', second], ['2027-01-15', second], ['2027-01-16', null],
  ] as const
  for (const [today, current] of cases) {
    const value = scheduleStatus(active, [second, first], today)
    assert.equal(value.status, current ? 'covering' : 'unassigned')
    assert.equal(value.current, current)
    assert.deepEqual(value.summary.get('worker-a'), [first, second])
  }
})

test('a null date is open, including an assignment with no dates', () => {
  assert(coversDate(assignment('all', null, null), '2026-12-08'))
  assert(coversDate(assignment('until', null, '2026-12-08'), '2026-12-08'))
  assert(!coversDate(assignment('until', null, '2026-12-07'), '2026-12-08'))
  assert(coversDate(assignment('from', '2026-12-08', null), '2026-12-08'))
  assert(!coversDate(assignment('from', '2026-12-09', null), '2026-12-08'))
})

test('paused schedules and missing or ambiguous assignments never report active coverage', () => {
  assert.equal(scheduleStatus({ active: false }, [first], '2026-12-07').status, 'paused')
  assert.equal(scheduleStatus(active, [], '2026-12-07').status, 'unassigned')
  assert.equal(scheduleStatus(active, [first, assignment('duplicate', null, null)], '2026-12-07').status, 'unassigned')
})

test('formats a dated period and open bounds without a timezone shift', () => {
  const words: Record<string, string> = {
    sv_schedule_period: '{from} to {until}', sv_schedule_open_ended: 'open-ended',
    sv_schedule_from_period: 'from {date}', sv_schedule_until_period: 'until {date}',
  }
  const t = (key: string) => words[key]
  assert.equal(formatAssignmentPeriod(first, 'en', t), '7 to 17 Dec 2026')
  assert.equal(formatAssignmentPeriod(assignment('all', null, null), 'en', t), 'open-ended')
  assert.equal(formatAssignmentPeriod(assignment('from', '2026-12-08', null), 'en', t), 'from 8 Dec 2026')
  assert.equal(formatAssignmentPeriod(assignment('until', null, '2026-12-08'), 'en', t), 'until 8 Dec 2026')
})

test('London today rolls over during British Summer Time before UTC', () => {
  assert.equal(londonTodayString(new Date('2026-07-10T23:30:00Z')), '2026-07-11')
  assert.equal(londonTodayString(new Date('2026-12-07T23:30:00Z')), '2026-12-07')
})

test('maps overlap and cleaner mismatch into distinct error messages', () => {
  assert.equal(scheduleErrorKey({ code: '23P01' }), 'sv_schedule_overlap')
  assert.equal(scheduleErrorKey({ code: 'P1001' }), 'sv_schedule_cleaner_company')
  assert.equal(scheduleErrorKey({ code: 'P1002' }), 'sv_schedule_invalid_dates')
  assert.equal(scheduleErrorKey({ code: '42501' }), 'sv_schedule_save_error')
})
