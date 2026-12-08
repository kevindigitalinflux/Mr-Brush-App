import { useEffect, useState } from 'react'
import { parseAppVersion, shouldCheckOnReturn, versionCheckInterval, type AppVersion } from '../lib/appUpdatePolicy'

/** Checks the shared build marker on startup, reconnect, return, and during visible use. */
export function useAppVersion() {
  const [version, setVersion] = useState<AppVersion | null>(null)
  const [visible, setVisible] = useState(() => document.visibilityState === 'visible')

  useEffect(() => {
    if (!import.meta.env.PROD) return
    const listeners = new AbortController()
    let request: AbortController | undefined
    let timer: number
    let lastCheck = 0
    let hiddenAt = document.hidden ? Date.now() : null

    function schedule() {
      window.clearTimeout(timer)
      if (document.hidden || !navigator.onLine || listeners.signal.aborted) return
      timer = window.setTimeout(() => { void check() },
        Math.max(0, versionCheckInterval - (Date.now() - lastCheck)))
    }

    async function check() {
      if (document.hidden || !navigator.onLine || (request && !request.signal.aborted)) return
      window.clearTimeout(timer)
      const current = new AbortController()
      request = current
      lastCheck = Date.now()
      const timeout = window.setTimeout(() => current.abort('timeout'), 3500)
      try {
        const response = await fetch('/version.json', { cache: 'no-store', signal: current.signal })
        const next = response.ok && parseAppVersion(await response.json())
        if (!next) throw new Error('Invalid app version response')
        if (!current.signal.aborted) setVersion(next)
      } catch {
        if (!listeners.signal.aborted && (!current.signal.aborted || current.signal.reason === 'timeout')) {
          console.warn('Could not check for an app update.')
        }
      } finally {
        window.clearTimeout(timeout)
        if (request === current) {
          request = undefined
          schedule()
        }
      }
    }

    function onVisibility() {
      const now = Date.now()
      setVisible(!document.hidden)
      if (document.hidden) {
        hiddenAt = now
        window.clearTimeout(timer)
      } else {
        const hiddenFor = hiddenAt === null ? 0 : now - hiddenAt
        hiddenAt = null
        if (shouldCheckOnReturn(now - lastCheck, hiddenFor)) void check()
        else schedule()
      }
    }

    function onOffline() {
      window.clearTimeout(timer)
      request?.abort()
    }

    document.addEventListener('visibilitychange', onVisibility, { signal: listeners.signal })
    window.addEventListener('online', () => { void check() }, { signal: listeners.signal })
    window.addEventListener('offline', onOffline, { signal: listeners.signal })
    void check()
    return () => {
      listeners.abort()
      onOffline()
    }
  }, [])

  return { version, visible }
}
