import { withNetworkTimeout, type GuideCopy } from './cleanerCache'
import { storedSessionUserId } from './cleanerSession'
import { cleanerCache } from './cleanerWork'
import type { GuideSectionData } from './facilityGuide'
import { supabase } from './supabase'

export const guideAccessChannel = 'mr-brush-guide-access'
const columns = 'id, facility_id, sort, slug, title, summary, time_label, steps'

type GuideRefresh = {
  controller: AbortController
  sections: Promise<GuideCopy | null>
  complete: Promise<GuideCopy | null>
}
const refreshes = new Map<string, GuideRefresh>()

function checkSession(userId: string, signal: AbortSignal) {
  signal.throwIfAborted()
  if (storedSessionUserId() !== userId) throw new Error('Cleaner session changed')
}

function notifyAccessEnded(userId: string) {
  if (typeof BroadcastChannel === 'undefined') return
  const channel = new BroadcastChannel(guideAccessChannel)
  channel.postMessage(userId)
  channel.close()
}

async function putGuide(userId: string, revision: string, copy: GuideCopy | null) {
  try {
    return await cleanerCache.saveGuide(userId, revision, copy)
  } catch {
    console.warn('Could not save the offline guide.')
    return true // A storage failure should not stop an authorized live view.
  }
}

async function loadSections(userId: string, revision: string, signal: AbortSignal): Promise<GuideCopy | null> {
  checkSession(userId, signal)
  const sameOwner = await cleanerCache.beginGuideRefresh(userId, revision).catch(() => {
    console.warn('Could not open the offline guide store.')
    return true
  })
  if (!sameOwner) throw new Error('Cleaner session changed')
  checkSession(userId, signal)
  const sections = await withNetworkTimeout(async (request) => {
    const { data, error, status } = await supabase.from('facility_guide_sections')
      .select(columns).order('sort').order('id').abortSignal(request)
    if (status === 401 || status === 403) return []
    if (error) throw new Error('Guide request failed')
    return (data ?? []) as GuideSectionData[]
  }, undefined, signal)
  checkSession(userId, signal)
  if (!sections.length) {
    if (await putGuide(userId, revision, null)) notifyAccessEnded(userId)
    return null
  }

  const before = await cleanerCache.guide(userId).catch(() => null)
  const contents = new TextEncoder().encode(JSON.stringify(sections))
  const digest = await crypto.subtle?.digest('SHA-256', contents)
  const hash = digest ? Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('') : revision
  const photos = before?.copy?.hash === hash ? before.copy.photos : {}
  const copy = { sections, hash, photos, savedAt: Date.now() }
  checkSession(userId, signal)
  if (!await putGuide(userId, revision, copy)) throw new Error('Guide refresh was replaced')
  return copy
}

function missingPaths(copy: GuideCopy) {
  const paths = copy.sections.flatMap((section) => section.steps.flatMap((step) =>
    (step.photos ?? []).map((photo) => `${section.facility_id}/${photo}`)))
  return [...new Set(paths)].filter((path) => !copy.photos[path])
}

async function loadPhotos(userId: string, revision: string, copy: GuideCopy | null, signal: AbortSignal) {
  if (!copy) return null
  const paths = missingPaths(copy)
  if (!paths.length) return copy
  checkSession(userId, signal)
  const { data, error } = await withNetworkTimeout(() =>
    supabase.storage.from('facility-guide').createSignedUrls(paths, 3600), undefined, signal)
  if (error) throw new Error('Guide photo signing failed')

  const photos = { ...copy.photos }
  const wanted = new Set(paths)
  let failed = false
  for (const { path, signedUrl } of data ?? []) {
    checkSession(userId, signal)
    if (!navigator.onLine) break
    if (!path || !wanted.delete(path) || !signedUrl) continue
    try {
      photos[path] = await withNetworkTimeout(async (request) => {
        const response = await fetch(signedUrl, { cache: 'no-store', signal: request })
        if (!response.ok) throw new Error('Guide photo request failed')
        return response.blob()
      }, undefined, signal)
    } catch {
      signal.throwIfAborted()
      failed = true
    }
  }
  if (failed || missingPaths({ ...copy, photos }).length) console.warn('Some offline guide photos could not be saved.')
  const complete = { ...copy, photos }
  checkSession(userId, signal)
  return await putGuide(userId, revision, complete) ? complete : null
}

/** Shares the same authorized refresh between Home and the guide while photos download. */
export function refreshCleanerGuide(userId: string, recheck = false): GuideRefresh {
  const running = refreshes.get(userId)
  if (running && !recheck) return running
  running?.controller.abort()

  const controller = new AbortController()
  const revision = crypto.randomUUID?.() ?? `${Date.now()}:${Math.random()}`
  const sections = loadSections(userId, revision, controller.signal)
  const complete = sections.then((copy) => loadPhotos(userId, revision, copy, controller.signal))
    .finally(() => { if (refreshes.get(userId)?.controller === controller) refreshes.delete(userId) })
  void complete.catch(() => {
    if (!controller.signal.aborted) console.warn('Could not finish refreshing the offline guide.')
  })
  const refresh = { controller, sections, complete }
  refreshes.set(userId, refresh)
  return refresh
}

/** Cancels a departing cleaner's background guide refresh. */
export function cancelCleanerGuideRefresh(userId: string) {
  refreshes.get(userId)?.controller.abort()
  refreshes.delete(userId)
}
