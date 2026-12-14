import assert from 'node:assert/strict'
import { test } from 'node:test'
import { londonTodayString } from '../src/lib/dateRange.ts'
import type { StoredGuide } from '../src/lib/guideStore.ts'
import {
  verifiedGuideSections, shouldReportGuide, upcomingGuideStarts, type GuideReadiness,
} from '../src/lib/guideReadiness.ts'

test('only enabled cleaners with all current sections and decoded photos can report', () => {
  const user = { role: 'cleaner', display_id: 'C0004' }
  const photo = { bytes: new ArrayBuffer(1), mime: 'image/jpeg', size: 1 }
  const copy: StoredGuide = {
    savedAt: 0,
    sections: [{
      id: 'fixture-section', facility_id: 'fixture-site', sort: 1, slug: 'fixture',
      title: { en: 'Fixture', es: 'Prueba' }, summary: null, time_label: null,
      steps: [{ t: { en: 'Fixture step', es: 'Paso de prueba' }, photos: ['a.jpg', 'b.jpg'] }],
    }],
    photos: { 'fixture-site/a.jpg': photo },
  }
  // readCheckedGuide omits missing photos and bytes that fail decoding.
  assert.deepEqual(verifiedGuideSections(user, copy.sections, copy), [])
  copy.photos['fixture-site/b.jpg'] = photo
  assert.deepEqual(verifiedGuideSections(user, copy.sections, copy), copy.sections)
  assert.deepEqual(verifiedGuideSections({ ...user, display_id: 'C9998' }, copy.sections, copy), [])
  assert.deepEqual(verifiedGuideSections(user, copy.sections, { ...copy, sections: [] }), [])
  assert.deepEqual(verifiedGuideSections(user, [{ ...copy.sections[0], sort: 2 }], copy), [])
})

test('a changed guide bypasses the 24-hour attempt limit', () => {
  const at = Date.UTC(2026, 11, 5, 18)
  const previous = { hash: 'original', at }
  const nextDay = at + 24 * 60 * 60 * 1000
  assert(shouldReportGuide(null, 'original', at))
  assert.equal(shouldReportGuide(previous, 'original', nextDay - 1), false)
  assert(shouldReportGuide(previous, 'original', nextDay))
  assert(shouldReportGuide(previous, 'changed', at + 1))
})

const row: GuideReadiness = {
  profile_id: 'fixture', full_name: 'Fixture', facility_id: 'site', facility_name: 'Test site',
  next_shift_date: '2026-12-05', guide_saved_at: null, guide_updated_at: '2026-12-03T00:00:00Z',
  up_to_date: false, is_starting: true,
}

test('upcoming starts include both window edges and surface unready starters before ready ones', () => {
  const starts = upcomingGuideStarts([
    { ...row, profile_id: 'ready-today', up_to_date: true },
    { ...row, profile_id: 'later', next_shift_date: '2026-12-13' },
    { ...row, profile_id: 'regular', is_starting: false },
    { ...row, profile_id: 'upcoming', next_shift_date: '2026-12-12' },
    { ...row, profile_id: 'past', next_shift_date: '2026-12-04' },
    { ...row, profile_id: 'unscheduled', next_shift_date: null },
    { ...row, profile_id: 'not-ready-today' },
  ], '2026-12-05')
  assert.deepEqual(starts.map((entry) => entry.profile_id), ['not-ready-today', 'upcoming', 'ready-today'])
  assert.equal(londonTodayString(new Date('2026-07-02T23:15:00Z')), '2026-07-03')
})
