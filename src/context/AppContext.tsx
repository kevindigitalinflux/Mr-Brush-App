import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react'
import type { Language } from '../lib/i18n'
import { LANG_KEY, readStoredLang } from '../lib/languagePreference'
import type { UserRole } from '../lib/auth'
import { flushOfflineQueue } from '../lib/offlineQueue'
import { holdAppUpdate } from '../lib/appUpdateWork'
import { watchShiftUpdateHold } from '../lib/shiftStartQueue'
import { supabase } from '../lib/supabase'
import { loadSessionProfile } from '../lib/cleanerSession'
import { cleanerCache } from '../lib/cleanerWork'
import { cleanerGuideStore, removeLegacyGuideCopies } from '../lib/cleanerGuideStorage'
import { cancelGuideRefresh } from '../lib/cleanerGuide'
import { canSaveGuide } from '../lib/guidePolicy'

interface User {
  id: string
  display_id: string
  role: UserRole
  name: string
  language: Language
  company_id: string
}

export interface CompletedJob {
  id: string
  siteName: string
  clientName: string
  timeStart: string
  timeEnd: string
  zonesTotal: number
  zonesDone: number
  dayLabel: string
  date: string
}

interface AppContextValue {
  user: User | null
  setUser: (user: User | null) => void
  sessionChecked: boolean
  language: Language
  setLanguage: (lang: Language) => void
  activeJobId: string | null
  setActiveJobId: (id: string | null) => void
  isOnline: boolean
  completedZones: Set<string>
  noPhotoZones: Set<string>
  markZoneComplete: (zoneId: string, noPhoto?: boolean) => void
  failedZones: Set<string>
  retryOfflineQueue: () => void
  completedJobs: CompletedJob[]
  markJobComplete: (job: CompletedJob) => void
}

const AppContext = createContext<AppContextValue | null>(null)


export function AppProvider({ children }: { children: ReactNode }) {
  const [user, setCurrentUser] = useState<User | null>(null)
  const currentId = useRef<string | null>(null)
  const sessionVersion = useRef(0)
  const [noPhotoZones, setNoPhotoZones] = useState<Set<string>>(new Set())
  const setUser = useCallback((next: User | null) => {
    sessionVersion.current++
    if (currentId.current !== next?.id) setNoPhotoZones(new Set())
    if (currentId.current && (currentId.current !== next?.id || !canSaveGuide(next))) cancelGuideRefresh(currentId.current)
    currentId.current = next?.id ?? null
    void cleanerGuideStore.activate(next && canSaveGuide(next) ? next.id : null)
      .catch(() => console.warn('Could not update the offline guide owner.'))
    void cleanerCache.activate(next?.role === 'cleaner'
      ? { id: next.id, display_id: next.display_id, name: next.name, company_id: next.company_id }
      : null).catch((error: unknown) => console.error('Could not update saved cleaner work', error))
    setCurrentUser(next)
  }, [])
  const [sessionChecked, setSessionChecked] = useState(false)
  const [language, setLanguageState] = useState<Language>(readStoredLang)

  function setLanguage(lang: Language) {
    try { localStorage.setItem(LANG_KEY, lang) } catch { /* ignore */ }
    setLanguageState(lang)
  }
  const [activeJobId, setActiveJobId] = useState<string | null>(null)
  const [isOnline, setIsOnline] = useState(navigator.onLine)
  const [completedZones, setCompletedZones] = useState<Set<string>>(new Set())
  const [failedZones, setFailedZones] = useState<Set<string>>(new Set())
  const [completedJobs, setCompletedJobs] = useState<CompletedJob[]>([])

  useEffect(() => {
    const goOnline = () => setIsOnline(true)
    const goOffline = () => setIsOnline(false)
    window.addEventListener('online', goOnline)
    window.addEventListener('offline', goOffline)
    return () => {
      window.removeEventListener('online', goOnline)
      window.removeEventListener('offline', goOffline)
    }
  }, [])

  useEffect(() => {
    const controller = new AbortController()
    const version = sessionVersion.current
    const stillCurrent = () => !controller.signal.aborted && sessionVersion.current === version
    void removeLegacyGuideCopies().catch(() => console.warn('Could not remove the previous offline guide.'))
    void loadSessionProfile(controller.signal).then((profile) => {
      if (!stillCurrent()) return
      if (profile) setUser({ ...profile, language: readStoredLang() })
      else setUser(null)
    }).catch((error: unknown) => {
      if (stillCurrent()) console.error('Could not restore the cleaner session', error)
    }).finally(() => {
      if (!controller.signal.aborted) setSessionChecked(true)
    })
    return () => controller.abort()
  }, [setUser])

  // Clear app state when the Supabase session is signed out or replaced by a
  // different user (e.g. a cleaner logging in on another tab).
  useEffect(() => {
    const { data: { subscription } } = supabase.auth.onAuthStateChange((event, session) => {
      if (event === 'SIGNED_OUT') {
        setUser(null)
        return
      }
      if (currentId.current && session?.user.id && session.user.id !== currentId.current) setUser(null)
    })
    return () => subscription.unsubscribe()
  }, [setUser])

  // Flush any queued offline submissions when connected and authenticated
  const markZoneComplete = useCallback((zoneId: string, noPhoto = false) => {
    if (noPhoto) setNoPhotoZones((prev) => new Set([...prev, zoneId]))
    setCompletedZones((prev) => new Set([...prev, zoneId]))
  }, [])

  const runFlush = useCallback(() => {
    const cleanerId = currentId.current
    if (!cleanerId) return
    const releaseUpdate = holdAppUpdate()
    void flushOfflineQueue(
      cleanerId,
      (zoneId, noPhoto) => {
        if (currentId.current !== cleanerId) return
        markZoneComplete(zoneId, noPhoto)
        setFailedZones((prev) => { if (!prev.has(zoneId)) return prev; const next = new Set(prev); next.delete(zoneId); return next })
      },
      (zoneId) => {
        if (currentId.current !== cleanerId) return
        setFailedZones((prev) => new Set([...prev, zoneId]))
      }
    ).finally(releaseUpdate)
  }, [markZoneComplete])

  useEffect(() => {
    if (!isOnline || !user) return
    runFlush()
  }, [isOnline, user, runFlush])

  const shiftQueueOwner = user?.role === 'cleaner' ? user.id : null
  useEffect(() => {
    if (shiftQueueOwner) return watchShiftUpdateHold(shiftQueueOwner)
  }, [shiftQueueOwner])

  const retryOfflineQueue = useCallback(() => {
    setFailedZones(new Set())
    runFlush()
  }, [runFlush])

  function markJobComplete(job: CompletedJob) {
    setCompletedJobs((prev) => {
      if (prev.some((j) => j.id === job.id)) return prev
      return [job, ...prev]
    })
  }

  return (
    <AppContext.Provider value={{
      user, setUser, sessionChecked, language, setLanguage, activeJobId, setActiveJobId, isOnline,
      completedZones, noPhotoZones, markZoneComplete, failedZones, retryOfflineQueue, completedJobs, markJobComplete,
    }}>
      {children}
    </AppContext.Provider>
  )
}

// Existing context API shared by the app's consumers.
// eslint-disable-next-line react-refresh/only-export-components
export function useApp(): AppContextValue {
  const ctx = useContext(AppContext)
  if (!ctx) throw new Error('useApp must be used inside AppProvider')
  return ctx
}
