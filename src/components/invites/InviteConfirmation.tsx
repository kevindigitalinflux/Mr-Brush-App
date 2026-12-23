import { useState } from 'react'
import { useTranslation } from '../../lib/useTranslation'
import type { Language } from '../../lib/i18n'
import type { InviteLink } from '../../lib/staffInvites'
import { inviteInput, invitePrimary } from './styles'

export function InviteConfirmation({ link, language, label, reset = false }: {
  link: InviteLink; language: Language; label: string; reset?: boolean
}) {
  const t = useTranslation()
  const messageT = useTranslation(language)
  const [copied, setCopied] = useState('')
  const [failed, setFailed] = useState(false)
  const url = 'https://app.mrbrushandco.co.uk/join/' + link.token
  const message = messageT(reset ? 'invite_reset_message' : 'invite_message').replace('{link}', url)
  async function copy(value: string, type: string) {
    try { await navigator.clipboard.writeText(value); setCopied(type); setFailed(false) }
    catch { setFailed(true) }
  }
  return <div className="space-y-3 rounded-xl border border-[#B8A77A] p-3">
    <p className="font-bold">{label}</p>
    <p className="text-sm">{t('invite_expiry_label')} {new Date(link.expires_at).toLocaleString()}</p>
    <label className="block text-sm font-semibold">{t('invite_link_label')}<input className={inviteInput} aria-label={t('invite_link_label')} readOnly value={url} onFocus={event => event.currentTarget.select()} /></label>
    <button type="button" className={invitePrimary} onClick={() => void copy(url,'url')}>{t(copied === 'url' ? 'invite_copied' : 'invite_copy')}</button>
    <textarea className={inviteInput} rows={4} readOnly value={message} aria-label={t('invite_message')} onFocus={event => event.currentTarget.select()} />
    <button className="min-h-12 w-full rounded-lg border border-[#D0CFCA]" type="button" onClick={() => void copy(message,'message')}>{t(copied === 'message' ? 'invite_copied' : 'invite_copy')} · WhatsApp / SMS</button>
    {failed && <p role="alert">{t('invite_error')}</p>}
  </div>
}
