import { useEffect, useState } from 'react'
import { useApp } from '../context/AppContext'
import { cancelGuideRefresh, observeGuideRevocation, readCheckedGuide, refreshCleanerGuide } from '../lib/cleanerGuide'
import { storedSessionUserId } from '../lib/cleanerSession'
import type { GuideSectionData } from '../lib/facilityGuide'
import { GUIDE_FALLBACK_MS, guideSource } from '../lib/guidePolicy'
import type { StoredGuide } from '../lib/guideStore'

type Snapshot = {
  live: 'waiting' | 'ready' | 'error'
  sections: GuideSectionData[]
  urls: Record<string, string>
  photosPending: boolean
  copy: StoredGuide | null
  expired: boolean
  waited: boolean
  checkedSaved: boolean
}
const initial: Snapshot = {
  live: 'waiting', sections: [], urls: {}, photosPending: true, copy: null, expired: false, waited: false, checkedSaved: false,
}

/** Keeps the live section and photo paths independent of the saved backup. */
export function useCleanerGuide(id: string) {
  const { isOnline, user } = useApp()
  const { id: userId, role, display_id: displayId } = user ?? {}
  const [snapshot, setSnapshot] = useState<Snapshot>(initial)
  const [recheck, setRecheck] = useState(0)
  useEffect(() => {
    const focus = () => { if (navigator.onLine) setRecheck((value) => value + 1) }
    window.addEventListener('focus', focus)
    return () => window.removeEventListener('focus', focus)
  }, [])

  useEffect(() => {
    let current = true
    let revoked = false
    let savedRead = 0
    const publish = (update: Partial<Snapshot>) => {
      if (current && !revoked && storedSessionUserId() === id) {
        setSnapshot((previous) => ({ ...previous, ...update }))
      }
    }
    const unsubscribe = observeGuideRevocation(id, () => {
      revoked = true
      if (current) setSnapshot({ ...initial, live: 'ready', photosPending: false })
    })
    const readSaved = async () => {
      const check = ++savedRead
      try {
        const { copy, expired } = await readCheckedGuide(id)
        if (check === savedRead) publish({ copy, expired, checkedSaved: true })
      } catch {
        publish({ checkedSaved: true })
        if (current) console.warn('Could not read the offline guide.')
      }
    }

    // Defer setup so an initial React StrictMode cleanup can cancel it.
    const start = window.setTimeout(() => {
      if (!current || revoked) return
      if (!isOnline || !navigator.onLine) {
        cancelGuideRefresh(id)
        publish({ live: 'waiting', waited: true, urls: {}, photosPending: false })
        void readSaved()
        return
      }
      // Keep already rendered sections on recheck so a reader keeps their place.
      setSnapshot((previous) => ({ ...previous, waited: previous.waited && !!previous.copy }))
      const guideUser = userId && role && displayId ? { id: userId, role, display_id: displayId } : null
      const refresh = refreshCleanerGuide(id, guideUser)
      void refresh.sections.then((sections) => {
        publish({ sections, live: 'ready', expired: false })
        if (sections.length) void readSaved()
      }).catch(() => {
        publish({ live: 'error', urls: {}, photosPending: false })
        void readSaved()
      })
      void refresh.photos.then((urls) => publish({ urls, photosPending: false })).catch(() => undefined)
      void refresh.complete.then(() => { if (current && !revoked) void readSaved() })
    }, 0)
    const slow = window.setTimeout(() => {
      publish({ waited: true })
      if (current && !revoked) void readSaved()
    }, GUIDE_FALLBACK_MS)

    return () => {
      current = false
      unsubscribe()
      window.clearTimeout(start)
      window.clearTimeout(slow)
    }
  }, [id, isOnline, recheck, userId, role, displayId])

  const source = !isOnline && !snapshot.checkedSaved ? 'loading'
    : guideSource(isOnline ? snapshot.live : 'waiting', isOnline, snapshot.waited, !!snapshot.copy)
  return {
    source,
    sections: source === 'live' ? snapshot.sections : snapshot.copy?.sections ?? [],
    photoUrls: isOnline && source === 'live' ? snapshot.urls : {},
    savedPhotos: snapshot.copy?.photos,
    photosPending: source === 'live' && snapshot.photosPending && !snapshot.waited,
    savedAt: snapshot.copy?.savedAt,
    expired: snapshot.expired,
    hasGuide: source === 'live' ? snapshot.sections.length > 0 : !!snapshot.copy,
    waiting: source === 'loading',
  }
}
