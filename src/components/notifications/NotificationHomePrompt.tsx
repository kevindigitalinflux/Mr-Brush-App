import { useEffect, useState, useSyncExternalStore, type ReactNode } from 'react'
import { useLocation } from 'react-router-dom'
import { useApp } from '../../context/AppContext'
import { useImportantAlerts } from '../../hooks/useImportantAlerts'
import { getAppUpdateWork, subscribeAppUpdateWork } from '../../lib/appUpdateWork'
import { pushAvailability, restoreDevicePush, warnDevicePush } from '../../lib/devicePush'
import { notificationPromptPolicy, type PromptKind } from '../../lib/notificationPromptPolicy'
import { notificationPromptDeferredAt, setNotificationPromptDeferral } from '../../lib/notificationPromptStorage'
import { AlertPopupDialog } from './AlertPopupDialog'
import { NotificationPromptDialog } from './NotificationPromptDialog'

function readDeferrals(id: string) {
  return { daily: notificationPromptDeferredAt(id, 'daily'), blocked: notificationPromptDeferredAt(id, 'blocked') }
}

/** Carries the setup decision into the Home popup and waits before mounting the camera and tutorial cards. */
export function NotificationHomePrompt({ setupReady, children }: { setupReady: boolean; children?: ReactNode }) {
  const { user, isOnline } = useApp()
  const location = useLocation()
  const id = user?.id
  const role = user?.role
  const home = !location.search && !location.hash && (
    role === 'cleaner' && location.pathname === '/cleaner/home'
    || role === 'supervisor' && location.pathname === '/supervisor/dashboard'
  )
  const staffRole = role === 'cleaner' || role === 'supervisor' ? role : undefined
  const popup = useImportantAlerts(staffRole, home && !!id)
  const work = useSyncExternalStore(subscribeAppUpdateWork, getAppUpdateWork)
  const eligible = !!id && home && isOnline && setupReady && !work
  const [decision, setDecision] = useState<{ key: string; kind: PromptKind | null; deferred?: boolean }>()
  const visit = location.key
  const checked = decision?.key === visit

  useEffect(() => {
    if (!eligible || !id || checked) return
    const controller = new AbortController()
    async function check(recipient: string) {
      try {
        const state = await restoreDevicePush(recipient)
        if (controller.signal.aborted) return
        const now = Date.now()
        const deferrals = readDeferrals(recipient)
        const kind = notificationPromptPolicy({
          role, home, online: navigator.onLine, setupReady, task: !!getAppUpdateWork(),
          availability: pushAvailability(), state, ...deferrals, now,
        })
        if (kind === 'blocked') setNotificationPromptDeferral(recipient, 'blocked', now)
        setDecision({ key: visit, kind,
          deferred: state === 'off' && (deferrals.daily !== undefined || deferrals.blocked !== undefined) })
      } catch (error) {
        if (controller.signal.aborted) return
        warnDevicePush('Could not check notifications for Home.', error)
        setDecision({ key: visit, kind: null })
      }
    }
    void check(id)
    return () => controller.abort()
  }, [checked, eligible, home, id, role, setupReady, visit])

  useEffect(() => {
    if (!id || !eligible || !checked || !decision.deferred || decision.kind) return
    const controller = new AbortController()
    function resume(recipient: string) {
      if (document.hidden) return
      if (notificationPromptPolicy({
        role, home, online: navigator.onLine, setupReady, task: !!getAppUpdateWork(),
        availability: pushAvailability(), state: 'off', now: Date.now(), ...readDeferrals(recipient),
      })) setDecision(undefined)
    }
    const check = () => resume(id)
    window.addEventListener('focus', check, { signal: controller.signal })
    document.addEventListener('visibilitychange', check, { signal: controller.signal })
    return () => controller.abort()
  }, [checked, decision, eligible, home, id, role, setupReady])

  // An unread important alert comes first; the connect prompt returns once none is showing.
  if (home && staffRole && popup.alerts.length) {
    return <>{children}<AlertPopupDialog alerts={popup.alerts} role={staffRole} acknowledge={popup.acknowledge} /></>
  }
  if (!eligible) return children
  if (!checked) return null
  if (!decision.kind || (role !== 'cleaner' && role !== 'supervisor') || !id) return children
  return <NotificationPromptDialog id={id} role={role} kind={decision.kind}
    onClose={() => setDecision({ key: visit, kind: null,
      deferred: Object.values(readDeferrals(id)).some((value) => value !== undefined) })} />
}
