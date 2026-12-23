import { useRef, useState } from 'react'
import { renderSms } from '../../../supabase/functions/_shared/smsCopy'
import { useApp } from '../../context/AppContext'
import { useAppUpdateWork } from '../../hooks/useAppUpdateWork'
import { sendInstallLink } from '../../lib/smsInstallApi'
import { useTranslation } from '../../lib/useTranslation'
import { LinkShareActions } from '../invites/LinkShareActions'
import { setupButton, setupPrimary } from './styles'

/** Requires the supervisor to review the cleaner's message before queuing it. */
export function TextInstallLink({ cleanerId, displayId, language }: {
  cleanerId: string; displayId: string; language: string | null
}) {
  const t = useTranslation()
  const { isOnline } = useApp()
  const [reviewing, setReviewing] = useState(false)
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState<string>()
  const sending = useRef(false)
  useAppUpdateWork(reviewing || busy)

  async function confirm() {
    if (sending.current || !reviewing || !isOnline) return
    sending.current = true
    setBusy(true)
    try {
      setMessage(await sendInstallLink(cleanerId))
    } catch {
      setMessage('sms_install_error')
    } finally {
      setReviewing(false)
      sending.current = false
      setBusy(false)
    }
  }

  return <section className="space-y-3 rounded-xl border border-[#D0CFCA] bg-white p-4">
    {reviewing ? <>
      <p className="text-sm font-semibold">{t('sms_install_review')}</p>
      <blockquote lang={language === 'es' || language === 'pt' ? language : 'en'}
        className="break-words rounded-lg bg-[#F4F4EE] p-3 text-sm text-[#1A1C19]">
        {renderSms('install_link', { display_id: displayId }, language)}
      </blockquote>
      <p className="text-sm">{t('sms_install_cost')}</p>
      <div className="flex flex-wrap gap-2">
        <button type="button" className={setupPrimary} disabled={busy || !isOnline} onClick={() => void confirm()}>
          {t(busy ? 'submitting' : 'sms_install_confirm')}
        </button>
        <button type="button" className={setupButton} disabled={busy} onClick={() => setReviewing(false)}>{t('sv_schedule_cancel')}</button>
      </div>
    </> : <button type="button" className={setupButton} disabled={!isOnline} onClick={() => { setMessage(undefined); setReviewing(true) }}>
      {t('sms_install_button')}
    </button>}
    {message && <p role={message === 'sms_install_queued' ? 'status' : 'alert'} className={message === 'sms_install_queued' ? 'rounded-lg bg-[#E4EAE3] p-3 text-sm text-[#2F4A3D]' : 'rounded-lg bg-[#F4F4EE] p-3 text-sm text-[#434B4D]'}>{t(message)}</p>}
    <LinkShareActions includeSms={false} url="https://app.mrbrushandco.co.uk/install" message={renderSms('install_link', { display_id: displayId }, language)} />
  </section>
}
