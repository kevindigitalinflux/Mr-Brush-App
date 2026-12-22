import { useEffect, useState } from 'react'
import { useTranslation } from '../../lib/useTranslation'
import { inviteRpc, type InviteLink } from '../../lib/staffInvites'
import { InviteConfirmation } from './InviteConfirmation'
import { InviteHelp } from './InviteHelp'
import { inviteCard, invitePrimary } from './styles'
import { useAppUpdateWork } from '../../hooks/useAppUpdateWork'

export function ResetLink({ profileId, role }: { profileId: string; role: string }) {
  const t = useTranslation()
  const [allowed, setAllowed] = useState(role === 'cleaner')
  const [link, setLink] = useState<InviteLink>()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(false)
  useAppUpdateWork(busy || Boolean(link))
  useEffect(() => {
    if (role !== 'supervisor') return
    let active = true
    void inviteRpc<{ can_reset_supervisors: boolean }>('staff_invite_permissions')
      .then(value => { if (active) setAllowed(value.can_reset_supervisors) }).catch(() => undefined)
    return () => { active = false }
  }, [role])
  if (!allowed) return null
  return <section className={inviteCard}>
    <h2 className="font-bold">{t('invite_reset')}</h2>
    <InviteHelp kind="reset" />
    {link ? <><InviteConfirmation link={link} language={link.language ?? 'en'} label={link.full_name ?? link.display_id ?? ''} reset />
      <button type="button" className="min-h-12 underline" onClick={() => setLink(undefined)}>{t('invite_close')}</button></> :
      <button disabled={busy} type="button" className={invitePrimary} onClick={() => {
        setBusy(true); setError(false)
        void inviteRpc<InviteLink>('supervisor_create_reset_link', { p_profile_id: profileId })
          .then(setLink).catch(() => setError(true)).finally(() => setBusy(false))
      }}>{t('invite_create')}</button>}
    {error && <p role="alert">{t('invite_error')}</p>}
  </section>
}
