import { formatCalendarDate } from './dateRange.ts'

export type ScheduleAssignment = {
  id: string
  cleaner_id: string
  start_date: string | null
  end_date: string | null
}

export type ScheduleRule = {
  id: string
  zone_name: string
  days_of_week: number[]
  notes: string | null
  active: boolean
}

export type RecurringScheduleData = {
  id: string
  name: string
  active: boolean
  start_time: string | null
  end_time: string | null
  recurring_zone_rules: ScheduleRule[]
  recurring_schedule_assignments: ScheduleAssignment[]
}

/** Mirrors the date-only matching used by recurring_zones_due. */
export function coversDate(assignment: ScheduleAssignment, today: string) {
  return (!assignment.start_date || today >= assignment.start_date)
    && (!assignment.end_date || today <= assignment.end_date)
}

/** Groups a cleaner's periods without merging dates across a coverage gap. */
export function scheduleStatus(schedule: { active: boolean }, assignments: ScheduleAssignment[], today: string) {
  const covering = assignments.filter((assignment) => coversDate(assignment, today))
  const current = covering.length === 1 ? covering[0] : null
  const summary = new Map<string, ScheduleAssignment[]>()
  const ordered = [...assignments].sort((a, b) =>
    (a.start_date ?? '').localeCompare(b.start_date ?? '') || a.id.localeCompare(b.id))
  for (const assignment of ordered) {
    const periods = summary.get(assignment.cleaner_id) ?? []
    periods.push(assignment)
    summary.set(assignment.cleaner_id, periods)
  }
  return { status: !schedule.active ? 'paused' : current ? 'covering' : 'unassigned',
    current, summary } as const
}

/** Formats the inclusive period for an assignment in the chosen language. */
export function formatAssignmentPeriod(assignment: ScheduleAssignment, language: string, t: (key: string) => string) {
  const locale = language === 'en' ? 'en-GB' : language
  const { start_date: from, end_date: until } = assignment
  const date = (value: string) => formatCalendarDate(value, locale, { day: 'numeric', month: 'short', year: 'numeric' })
  if (!from) return until ? t('sv_schedule_until_period').replace('{date}', date(until)) : t('sv_schedule_open_ended')
  if (!until) return t('sv_schedule_from_period').replace('{date}', date(from))
  if (from === until) return date(from)
  const first = from.slice(0, 7) === until.slice(0, 7)
    ? formatCalendarDate(from, locale, { day: 'numeric' }) : date(from)
  return t('sv_schedule_period').replace('{from}', first).replace('{until}', date(until))
}

/** Maps database constraint errors to a supervisor-facing message. */
export function scheduleErrorKey(error: unknown) {
  const code = (error as { code?: string } | null)?.code
  if (code === '23P01') return 'sv_schedule_overlap'
  if (code === 'P1001') return 'sv_schedule_cleaner_company'
  if (code === 'P1002') return 'sv_schedule_invalid_dates'
  return 'sv_schedule_save_error'
}
