import { useEffect, useState } from 'react'
import { useTranslation } from '../../lib/useTranslation'
import { inviteRpc } from '../../lib/staffInvites'
import { SupervisorFacilities } from './SupervisorFacilities'
import { inviteCard, invitePrimary } from './styles'

type Pending = { profile_id: string; display_id: string; full_name: string; created_at: string }

export function PendingSupervisors({ onActivated }: { onActivated(): void }) {
  const t = useTranslation()
  const [rows, setRows] = useState<Pending[]>()
  const [error, setError] = useState(false)
  const [busy, setBusy] = useState<string>()
  const [confirm, setConfirm] = useState<string>()
  const [facilities, setFacilities] = useState<string>()
  useEffect(() => {
    let active = true
    void inviteRpc<Pending[]>('manager_pending_supervisors').then(value => { if (active) setRows(value) })
      .catch(() => { if (active) setError(true) })
    return () => { active = false }
  }, [])
  return <section className={inviteCard}>
    <h2 className="font-bold">{t('invite_pending_supervisors')}</h2>
    {!rows && !error && <p role="status">{t('invite_loading')}</p>}
    {rows?.length === 0 && <p>{t('invite_pending_empty')}</p>}
    {rows?.map(row => <div key={row.profile_id} className="space-y-2 border-t pt-3">
      <p className="font-semibold">{row.full_name} · {row.display_id}</p>
      <p className="text-sm">{new Date(row.created_at).toLocaleString()}</p>
      <button type="button" className={invitePrimary} disabled={!!busy} onClick={() => setConfirm(row.profile_id)}>{t('invite_activate')}</button>
      {confirm === row.profile_id && <div className="space-y-2">
        <p>{t('invite_activate_confirm')}</p>
        <button type="button" className={invitePrimary} disabled={!!busy} onClick={() => {
          setBusy(row.profile_id); setError(false)
          void inviteRpc('manager_activate_supervisor', { p_profile_id: row.profile_id }).then(() => {
            setRows(previous => previous?.filter(candidate => candidate.profile_id !== row.profile_id)); setConfirm(undefined); onActivated()
          }).catch(() => setError(true)).finally(() => setBusy(undefined))
        }}>{t('invite_activate')}</button>
        <button type="button" className="min-h-12 underline" onClick={() => setConfirm(undefined)}>{t('invite_close')}</button>
      </div>}
      <button type="button" className="min-h-12 underline" aria-expanded={facilities === row.profile_id} onClick={() => setFacilities(facilities === row.profile_id ? undefined : row.profile_id)}>{t('invite_facilities')}</button>
      {facilities === row.profile_id && <SupervisorFacilities profileId={row.profile_id} />}
    </div>)}
    {error && <p role="alert">{t('invite_error')}</p>}
  </section>
}
