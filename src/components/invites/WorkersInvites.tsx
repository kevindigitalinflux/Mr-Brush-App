import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { useApp } from '../../context/AppContext'
import { useTranslation } from '../../lib/useTranslation'
import { supabase } from '../../lib/supabase'
import { inviteRpc } from '../../lib/staffInvites'
import { PendingSupervisors } from './PendingSupervisors'
import { InviteSheet } from './InviteSheet'
import { inviteCard, invitePrimary } from './styles'

type InviteRow = { id: string; kind: string; label: string | null; state: string; uses: number; max_uses: number;
  expires_at: string; signups: string[]; phone_differs_from_pool: boolean }
type NewStaff = { profile_id: string; display_id: string; full_name: string; right_to_work_recorded: boolean;
  english_level: number | null; english_level_source: string | null }
export function WorkersInvites() {
  const { user } = useApp()
  const t = useTranslation()
  const [data, setData] = useState<{ shared: boolean; invites: InviteRow[]; staff: NewStaff[]; supervisors: { id: string; full_name: string; display_id: string }[] }>()
  const [open, setOpen] = useState(false)
  const [list, setList] = useState(false)
  const [error, setError] = useState(false)
  const [revision, setRevision] = useState(0)
  const [busy, setBusy] = useState<string>()
  useEffect(() => {
    let active = true
    void Promise.all([
      inviteRpc<{ can_shared: boolean; can_reset_supervisors: boolean }>('staff_invite_permissions'),
      inviteRpc<InviteRow[]>('supervisor_list_staff_invites'),
      inviteRpc<NewStaff[]>('supervisor_unassigned_new_staff'),
    ]).then(async ([permissions, invites, staff]) => {
      const supervisors = permissions.can_reset_supervisors && user?.company_id
        ? await supabase.from('profiles').select('id, full_name, display_id').eq('company_id', user.company_id).eq('role', 'supervisor').eq('is_active', true)
        : { data: [], error: null }
      if (supervisors.error) throw new Error('supervisor_list_failed')
      if (active) { setData({ shared: permissions.can_shared, invites, staff, supervisors: supervisors.data ?? [] }); setError(false) }
    })
      .catch(() => { if (active) setError(true) })
    return () => { active = false }
  }, [user?.id, user?.company_id, revision])
  const reload = () => setRevision(value => value + 1)
  if (!data) return error ? <p role="alert">{t('invite_error')}</p> : <p role="status">{t('invite_loading')}</p>
  return <div className="mb-5 space-y-3">
    {data.shared && <PendingSupervisors onActivated={reload} />}
    <button className={invitePrimary} type="button" onClick={() => setOpen(true)}>{t('invite_title')}</button>
    {open && <InviteSheet shared={data.shared} close={() => setOpen(false)} onCreated={reload} />}
    {!!data.staff.length && <section className={inviteCard}><h2 className="font-bold">{t('invite_waiting')}</h2>
      <p className="text-sm">{t('invite_assign_hint')}</p>
      {data.staff.map(person => <Link className="block rounded-lg border border-[#D0CFCA] p-3" key={person.profile_id} to={'/supervisor/workers/' + person.profile_id}>
        <p className="font-semibold">{person.full_name} · {person.display_id}</p>
        {!person.right_to_work_recorded && <span className="mt-1 inline-block rounded-full bg-[#FFF3D1] px-2 py-1 text-xs text-[#6F613A]">{t('invite_rtw')}</span>}
        {person.english_level && person.english_level_source === 'self' && <p className="text-sm">{t('invite_self')} · {person.english_level}/5</p>}
      </Link>)}
    </section>}
    {!!data.supervisors.length && <section className={inviteCard}>
      <h2 className="font-bold">{t('invite_reset')}</h2>
      {data.supervisors.map(person => <Link key={person.id} className="block min-h-12 underline" to={'/supervisor/workers/' + person.id}>
        {person.full_name} · {person.display_id}
      </Link>)}
    </section>}
    <section className={inviteCard}>
      <button type="button" className="min-h-12 w-full text-left font-bold" aria-expanded={list} onClick={() => { setList(!list); if (!list) reload() }}>{t('invite_list')}</button>
      {list && (data.invites.length ? data.invites.map(row => <div key={row.id} className="space-y-2 border-t border-[#D0CFCA] pt-3">
        <p className="font-semibold">{row.label ?? t(row.kind === 'shared' ? 'invite_shared' : row.kind === 'reset' ? 'invite_reset' : 'invite_personal')}</p>
        <span className="inline-block rounded-full bg-[#E3E3DD] px-2 py-1 text-sm">{t('invite_' + row.state)}</span>
        <p className="text-sm">{row.uses}/{row.max_uses} · {new Date(row.expires_at).toLocaleString()}</p>
        {!!row.signups?.length && <p className="text-sm">{row.signups.join(', ')}</p>}
        {row.phone_differs_from_pool && <p className="text-sm text-[#6F613A]">{t('invite_pool_mismatch')}</p>}
        {row.state === 'active' && (row.kind !== 'shared' || data.shared) && <button className="min-h-12 underline" type="button" disabled={!!busy} onClick={() => {
          setBusy(row.id)
          void inviteRpc('supervisor_cancel_staff_invite', { p_invite_id: row.id })
            .then(reload).catch(() => setError(true)).finally(() => setBusy(undefined))
        }}>{t(row.kind === 'shared' ? 'invite_off' : 'invite_cancel')}</button>}
      </div>) : <p>{t('invite_empty')}</p>)}
    </section>
    {error && <p role="alert">{t('invite_error')}</p>}
  </div>
}
