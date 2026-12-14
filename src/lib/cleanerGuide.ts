import { withNetworkTimeout } from './cleanerCache'
import { storedSessionUserId } from './cleanerSession'
import { cleanerGuideStore } from './cleanerGuideStorage'
import { GuideAccessError, readGuidePhotoUrls, readGuideSections } from './facilityGuide'
import { eachGuidePhoto, readGuidePhotoBytes, verifyGuidePhoto } from './guidePhotoBytes'
import { guideAccessEnded, guidePhotoPaths } from './guidePolicy'
import { reportCompleteGuide } from './reportGuideSaved'
import type { StoredGuide } from './guideStore'

const accessChannel = 'mr-brush-guide-access'
const accessEvents = new EventTarget()
const refreshes = new Map<string, ReturnType<typeof startRefresh>>()

function assertSession(id: string, signal: AbortSignal) {
  signal.throwIfAborted()
  if (storedSessionUserId() !== id) throw new Error('Guide session changed')
}

export function observeGuideRevocation(id: string, revoke: () => void) {
  const listener = (event: Event) => {
    if ((event as CustomEvent<string>).detail === id) revoke()
  }
  const channel = typeof BroadcastChannel === 'undefined' ? null : new BroadcastChannel(accessChannel)
  channel?.addEventListener('message', (event) => {
    if (event.data !== id) return
    cancelGuideRefresh(id)
    revoke()
  })
  accessEvents.addEventListener('revoke', listener)
  return () => {
    channel?.close()
    accessEvents.removeEventListener('revoke', listener)
  }
}

async function revokeGuide(id: string) {
  // Queue the deletion before notifying listeners or allowing another refresh.
  const deletion = cleanerGuideStore.revoke(id)
  cancelGuideRefresh(id)
  accessEvents.dispatchEvent(new CustomEvent('revoke', { detail: id }))
  if (typeof BroadcastChannel !== 'undefined') {
    const channel = new BroadcastChannel(accessChannel)
    channel.postMessage(id)
    channel.close()
  }
  try {
    await deletion
  } catch {
    console.warn('Could not remove the offline guide.')
  }
}

export async function readCheckedGuide(id: string) {
  const saved = await cleanerGuideStore.read(id)
  if (!saved.copy) return saved
  const copy = saved.copy
  const photos: StoredGuide['photos'] = {}
  await eachGuidePhoto(Object.entries(copy.photos), async ([path, photo]) => {
    if (await verifyGuidePhoto(photo)) photos[path] = photo
  })
  return { ...saved, copy: { ...copy, photos } }
}

async function saveGuidePhotos(id: string, revision: string, copy: StoredGuide,
  urls: Record<string, string>, signal: AbortSignal) {
  await eachGuidePhoto(guidePhotoPaths(copy.sections), async (path) => {
    assertSession(id, signal)
    const url = urls[path]
    if (!url || !navigator.onLine) return
    if (await verifyGuidePhoto(copy.photos[path]) || !navigator.onLine) return
    try {
      const response = await withNetworkTimeout((request) => fetch(url, { cache: 'no-store', signal: request }), 12000, signal)
      if (guideAccessEnded(response.status)) {
        await revokeGuide(id)
        return
      }
      if (!response.ok) throw new Error('Photo request failed')
      const photo = await readGuidePhotoBytes(response)
      if (!await verifyGuidePhoto(photo)) throw new Error('Downloaded guide photo could not be decoded')
      assertSession(id, signal)
      const stored = await cleanerGuideStore.savePhoto(id, revision, path, photo)
      if (stored && !await verifyGuidePhoto(stored)) {
        await cleanerGuideStore.removePhoto(id, revision, path)
        console.warn('A guide photo did not decode after saving.')
      }
    } catch {
      if (!signal.aborted) console.warn('A guide photo could not be saved.')
    }
  })
}

type GuideUser = { id: string; role: string; display_id: string }

function startRefresh(id: string, user: GuideUser | null) {
  const controller = new AbortController()
  const { signal } = controller
  const revision = crypto.randomUUID()
  const permit = cleanerGuideStore.begin(id, revision).catch(() => false)

  const sections = withNetworkTimeout(readGuideSections, 24000, signal).then(async (rows) => {
    assertSession(id, signal)
    if (guideAccessEnded(200, rows.length)) await revokeGuide(id)
    return rows
  }).catch(async (error) => {
    if (!(error instanceof GuideAccessError)) throw error
    assertSession(id, signal)
    await revokeGuide(id)
    return []
  })
  const photos = sections.then(async (rows) => {
    if (!rows.length || signal.aborted) return {}
    try {
      return await withNetworkTimeout(() => readGuidePhotoUrls(rows), 24000, signal)
    } catch (error) {
      if (error instanceof GuideAccessError) await revokeGuide(id)
      else if (!signal.aborted) console.warn('Guide photos could not be signed.')
      return {}
    }
  })
  const saved = sections.then(async (rows) => {
    if (!rows.length || !await permit) return null
    assertSession(id, signal)
    if (!await cleanerGuideStore.saveSections(id, revision, rows)) return null
    return (await cleanerGuideStore.read(id)).copy
  })
  const complete = Promise.all([saved, photos]).then(async ([copy, urls]) => {
    if (!copy || signal.aborted) return null
    await saveGuidePhotos(id, revision, copy, urls, signal)
    return copy.sections
  }).catch(() => {
    if (!signal.aborted) console.warn('Could not refresh the offline guide.')
    return null
  }).finally(() => {
    if (refreshes.get(id)?.controller === controller) refreshes.delete(id)
  })
  if (user?.id === id) {
    void complete.then(async (expected) => {
      if (expected) await reportCompleteGuide(user, expected, readCheckedGuide, signal)
    }).catch((error) => {
      if (!signal.aborted) console.warn('Could not verify the saved guide for reporting.', error instanceof Error ? error.name : 'Unknown error')
    })
  }
  return { controller, sections, photos, complete }
}

/** Shares online reads and resumable downloads during navigation between cleaner screens. */
export function refreshCleanerGuide(id: string, user: GuideUser | null) {
  const active = refreshes.get(id)
  if (active) return active
  const refresh = startRefresh(id, user)
  refreshes.set(id, refresh)
  return refresh
}

export function cancelGuideRefresh(id: string) {
  refreshes.get(id)?.controller.abort()
  refreshes.delete(id)
}
