import type { TodayShift } from './shiftTiming'

export type CleanerIdentity = {
  id: string
  company_id: string
  display_id: string
  name: string
}

export type WorkZone = { id: string; name: string; notes: string; status: string; priority: boolean; sortOrder?: number }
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
const titlesKey = (language: string) => `titles/${language}`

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
    clearLegacyGuide() {
      return serial(async () => {
        for (const key of await store.keys()) {
          if (key.startsWith('guide/')) await store.removeItem(key)
        }
      })
    },
    activate(owner: CleanerIdentity | null) {
      return serial(async () => {
        const previous = await getOwner()
        if (!owner || previous?.id !== owner.id || previous.company_id !== owner.company_id) await store.clear()
        if (owner) await store.setItem(ownerKey, owner)
      })
    },
    identity(userId: string) {
      return serial(async () => {
        const owner = await getOwner()
        return owner?.id === userId ? owner : null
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
    shifts(userId: string, date: string) {
      return serial(async () => (await getOwner())?.id === userId
        ? store.getItem<TodayShift[]>(`timed-shifts/${userId}/${date}`) : null)
    },
    saveShifts(userId: string, today: string, shifts: TodayShift[], dates = [today]) {
      return serial(async () => {
        if ((await getOwner())?.id !== userId) return
        const prefix = `timed-shifts/${userId}/`
        for (const key of await store.keys()) {
          if (key.startsWith(prefix) && key < prefix + today) await store.removeItem(key)
        }
        for (const date of dates) await store.setItem(prefix + date, shifts.filter((shift) => shift.shift_date === date))
      })
    },
    zoneTitles(userId: string, companyId: string, language: string) {
      return serial(async () => {
        const owner = await getOwner()
        if (owner?.id !== userId || owner.company_id !== companyId) return new Map<string, string>()
        return new Map(await store.getItem<[string, string][]>(titlesKey(language)))
      })
    },
    saveZoneTitles(userId: string, companyId: string, language: string, titles: ReadonlyMap<string, string>) {
      return serial(async () => {
        const owner = await getOwner()
        if (owner?.id !== userId || owner.company_id !== companyId) return
        const key = titlesKey(language)
        const saved = new Map(await store.getItem<[string, string][]>(key))
        for (const [source, translated] of titles) saved.set(source, translated)
        await store.setItem(key, [...saved])
      })
    },
    saveDays(userId: string, dates: string[], jobs: WorkJob[]) {
      return serial(async () => {
        if ((await getOwner())?.id !== userId) return
        const keep = new Set(dates.map((date) => dayKey(userId, date)))
        for (const key of await store.keys()) {
          if (key.startsWith(`${userId}/`) && !keep.has(key)) await store.removeItem(key)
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
