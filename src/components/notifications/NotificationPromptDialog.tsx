import { useId, useLayoutEffect, useRef, useState, type KeyboardEvent } from 'react'
import { createPortal } from 'react-dom'
import { useApp } from '../../context/AppContext'
import { DevicePushError, enableDevicePush, pushAvailability, sendDeviceTest, warnDevicePush } from '../../lib/devicePush'
import { isAppleMobile } from '../../lib/installApp'
import type { PromptKind } from '../../lib/notificationPromptPolicy'
import { setNotificationPromptDeferral } from '../../lib/notificationPromptStorage'
import { useTranslation } from '../../lib/useTranslation'
import { InstallHelp } from './InstallHelp'

// A dark card with a brass button, so the prompt stands out from the ivory screens behind it.
const card = "space-y-4 rounded-xl border-2 border-[#B8A77A] bg-[#1A1C19] p-5 font-['Lato',sans-serif] text-[#F4F4EE]"
const title = "font-['Poppins',sans-serif] text-lg font-semibold text-white"
const button = 'inline-flex min-h-11 items-center justify-center rounded-lg px-4 py-2 text-sm font-bold focus-visible:ring-2 focus-visible:ring-white disabled:opacity-50'
const primary = button + ' bg-[#B8A77A] text-[#1A1C19] hover:bg-[#C9BA8E]'
const secondary = button + ' border border-[#F4F4EE] text-[#F4F4EE] hover:bg-white/10'

type View = PromptKind | 'installSteps' | 'connected'

/** Shows a Home-only prompt without a backdrop that intercepts the rest of the page. */
export function NotificationPromptDialog({ id, role, kind, onClose }: {
  id: string; role: 'cleaner' | 'supervisor'; kind: PromptKind; onClose: () => void
}) {
  const { language } = useApp()
  const t = useTranslation()
  const titleId = useId()
  const bodyId = useId()
  const panel = useRef<HTMLElement>(null)
  const [view, setView] = useState<View>(kind)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string>()
  const [testMessage, setTestMessage] = useState<string>()

  useLayoutEffect(() => {
    const previous = document.activeElement
    const dialog = panel.current
    dialog?.focus({ preventScroll: true })
    return () => {
      if (previous instanceof HTMLElement && previous.isConnected && dialog?.contains(document.activeElement)) {
        previous.focus({ preventScroll: true })
      }
    }
  }, [])

  useLayoutEffect(() => {
    if (document.activeElement === document.body) panel.current?.focus({ preventScroll: true })
  }, [view])

  function close() {
    if (view !== 'connected' && view !== 'blocked') setNotificationPromptDeferral(id, 'daily', Date.now())
    onClose()
  }

  function keyboard(event: KeyboardEvent<HTMLElement>) {
    if (event.key === 'Escape') {
      event.preventDefault()
      close()
    } else if (event.key === 'Tab') {
      const buttons = panel.current?.querySelectorAll<HTMLButtonElement>('button:not(:disabled)')
      if (!buttons?.length) return
      const first = buttons[0]
      const last = buttons[buttons.length - 1]
      if (event.shiftKey ? document.activeElement === first || document.activeElement === panel.current
        : document.activeElement === last) {
        event.preventDefault()
        const destination = event.shiftKey ? last : first
        destination.focus()
      }
    }
  }

  async function enable() {
    if (busy) return
    setBusy(true)
    setError(undefined)
    try {
      const state = await enableDevicePush(id)
      if (state !== 'off') setView('connected')
      else if (pushAvailability() === 'blocked') {
        setNotificationPromptDeferral(id, 'blocked', Date.now())
        setView('blocked')
      } else setError('setup_permission_no')
    } catch (error) {
      warnDevicePush('Could not connect notifications from Home.', error)
      const reason = error instanceof DevicePushError ? error.reason : null
      setError(reason === 'worker' ? 'notif_prompt_worker_error'
        : reason === 'session' ? 'notif_prompt_session_error'
          : reason === 'server' ? 'notif_prompt_server_error' : 'setup_push_error')
    } finally {
      setBusy(false)
    }
  }

  async function test() {
    if (busy) return
    setBusy(true)
    setTestMessage(undefined)
    try {
      const result = await sendDeviceTest(language)
      if (result === 'accepted') {
        // The test is on its way; closing avoids leaving a finished prompt on screen.
        onClose()
        return
      }
      setTestMessage(result === 'accepted' ? 'setup_test_sent' : result === 'please_wait' ? 'setup_test_wait'
        : result === 'device_expired' ? 'setup_test_expired' : 'setup_push_error')
    } catch (error) {
      warnDevicePush('Could not send the test notification from Home.', error)
      setTestMessage('setup_push_error')
    } finally {
      setBusy(false)
    }
  }

  const heading = view === 'connected' ? 'notif_prompt_success' : view === 'blocked' ? 'notif_prompt_blocked' : 'notif_prompt_title'
  const body = view === 'connected' ? 'notif_prompt_connected_body'
    : view === 'blocked' ? (isAppleMobile() ? 'notif_prompt_blocked_ios' : 'notif_prompt_blocked_body')
      : view === 'installSteps' || view === 'install' ? 'setup_push_install' : 'notif_prompt_' + role
  return createPortal(
    <div className="pointer-events-none fixed inset-x-0 bottom-20 z-[70] flex justify-center px-3 md:bottom-6 md:justify-end md:px-6">
      <section ref={panel} role="dialog" aria-labelledby={titleId} aria-describedby={bodyId} tabIndex={-1} onKeyDown={keyboard}
        className={card + ' pointer-events-auto max-h-[70dvh] w-full max-w-sm overflow-y-auto shadow-2xl outline-none'}>
        <h2 id={titleId} className={title} aria-live="polite">{t(heading)}</h2>
        <p id={bodyId} className="text-sm leading-relaxed text-[#E7E6DF]">{t(body)}</p>
        {view === 'installSteps' && <div className="rounded-lg bg-[#F4F4EE] p-3 text-[#1A1C19]"><InstallHelp /></div>}
        {error && <p role="alert" className="text-sm font-semibold text-[#FFB4AB]">{t(error)}</p>}
        {testMessage && <p role="status" className="text-sm">{t(testMessage)}</p>}
        <div className="flex flex-wrap gap-2">
          {view === 'enable' && <button type="button" className={primary + ' w-full'} disabled={busy}
            onClick={() => void enable()}>{t(busy ? 'notif_prompt_connecting' : error ? 'notif_prompt_retry' : 'notif_prompt_enable')}</button>}
          {view === 'install' && <button type="button" className={primary + ' w-full'}
            onClick={() => setView('installSteps')}>{t('notif_prompt_install_steps')}</button>}
          {view === 'connected' && <button type="button" className={primary} disabled={busy}
            onClick={() => void test()}>{t(busy ? 'loading' : 'notif_prompt_test')}</button>}
          <button type="button" className={secondary} onClick={close}>
            {t(view === 'connected' || view === 'blocked' ? 'notif_prompt_got_it' : 'notif_prompt_later')}
          </button>
        </div>
      </section>
    </div>, document.body)
}
