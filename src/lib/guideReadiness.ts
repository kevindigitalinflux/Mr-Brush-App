import { londonTodayString } from './dateRange.ts'
import type { GuideSectionData } from './facilityGuide'
import { canSaveGuide, guidePhotoPaths } from './guidePolicy.ts'
import type { StoredGuide } from './guideStore'

export type GuideReadiness = {
  profile_id: string
  full_name: string | null
  facility_id: string
  facility_name: string
  next_shift_date: string | null
  guide_saved_at: string | null
  guide_updated_at: string
  up_to_date: boolean
  is_starting: boolean
}

export type GuideReportAttempt = { hash: string; at: number }

/** Checks that the current sections and every decoded photo survived local storage. */
export function verifiedGuideSections(user: Parameters<typeof canSaveGuide>[0],
  expected: GuideSectionData[], checked: StoredGuide | null) {
  if (!canSaveGuide(user) || !checked || !expected.length
    || JSON.stringify(checked.sections) !== JSON.stringify(expected)) return []
  return guidePhotoPaths(expected).every((path) => !!checked.photos[path]) ? checked.sections : []
}

/** Allows an immediate report for a changed guide and a daily report otherwise. */
export function shouldReportGuide(previous: GuideReportAttempt | null, hash: string, now: number) {
  return !previous || previous.hash !== hash || now - previous.at >= 24 * 60 * 60 * 1000
}

/** Selects upcoming starters and puts the people needing attention first. */
export function upcomingGuideStarts(rows: GuideReadiness[], today: string) {
  const lastDay = new Date(`${today}T00:00:00Z`)
  lastDay.setUTCDate(lastDay.getUTCDate() + 7)
  const limit = londonTodayString(lastDay)
  return rows
    .filter((row) => row.is_starting && row.next_shift_date && row.next_shift_date >= today && row.next_shift_date <= limit)
    .sort((a, b) => Number(a.up_to_date) - Number(b.up_to_date)
      || (a.next_shift_date ?? '').localeCompare(b.next_shift_date ?? '')
      || (a.full_name ?? '').localeCompare(b.full_name ?? '')
      || a.facility_name.localeCompare(b.facility_name))
}
