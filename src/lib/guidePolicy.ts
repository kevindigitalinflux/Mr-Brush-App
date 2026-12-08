import type { GuideSectionData } from './facilityGuide'

const OFFLINE_GUIDE_IDS = new Set(['C0004', 'C0005'])
export const GUIDE_FALLBACK_MS = 3000
export const GUIDE_MAX_AGE = 60 * 24 * 60 * 60 * 1000

export function canSaveGuide(user: { role: string; display_id: string } | null | undefined) {
  return user?.role === 'cleaner' && OFFLINE_GUIDE_IDS.has(user.display_id)
}

export function guideAccessEnded(status: number, sectionCount?: number) {
  return status === 401 || status === 403 || (status >= 200 && status < 300 && sectionCount === 0)
}

export function guideSource(live: 'waiting' | 'ready' | 'error', online: boolean, waited: boolean, saved: boolean) {
  if (live === 'ready') return 'live'
  if (online && live === 'waiting' && !waited) return 'loading'
  if (saved) return 'saved'
  return online && live === 'waiting' ? 'loading' : 'error'
}

export function guidePhotoSource(live: string | undefined, saved: string | undefined, failed: ReadonlySet<string>) {
  if (live && !failed.has(live)) return live
  if (saved && !failed.has(saved)) return saved
  return undefined
}

export function guidePhotoPaths(sections: GuideSectionData[]) {
  return [...new Set(sections.flatMap(({ facility_id, steps }) =>
    steps.flatMap((step) => (step.photos ?? []).map((name) => `${facility_id}/${name}`))))]
}
