import { useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { useLocation } from 'react-router-dom'
import { useApp } from '../context/AppContext'
import { useAppVersion } from '../hooks/useAppVersion'
import { appUpdatePolicy } from '../lib/appUpdatePolicy'
import { getAppUpdateWork, subscribeAppUpdateWork } from '../lib/appUpdateWork'
import { withNetworkTimeout } from '../lib/cleanerCache'
import { activateOfflineWorker, findWaitingOfflineWorker, registerOfflineWorker } from '../lib/offlineAppWorker'
import { reconcilePushOwner } from '../lib/devicePush'
import { useTranslation } from '../lib/useTranslation'

const attemptKey = (id: string) => `mr-brush-update:${id}`

function wasAttempted(id: string) {
  try {
    return sessionStorage.getItem(attemptKey(id)) !== null
  } catch {
    return false
  }
}

function rememberAttempt(id: string) {
  try {
    sessionStorage.setItem(attemptKey(id), '1')
    return true
  } catch {
    console.warn('Could not record the app update for this tab.')
    return false
  }
}

function isTypingNote() {
  return document.activeElement?.hasAttribute('data-update-quiet-input') ?? false
}

function useQuietInput() {
  const [typing, setTyping] = useState(isTypingNote)
  useEffect(() => {
    const listeners = new AbortController()
    const sync = () => queueMicrotask(() => {
      if (!listeners.signal.aborted) setTyping(isTypingNote())
    })
    const options = { signal: listeners.signal }
    document.addEventListener('focusin', sync, options)
    document.addEventListener('focusout', sync, options)
    return () => listeners.abort()
  }, [])
  // If a focused field unmounts, WebKit may omit the focusout event.
  return typing && isTypingNote()
}

/** Applies a release across all portals at a safe moment and preserves cleaner offline launches. */
export function AppUpdate() {
  const { key: navigationKey } = useLocation()
  const { user, isOnline, sessionChecked } = useApp()
  const { version, visible } = useAppVersion()
  const t = useTranslation()
  const work = useSyncExternalStore(subscribeAppUpdateWork, getAppUpdateWork)
  const typing = useQuietInput()
  const hasWorker = (user?.role === 'cleaner' || user?.role === 'supervisor')
    && 'serviceWorker' in navigator && !!document.querySelector('meta[name="mr-brush-offline"]')
  const staffId = user?.role === 'cleaner' || user?.role === 'supervisor' ? user.id : undefined
  useEffect(() => {
    if (sessionChecked) void reconcilePushOwner(staffId)
  }, [sessionChecked, staffId])
  const preparedBuild = useRef<string | null>(null)
  const id = version?.id
  const decision = appUpdatePolicy({
    version, runningId: __APP_BUILD_ID__, attempted: !!id && wasAttempted(id),
    online: isOnline, visible: visible && sessionChecked, blocked: work > 0, quiet: work === 2 || typing,
  })

  useEffect(() => {
    if (!import.meta.env.PROD || !hasWorker || !isOnline) return
    void registerOfflineWorker().catch(() => console.warn('Could not prepare offline app launches.'))
  }, [hasWorker, isOnline])

  useEffect(() => {
    if (!id) return
    const reload = decision === 'apply'
    // A fresh online navigation may already have the release while its offline worker is still old.
    const refreshOfflineShell = hasWorker && id === __APP_BUILD_ID__ && isOnline && visible && !work && !typing
    if (!reload && (!refreshOfflineShell || preparedBuild.current === id)) return
    const operation = new AbortController()
    const signal = operation.signal
    const safe = () => !signal.aborted && navigator.onLine && !document.hidden
      && !getAppUpdateWork() && !isTypingNote() && (!reload || !wasAttempted(id))

    async function apply(build: string) {
      if (hasWorker) {
        try {
          const waiting = await withNetworkTimeout(findWaitingOfflineWorker, 4500, signal)
          if (waiting && safe()) {
            await withNetworkTimeout((activation) => activateOfflineWorker(waiting, activation), 4500, signal)
          }
        } catch {
          if (!signal.aborted) console.warn('Could not activate the offline worker before updating.')
        }
      }
      if (!safe()) return
      if (reload) {
        if (rememberAttempt(build)) window.location.reload()
      } else {
        preparedBuild.current = build
      }
    }

    // Give the current UI commit and focus events a chance to register their holds.
    const timer = window.setTimeout(() => {
      if (safe()) void apply(id)
    }, 0)
    return () => { window.clearTimeout(timer); operation.abort() }
  }, [decision, hasWorker, id, isOnline, navigationKey, typing, visible, work])

  if (decision !== 'notice' && decision !== 'critical-notice') return null
  const critical = decision === 'critical-notice'
  return (
    <aside className={`pointer-events-none fixed right-4 bottom-24 z-[80] flex max-w-[calc(100%-2rem)] items-center gap-3 rounded-xl border p-3 shadow-md ${
      critical ? 'border-[#BA1A1A] bg-[#FDECEA]' : 'border-[#D0CFCA] bg-white'
    }`}>
      <div role="status">
        <p className="text-sm font-bold text-[#1A1C19]">
          {t(critical ? 'offline_update_critical' : 'offline_update_available')}
        </p>
        <p id="app-update-waiting" className="text-xs text-[#434B4D]">{t('offline_update_waiting')}</p>
      </div>
      <button type="button" disabled aria-describedby="app-update-waiting"
        className="shrink-0 rounded-lg bg-[#2F4A3D] px-3 py-2 text-sm font-bold text-white opacity-60">
        {t('offline_update_action')}
      </button>
    </aside>
  )
}
