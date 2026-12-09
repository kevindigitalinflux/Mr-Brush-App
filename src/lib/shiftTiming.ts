export type ShiftTiming = { start_at: string; end_at: string }
export type ShiftStart = { started_at: string; reported_at: string | null }
export type TodayShift = ShiftTiming & {
  schedule_id: string
  facility_name: string
  shift_date: string
  started_at: string | null
  reported_at: string | null
  can_start: boolean
}

/** The server checks this same inclusive window on every new tap. */
export function canStartShift(shift: ShiftTiming, now: number) {
  return now >= Date.parse(shift.start_at) - 60 * 60_000 && now <= Date.parse(shift.end_at) + 120 * 60_000
}

/** Wall-clock time in London regardless of the device time zone. */
export function londonShiftTime(value: string) {
  return new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/London', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
    .format(new Date(value))
}

/** Both schedule times may be cleared, otherwise require a valid five-minute pair. */
export function validScheduleTimes(start: string, end: string) {
  const time = /^(?:[01]\d|2[0-3]):[0-5][05]$/
  return (!start && !end) || (time.test(start) && time.test(end) && end > start)
}
