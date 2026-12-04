import { useEffect, useRef, useState } from 'react'
import { useApp } from '../context/AppContext'
import type { GuideCopy } from '../lib/cleanerCache'
import { cancelCleanerGuideRefresh, guideAccessChannel, refreshCleanerGuide } from '../lib/cleanerGuide'
import { storedSessionUserId } from '../lib/cleanerSession'
import { cleanerCache } from '../lib/cleanerWork'

type Result = { copy: GuideCopy | null; source: 'loading' | 'live' | 'saved' | 'expired' | 'error' }
const loading: Result = { copy: null, source: 'loading' }

function atIdle(load: () => void) {
  if (typeof window.requestIdleCallback === 'function') {
    window.requestIdleCallback(load, { timeout: 2000 })
  } else {
    window.setTimeout(load, 100)
  }
}

/** Loads only the signed-in cleaner's guide, prefetching quietly when used from Home. */
export function useCleanerGuide(idle = false): Result {
  const { user, isOnline } = useApp()
  const userId = user?.role === 'cleaner' ? user.id : undefined
  const [snapshot, setSnapshot] = useState<{ userId: string; result: Result }>()
  const [recheck, setRecheck] = useState(0)
  const accessVersion = useRef(0)

  useEffect(() => {
    if (!userId) return
    const channel = typeof BroadcastChannel === 'undefined' ? null : new BroadcastChannel(guideAccessChannel)
    const focus = () => setRecheck((number) => number + 1)
    window.addEventListener('focus', focus)
    channel?.addEventListener('message', (event) => {
      if (event.data !== userId) return
      accessVersion.current++
      cancelCleanerGuideRefresh(userId)
      setSnapshot({ userId, result: { copy: null, source: 'live' } })
    })
    return () => {
      window.removeEventListener('focus', focus)
      channel?.close()
    }
  }, [userId])

  useEffect(() => {
    if (!userId) return
    let cancelled = false
    const version = accessVersion.current
    const publish = (id: string, result: Result) => {
      if (!cancelled && accessVersion.current === version && storedSessionUserId() === id) {
        setSnapshot({ userId: id, result })
      }
    }
    async function load(id: string) {
      if (isOnline && navigator.onLine) {
        const refresh = refreshCleanerGuide(id, !cancelled && recheck > 0)
        try {
          const copy = await refresh.sections
          publish(id, { copy, source: 'live' })
          if (copy && !idle) {
            const complete = await refresh.complete.catch(() => null)
            if (complete) publish(id, { copy: complete, source: 'live' })
          }
          return
        } catch {
          if (refresh.controller.signal.aborted) return
        }
      } else {
        cancelCleanerGuideRefresh(id)
      }

      try {
        const saved = await cleanerCache.guide(id)
        publish(id, { copy: saved.copy, source: saved.copy ? 'saved' : saved.expired ? 'expired' : 'error' })
      } catch {
        publish(id, { copy: null, source: 'error' })
      }
    }
    if (idle && isOnline) {
      // Let Home's prefetch finish if the cleaner moves to another screen.
      atIdle(() => {
        if (navigator.onLine && storedSessionUserId() === userId) void load(userId)
      })
    } else {
      void load(userId)
    }
    return () => { cancelled = true }
  }, [idle, isOnline, recheck, userId])

  return snapshot?.userId === userId ? snapshot?.result ?? loading : loading
}

/** Creates disposable URLs only while the cleaner guide is displayed. */
export function useSavedGuidePhotos(photos: GuideCopy['photos'] | undefined) {
  const [snapshot, setSnapshot] = useState<{ photos: GuideCopy['photos']; urls: Record<string, string> }>()
  useEffect(() => {
    if (!photos) return
    let urls: Record<string, string> = {}
    const create = window.setTimeout(() => {
      urls = Object.fromEntries(Object.entries(photos).map(([path, blob]) => [path, URL.createObjectURL(blob)]))
      setSnapshot({ photos, urls })
    }, 0)
    return () => {
      window.clearTimeout(create)
      Object.values(urls).forEach((url) => URL.revokeObjectURL(url))
    }
  }, [photos])
  return snapshot?.photos === photos ? snapshot?.urls ?? {} : {}
}
