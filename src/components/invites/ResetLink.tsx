import { useEffect, useState } from 'react'
import { useApp } from '../../context/AppContext'
import { useTranslation } from '../../lib/useTranslation'
import { inviteRpc, type InviteLink } from '../../lib/staffInvites'
import { InviteConfirmation } from './InviteConfirmation'
import { InviteHelp } from './InviteHelp'
import { InviteDisclosure } from './InviteDisclosure'
import { invitePrimary } from './styles'
import { useAppUpdateWork } from '../../hooks/useAppUpdateWork'
import type { InviteRow } from './InviteList'

export function ResetLinkFlow({ profileId, onCreated }: { profileId: string; onCreated?(): void }) {
  const t = useTranslation()
  const [link, setLink] = useState<InviteLink>()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(false)
  useAppUpdateWork(busy || Boolean(link))
  return <div className="space-y-3">
    <InviteHelp kind="reset" />
    {link ? <><InviteConfirmation link={link} language={link.language ?? 'en'} label={link.full_name ?? link.display_id ?? ''} reset />
      <button type="button" className="min-h-12 rounded-xl border border-[#D0CFCA] px-3" onClick={() => setLink(undefined)}>{t('invite_close')}</button></> :
      <button disabled={busy} type="button" className={invitePrimary} onClick={() => {
        setBusy(true); setError(false)
        void inviteRpc<InviteLink>('supervisor_create_reset_link', { p_profile_id: profileId })
          .then(value => { setLink(value); onCreated?.() }).catch(() => setError(true)).finally(() => setBusy(false))
      }}>{t('invite_create_reset')}</button>}
    {error && <p role="alert">{t('invite_error')}</p>}
  </div>
}

export function ResetLink({ profileId, role, displayId }: { profileId: string; role: string; displayId: string }) {
  const t = useTranslation()
  const { user } = useApp()
  const [allowed, setAllowed] = useState(role === 'cleaner' || role === 'replacement_cleaner')
  const [count, setCount] = useState(0)
  const [revision, setRevision] = useState(0)
  useEffect(() => {
    if (role !== 'supervisor') return
    let active = true
    void inviteRpc<{ can_reset_supervisors: boolean }>('staff_invite_permissions')
      .then(value => { if (active) setAllowed(value.can_reset_supervisors) }).catch(() => undefined)
    return () => { active = false }
  }, [role])
  useEffect(() => {
    if (!allowed) return
    let active = true
    void inviteRpc<InviteRow[]>('supervisor_list_staff_invites').then(rows => {
      if (active) setCount(rows.filter(row => row.kind === 'reset' && row.state === 'active' && row.target_display_id === displayId).length)
    }).catch(() => { if (active) setCount(0) })
    return () => { active = false }
  }, [allowed, displayId, revision])
  if (!allowed) return null
  return <InviteDisclosure title={t('invite_reset')} description={t('invite_reset_description')} reset count={count || undefined}
    storageKey={'worker-reset:' + user?.id + ':' + profileId}>
    <ResetLinkFlow profileId={profileId} onCreated={() => setRevision(value => value + 1)} />
  </InviteDisclosure>
}
