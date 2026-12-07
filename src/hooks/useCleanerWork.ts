import { useEffect, useState } from 'react'
import { useApp } from '../context/AppContext'
import { readCleanerWork, type WorkJob } from '../lib/cleanerCache'
import { cleanerCache, fetchCleanerDays, fetchCleanerJob, workDates } from '../lib/cleanerWork'
import { localizeZoneTitles, refreshZoneTitles } from '../lib/cleanerZoneTitles'
import { getOfflineQueue } from '../lib/offlineQueue'
import { supabase } from '../lib/supabase'

export type WorkSource = 'loading' | 'live' | 'saved' | 'unavailable'

let queuedOnWeakConnectionFor: string | undefined

/** Lets the next successful work request wake the existing queue on a weak connection. */
export function retryQueuedPhotosOnRecovery(userId: string) {
  queuedOnWeakConnectionFor = userId
}

function useWork(jobId?: string, enabled = true) {
  const { user, language, isOnline, retryOfflineQueue } = useApp()
  const userId = user?.role === 'cleaner' && enabled ? user.id : undefined
  const companyId = user?.company_id ?? ''
  const [revision, setRevision] = useState(0)
  const today = workDates()[0]
  const key = `${userId}/${companyId}/${today}/${jobId ?? ''}/${language}`
  const [result, setResult] = useState<{ key: string; data: WorkJob[]; source: WorkSource }>()

  useEffect(() => {
    if (!userId) return
    const now = new Date()
    const tomorrow = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1)
    const timer = setTimeout(() => setRevision((value) => value + 1), tomorrow.getTime() - now.getTime())
    return () => clearTimeout(timer)
  }, [today, userId])

  useEffect(() => {
    if (!userId) return
    const controller = new AbortController()
    const dates = workDates()
    let retry: ReturnType<typeof setTimeout> | undefined
    async function load(id: string) {
      try {
        const response = await readCleanerWork(async (signal) => {
          if (!jobId) return fetchCleanerDays(id, dates, signal)
          const job = await fetchCleanerJob(id, jobId, signal)
          return job ? [job] : []
        }, async () => {
          if (!jobId) return cleanerCache.day(id, today)
          const job = await cleanerCache.job(id, jobId, dates)
          return job ? [job] : null
        }, { online: isOnline && navigator.onLine, signal: controller.signal })
        if (controller.signal.aborted) return
        const data = response.data ?? []
        if (response.source === 'live') {
          if (queuedOnWeakConnectionFor === id) {
            queuedOnWeakConnectionFor = undefined
            retryOfflineQueue()
          }
          const cacheWrite = jobId
            ? data[0] && dates.includes(data[0].date) && cleanerCache.saveJob(id, data[0])
            : cleanerCache.saveDays(id, dates, data)
          if (cacheWrite) await cacheWrite.catch((error: unknown) => console.error('Could not save cleaner work', error))
        }
        if (controller.signal.aborted) return
        const saved = language === 'en' ? new Map<string, string>() : await cleanerCache.zoneTitles(id, companyId, language)
          .catch(() => {
            console.warn('Could not read locally saved zone titles.')
            return new Map<string, string>()
          })
        if (controller.signal.aborted) return
        const visible = jobId ? data : data.filter((job) => job.date === today)
        setResult({ key, data: localizeZoneTitles(visible, saved), source: response.source })
        if (response.source === 'live') {
          void refreshZoneTitles(data, companyId, language, saved, async (translations) => {
            if (controller.signal.aborted || !translations.size) return
            await cleanerCache.saveZoneTitles(id, companyId, language, translations).catch(() => {
              console.warn('Could not save zone titles for offline use.')
            })
            if (controller.signal.aborted) return
            for (const [title, translated] of translations) saved.set(title, translated)
            setResult({ key, data: localizeZoneTitles(visible, saved), source: response.source })
          }, controller.signal).catch(() => {
            if (!controller.signal.aborted) console.warn('Could not refresh translated zone titles.')
          })
        }
        if (isOnline && response.source !== 'live') retry = setTimeout(() => setRevision((value) => value + 1), 15000)
      } catch (error) {
        if (controller.signal.aborted) return
        console.error('Could not read saved cleaner work', error)
        setResult({ key, data: [], source: 'unavailable' })
      }
    }
    void load(userId)
    return () => { controller.abort(); clearTimeout(retry) }
  }, [companyId, isOnline, jobId, key, language, retryOfflineQueue, revision, today, userId])

  useEffect(() => {
    if (!userId || !jobId || !isOnline) return
    const channel = supabase.channel(`zone-list-${jobId}`)
      .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'job_zones', filter: `job_id=eq.${jobId}` },
        () => setRevision((value) => value + 1))
      .subscribe()
    return () => { void supabase.removeChannel(channel) }
  }, [isOnline, jobId, userId])

  return result?.key === key ? result : { data: [], source: 'loading' as const }
}

/** Loads today's visible assignments and saves the next two days as well. */
export function useCleanerDays() {
  return useWork()
}

/** Loads one job's data for the list and zone submission screens. */
export function useCleanerJob(jobId?: string, enabled = true) {
  const result = useWork(jobId, enabled && !!jobId)
  return { job: result.data[0], source: result.source }
}

/** Reads the existing queue without changing upload or retry behavior. */
export function useQueuedZones(jobId?: string) {
  const { user, isOnline, completedZones } = useApp()
  const userId = user?.id
  const [queued, setQueued] = useState<{ userId: string; jobId?: string; zones: Set<string> }>()
  useEffect(() => {
    if (!userId || !jobId) return
    let cancelled = false
    void getOfflineQueue().then((entries) => {
      if (cancelled) return
      setQueued({ userId, jobId, zones: new Set(entries
        .filter((entry) => entry.cleanerId === userId && entry.jobId === jobId && !completedZones.has(entry.zoneId))
        .map((entry) => entry.zoneId)) })
    }).catch((error: unknown) => {
      console.error('Could not read queued zones', error)
      if (!cancelled) setQueued({ userId, jobId, zones: new Set() })
    })
    return () => { cancelled = true }
  }, [completedZones, isOnline, jobId, userId])
  return queued?.userId === userId && queued?.jobId === jobId ? queued?.zones : undefined
}
