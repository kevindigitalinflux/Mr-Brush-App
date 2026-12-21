import { useEffect, useId, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { useLocation, useNavigate } from 'react-router-dom'
import { alertDestination, type AlertRole, type AlertRow } from '../../lib/alertPopupPolicy'
import { promptCard, promptPrimary, promptSecondary, promptTitle } from '../../lib/promptStyles'
import { useTranslation } from '../../lib/useTranslation'

/** Shows the newest unread important alert in the same card style as the notification prompt. */
export function AlertPopupDialog({ alerts, role, acknowledge }: {
  alerts: AlertRow[]; role: AlertRole; acknowledge: (id: string) => Promise<boolean>
}) {
  const t = useTranslation()
  const navigate = useNavigate()
  const { pathname } = useLocation()
  const titleId = useId()
  const bodyId = useId()
  const panel = useRef<HTMLElement>(null)
  const [busy, setBusy] = useState(false)
  const [failedId, setFailedId] = useState<string>()
  const current = alerts[0]
  const failed = !!current && failedId === current.id

  useEffect(() => {
    panel.current?.focus({ preventScroll: true })
  }, [current?.id])

  if (!current) return null
  const destination = alertDestination(current, role)

  async function done(open: boolean) {
    if (busy) return
    setBusy(true)
    setFailedId(undefined)
    const saved = await acknowledge(current.id)
    setBusy(false)
    if (!saved) return setFailedId(current.id)
    if (open && destination !== pathname) navigate(destination)
  }

  return createPortal(
    <div className="pointer-events-none fixed inset-x-0 bottom-20 z-[75] flex justify-center px-3 md:bottom-6 md:justify-end md:px-6">
      <section ref={panel} role="alertdialog" aria-labelledby={titleId} aria-describedby={bodyId} tabIndex={-1} data-testid="alert-popup"
        className={promptCard + ' pointer-events-auto max-h-[70dvh] w-full max-w-sm overflow-y-auto shadow-2xl outline-none'}>
        {alerts.length > 1 && <p className="text-xs font-bold uppercase tracking-wide text-[#B8A77A]">
          {t('alert_popup_count').replace('{n}', '1').replace('{total}', String(alerts.length))}</p>}
        <h2 id={titleId} className={promptTitle}>{current.title}</h2>
        <p id={bodyId} className="whitespace-pre-line text-sm leading-relaxed text-[#E7E6DF]">{current.message}</p>
        {failed && <p role="alert" className="text-sm font-semibold text-[#FFB4AB]">{t('alert_popup_error')}</p>}
        <div className="flex flex-wrap gap-2">
          {destination !== pathname && <button type="button" className={promptPrimary} disabled={busy} onClick={() => void done(true)}>
            {t('alert_popup_open')}</button>}
          <button type="button" className={destination !== pathname ? promptSecondary : promptPrimary} disabled={busy}
            onClick={() => void done(false)}>{t(failed ? 'alert_popup_retry' : 'alert_popup_got_it')}</button>
        </div>
      </section>
    </div>, document.body)
}
