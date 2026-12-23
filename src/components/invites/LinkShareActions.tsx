import { useState } from 'react'
import { useTranslation } from '../../lib/useTranslation'
import { isAppleMobile } from '../../lib/installApp'
import { invitePrimary } from './styles'

const secondary = 'flex min-h-14 items-center justify-center gap-2 rounded-xl bg-[#2F4A3D] px-3 py-3 text-center font-semibold text-white focus-visible:outline-2 focus-visible:outline-[#B8A77A]'

export function LinkShareActions({ url, message, includeSms = true }: { url: string; message: string; includeSms?: boolean }) {
  const t = useTranslation()
  const [copied, setCopied] = useState(false)
  const [failed, setFailed] = useState(false)
  const encoded = encodeURIComponent(message)
  async function copy() {
    try { await navigator.clipboard.writeText(url); setCopied(true); setFailed(false) }
    catch { setFailed(true) }
  }
  return <div className="space-y-3">
    <button type="button" className={invitePrimary + ' flex items-center justify-center gap-2'} onClick={() => void copy()}>
      <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><rect x="8" y="8" width="12" height="12" rx="2" /><path d="M16 8V4H4v12h4" /></svg>
      {t(copied ? 'invite_copied' : 'invite_copy_link')}
    </button>
    <div className={includeSms ? "grid grid-cols-2 gap-2" : "grid"}>
      <a href={'https://wa.me/?text=' + encoded} target="_blank" rel="noopener noreferrer" className={secondary}>
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><path d="M21 11.5a9 9 0 0 1-13 8L3 21l1.5-5A9 9 0 1 1 21 11.5Z" /><path d="m8 8 2 3-1 1 3 3 2-1 2 2" /></svg>WhatsApp
      </a>
      {includeSms && <a href={'sms:' + (isAppleMobile() ? '&' : '?') + 'body=' + encoded} className={secondary}>
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><path d="M3 4h18v13H8l-5 4Z" /><path d="M7 9h10M7 13h7" /></svg>{t('invite_share_sms')}
      </a>}
    </div>
    {failed && <p role="alert">{t('invite_error')}</p>}
  </div>
}
