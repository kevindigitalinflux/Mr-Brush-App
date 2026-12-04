import { useEffect, useRef, useState } from 'react'
import { useLocation } from 'react-router-dom'
import { useApp } from '../../context/AppContext'
import { useTranslation } from '../../lib/useTranslation'

/** Prepares offline launches and offers updates from Home to protect active drafts. */
export function OfflineAppUpdate() {
  const { user, isOnline } = useApp()
  const { pathname } = useLocation()
  const t = useTranslation()
  const [waiting, setWaiting] = useState<ServiceWorker | null>(null)
  const applyOnChange = useRef(false)
  const cleaner = user?.role === 'cleaner'

  useEffect(() => {
    if (!import.meta.env.PROD || !cleaner || !('serviceWorker' in navigator)) return
    const workers = navigator.serviceWorker
    const listeners = new AbortController()
    function reloadAfterUpdate() {
      if (applyOnChange.current) window.location.reload()
    }
    workers.addEventListener('controllerchange', reloadAfterUpdate, { signal: listeners.signal })
    async function watch() {
      const registration = await workers.getRegistration('/') ?? await workers.register('/offline-worker.js', {
        scope: '/', updateViaCache: 'none',
      })
      if (listeners.signal.aborted) return
      function check() {
        setWaiting(workers.controller ? registration.waiting : null)
      }
      function watchInstall() {
        registration.installing?.addEventListener('statechange', check, { signal: listeners.signal })
      }
      registration.addEventListener('updatefound', watchInstall, { signal: listeners.signal })
      watchInstall()
      check()
      if (isOnline) await registration.update()
    }
    void watch().catch((error: unknown) => {
      if (isOnline && !listeners.signal.aborted) console.error('Could not check the offline app', error)
    })
    return () => listeners.abort()
  }, [cleaner, isOnline])

  if (!cleaner || pathname !== '/cleaner/home' || !waiting) return null

  return (
    <aside className="fixed right-4 bottom-24 z-[80] flex max-w-[calc(100%-2rem)] items-center gap-3 rounded-xl border border-[#D0CFCA] bg-white p-3 shadow-md">
      <p role="status" className="text-sm text-[#1A1C19]">{t('offline_update_available')}</p>
      <button type="button" onClick={() => {
        applyOnChange.current = true
        waiting.postMessage('APPLY_APP_UPDATE')
      }} className="rounded-lg bg-[#2F4A3D] px-3 py-2 text-sm font-bold text-white">
        {t('offline_update_action')}
      </button>
    </aside>
  )
}
