import { useTranslation } from '../../lib/useTranslation'
import type { Language } from '../../lib/i18n'
import type { InviteLink } from '../../lib/staffInvites'
import { inviteInput } from './styles'
import { LinkShareActions } from './LinkShareActions'

export function InviteConfirmation({ link, language, label, reset = false }: {
  link: InviteLink; language: Language; label: string; reset?: boolean
}) {
  const t = useTranslation()
  const messageT = useTranslation(language)
  const url = 'https://app.mrbrushandco.co.uk/join/' + link.token
  const message = messageT(reset ? 'invite_reset_message' : 'invite_message').replace('{link}', url)
  return <div className="space-y-4 rounded-xl border border-[#D0CFCA] p-4">
    <h3 className="font-['Poppins',sans-serif] font-semibold">{label}</h3>
    <p className="text-sm">{t('invite_expiry_label')} {new Date(link.expires_at).toLocaleString()}</p>
    <label className="block space-y-2 text-sm font-semibold">{t('invite_link_label')}<input className={inviteInput} aria-label={t('invite_link_label')} readOnly value={url} onFocus={event => event.currentTarget.select()} /></label>
    <LinkShareActions url={url} message={message} />
    <textarea className={inviteInput} rows={4} readOnly value={message} aria-label={t('invite_message')} onFocus={event => event.currentTarget.select()} />
  </div>
}
