import { useCallback, useEffect, useState } from 'react'
import { useApp } from '../../context/AppContext'
import { useAppUpdateWork } from '../../hooks/useAppUpdateWork'
import { disableDevicePush, enableDevicePush, liveDeviceState, onDevicePushChange, pushAvailability, sendDeviceTest, warnDevicePush } from '../../lib/devicePush'
import type { DeviceState } from '../../lib/notificationSetup'
import { useTranslation } from '../../lib/useTranslation'
import { setupButton, setupPrimary } from './styles'

export function DeviceNotifications({ id, section = 'both', onEnabled }: { id: string; section?: 'permission' | 'test' | 'both'; onEnabled?: () => void }) {
  const { isOnline, language } = useApp()
  const t = useTranslation()
  const [state, setState] = useState<DeviceState>()
  const [availability, setAvailability] = useState(pushAvailability)
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState<string>()
  useAppUpdateWork(busy)

  const refresh = useCallback(async () => {
    setAvailability(pushAvailability())
    if (!navigator.onLine) return
    try {
      setState(await liveDeviceState(id))
    } catch (error) {
      setState(undefined)
      warnDevicePush('Could not check device notification status.', error)
    }
  }, [id])

  useEffect(() => {
    const controller = new AbortController()
    const { signal } = controller
    const timer = window.setTimeout(() => { void refresh() }, 0)
    const receipt = (event: MessageEvent) => {
      if (event.data?.type === 'MR_BRUSH_PUSH_RECEIVED') void refresh()
    }
    navigator.serviceWorker?.addEventListener('message', receipt, { signal })
    onDevicePushChange(() => { void refresh() }, signal)
    window.addEventListener('focus', refresh, { signal })
    return () => { window.clearTimeout(timer); controller.abort() }
  }, [isOnline, refresh])

  async function run(action: 'enable' | 'disable' | 'test') {
    if (busy) return
    setBusy(true)
    setMessage(undefined)
    try {
      if (action === 'enable') {
        const confirmed = await enableDevicePush(id)
        setState(confirmed)
        if (confirmed === 'off') setMessage('setup_permission_no')
        else onEnabled?.()
      } else if (action === 'disable') {
        await disableDevicePush(id)
        setState('off')
        if (!navigator.onLine) setMessage('setup_offline_disabled')
      } else {
        const result = await sendDeviceTest(language)
        setMessage(result === 'accepted' ? 'setup_test_sent'
          : result === 'please_wait' ? 'setup_test_wait'
          : result === 'device_expired' ? 'setup_test_expired' : 'setup_push_error')
      }
      await refresh()
    } catch (error) {
      setAvailability(pushAvailability())
      warnDevicePush('Device notification action failed.', error)
      setMessage('setup_push_error')
    } finally {
      setBusy(false)
    }
  }

  const enabled = state === 'unverified' || state === 'received'
  return (
    <div className="space-y-3 text-sm">
      {section !== 'test' && <p className="text-[#434B4D]">{t('setup_push_why')}</p>}
      {availability !== 'ready' && <p role="status" className="text-[#434B4D]">{t('setup_push_' + availability)}</p>}
      {availability === 'ready' && <p role="status" className={state === 'received' ? 'text-[#2F4A3D]' : 'text-[#434B4D]'}>
        {t(state === 'received' ? 'setup_push_received' : state === 'unverified' ? 'setup_push_unverified'
          : state === 'off' ? 'setup_push_off' : 'setup_push_unknown')}
      </p>}
      <div className="flex flex-wrap gap-2">
        {section !== 'test' && availability === 'ready' && (enabled
          ? <button type="button" className={setupButton} disabled={busy} onClick={() => void run('disable')}>{t('setup_push_disable')}</button>
          : <button type="button" className={setupPrimary} disabled={!isOnline || busy} onClick={() => void run('enable')}>{t('setup_push_enable')}</button>)}
        {section !== 'permission' && <button type="button" className={setupPrimary}
          disabled={!isOnline || busy || !enabled || availability !== 'ready'} onClick={() => void run('test')}>{t('setup_test_button')}</button>}
      </div>
      {message && <p role="status">{t(message)}</p>}
    </div>
  )
}
