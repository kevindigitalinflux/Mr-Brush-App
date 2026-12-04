import { withNetworkTimeout } from './cleanerCache'
import { storedSessionUserId } from './cleanerSession'
import { cleanerCache } from './cleanerWork'
import type { GuideSectionData } from './facilityGuide'
import { verifiedGuideSections, shouldReportGuide, type GuideReportAttempt } from './guideReadiness'
import type { StoredGuide } from './guideStore'
import { canSaveGuide } from './guidePolicy'
import { supabase } from './supabase'

function readAttempt(key: string): GuideReportAttempt | null {
  const raw = localStorage.getItem(key)
  if (!raw) return null
  const value = JSON.parse(raw) as Partial<GuideReportAttempt> | null
  return value && typeof value.hash === 'string' && typeof value.at === 'number'
    ? { hash: value.hash, at: value.at }
    : null
}

function mayReport(userId: string, signal: AbortSignal) {
  return navigator.onLine && !signal.aborted && storedSessionUserId() === userId
}

async function reportFacility(userId: string, facilityId: string, sections: GuideSectionData[], signal: AbortSignal) {
  const contents = new TextEncoder().encode(JSON.stringify(sections))
  const digest = await crypto.subtle.digest('SHA-256', contents)
  const hash = Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('')
  const key = `guide-readiness:${userId}:${facilityId}`

  async function submit() {
    if (!mayReport(userId, signal) || !await cleanerCache.identity(userId)) return
    if (!mayReport(userId, signal)) return
    const at = Date.now()
    if (!shouldReportGuide(readAttempt(key), hash, at)) return
    // Reserve the attempt before making the call, including when the server fails.
    localStorage.setItem(key, JSON.stringify({ hash, at }))
    const { error } = await withNetworkTimeout(async (request) =>
      supabase.rpc('report_guide_saved', { p_facility_id: facilityId }).abortSignal(request), undefined, signal)
    if (error) throw new Error('Guide save report failed')
  }

  if (navigator.locks) await navigator.locks.request(key, submit)
  else await submit()
}

/** Reports a complete guide only after its sections and bytes are verified in local storage. */
export async function reportCompleteGuide(user: { id: string; role: string; display_id: string },
  expected: GuideSectionData[], readChecked: (id: string) => Promise<{ copy: StoredGuide | null }>, signal: AbortSignal) {
  if (!canSaveGuide(user) || !mayReport(user.id, signal)) return
  const sections = verifiedGuideSections(user, expected, (await readChecked(user.id)).copy)
  const sectionsByFacility = new Map<string, GuideSectionData[]>()
  for (const section of sections) {
    const sections = sectionsByFacility.get(section.facility_id) ?? []
    sections.push(section)
    sectionsByFacility.set(section.facility_id, sections)
  }
  for (const [facilityId, sections] of sectionsByFacility) {
    try {
      await reportFacility(user.id, facilityId, sections, signal)
    } catch (error) {
      if (!signal.aborted) console.warn('Could not report the offline guide save.', error instanceof Error ? error.name : 'Unknown error')
    }
  }
}
