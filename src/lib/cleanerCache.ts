import type { GuideSectionData } from './facilityGuide'

export type CleanerIdentity = {
  id: string
  company_id: string
  display_id: string
  name: string
}

export type WorkZone = { id: string; name: string; notes: string; status: string; priority: boolean }
export type WorkJob = {
  id: string
  date: string
  siteName: string
  address: string
  status: string
  zones: WorkZone[]
}

type Store = {
  clear(): Promise<void>
  keys(): Promise<string[]>
  getItem<T>(key: string): Promise<T | null>
  removeItem(key: string): Promise<void>
  setItem<T>(key: string, value: T): Promise<T>
}
type Lock = <T>(operation: () => Promise<T>) => Promise<T>

const ownerKey = 'owner'
const dayKey = (owner: string, date: string) => `${owner}/${date}`
const guideKey = (owner: string) => `guide/${owner}`
const guideLifetime = 60 * 24 * 60 * 60 * 1000

export type GuideCopy = {
  hash: string
  savedAt: number
  sections: GuideSectionData[]
  photos: Record<string, Blob>
}
type GuideEntry = { revision: string; copy: GuideCopy | null; expired?: boolean }

/** Keeps only the active cleaner's identity and date-keyed work in a dedicated store. */
export function createCleanerCache(store: Store, lock: Lock = (operation) => operation()) {
  let pending = Promise.resolve()
  function serial<T>(operation: () => Promise<T>) {
    const result = pending.then(() => lock(operation))
    pending = result.then(() => undefined, () => undefined)
    return result
  }
  const getOwner = () => store.getItem<CleanerIdentity>(ownerKey)
  return {
    activate(owner: CleanerIdentity | null) {
      return serial(async () => {
        const previous = await getOwner()
        if (!owner || previous?.id !== owner.id) await store.clear()
        if (owner) await store.setItem(ownerKey, owner)
        return previous?.id !== owner?.id ? previous?.id : undefined
      })
    },
    identity(userId: string) {
      return serial(async () => {
        const owner = await getOwner()
        return owner?.id === userId ? owner : null
      })
    },
    guide(userId: string, now = Date.now()) {
      return serial(async () => {
        if ((await getOwner())?.id !== userId) return { copy: null, expired: false }
        const key = guideKey(userId)
        const entry = await store.getItem<GuideEntry>(key)
        if (entry?.copy && now - entry.copy.savedAt >= guideLifetime) {
          await store.setItem<GuideEntry>(key, { revision: entry.revision, copy: null, expired: true })
          return { copy: null, expired: true }
        }
        return { copy: entry?.copy ?? null, expired: entry?.expired ?? false }
      })
    },
    beginGuideRefresh(userId: string, revision: string) {
      return serial(async () => {
        if ((await getOwner())?.id !== userId) return false
        const key = guideKey(userId)
        const entry = await store.getItem<GuideEntry>(key)
        await store.setItem<GuideEntry>(key, { copy: null, ...entry, revision })
        return true
      })
    },
    saveGuide(userId: string, revision: string, copy: GuideCopy | null) {
      return serial(async () => {
        if ((await getOwner())?.id !== userId) return false
        const key = guideKey(userId)
        const entry = await store.getItem<GuideEntry>(key)
        if (entry?.revision !== revision) return false
        if (copy) await store.setItem<GuideEntry>(key, { revision, copy })
        else await store.removeItem(key)
        return true
      })
    },
    day(userId: string, date: string) {
      return serial(async () => (await getOwner())?.id === userId
        ? store.getItem<WorkJob[]>(dayKey(userId, date)) : null)
    },
    job(userId: string, jobId: string, dates: string[]) {
      return serial(async () => {
        if ((await getOwner())?.id !== userId) return null
        for (const date of dates) {
          const jobs = await store.getItem<WorkJob[]>(dayKey(userId, date))
          const job = jobs?.find((entry) => entry.id === jobId)
          if (job) return job
        }
        return null
      })
    },
    saveDays(userId: string, dates: string[], jobs: WorkJob[]) {
      return serial(async () => {
        if ((await getOwner())?.id !== userId) return
        const keep = new Set([guideKey(userId), ...dates.map((date) => dayKey(userId, date))])
        for (const key of await store.keys()) {
          if (key !== ownerKey && !keep.has(key)) await store.removeItem(key)
        }
        for (const date of dates) await store.setItem(dayKey(userId, date), jobs.filter((job) => job.date === date))
      })
    },
    saveJob(userId: string, job: WorkJob) {
      return serial(async () => {
        if ((await getOwner())?.id !== userId) return
        const key = dayKey(userId, job.date)
        const jobs = await store.getItem<WorkJob[]>(key) ?? []
        await store.setItem(key, [...jobs.filter((entry) => entry.id !== job.id), job])
      })
    },
  }
}

/** Bounds even work that ignores abort, while also cancelling requests that support it. */
export async function withNetworkTimeout<T>(
  load: (signal: AbortSignal) => Promise<T>, timeoutMs = 4000, signal?: AbortSignal,
): Promise<T> {
  signal?.throwIfAborted()
  const controller = new AbortController()
  const cancel = () => controller.abort(signal?.reason)
  signal?.addEventListener('abort', cancel, { once: true })
  const timer = setTimeout(() => controller.abort(new Error('The work request timed out')), timeoutMs)
  const aborted = new Promise<never>((_, reject) => {
    controller.signal.addEventListener('abort', () => reject(controller.signal.reason), { once: true })
  })
  try {
    return await Promise.race([load(controller.signal), aborted])
  } finally {
    clearTimeout(timer)
    signal?.removeEventListener('abort', cancel)
  }
}

/** Uses a saved result only when the live request cannot finish successfully. */
export async function readCleanerWork<T>(load: (signal: AbortSignal) => Promise<T>, saved: () => Promise<T | null>,
  { online, timeoutMs, signal }: { online: boolean; timeoutMs?: number; signal?: AbortSignal },
): Promise<{ source: 'live' | 'saved' | 'unavailable'; data: T | null }> {
  if (online) {
    try {
      return { source: 'live', data: await withNetworkTimeout(load, timeoutMs, signal) }
    } catch {
      signal?.throwIfAborted()
    }
  }
  const data = await saved()
  return { source: data === null ? 'unavailable' : 'saved', data }
}
