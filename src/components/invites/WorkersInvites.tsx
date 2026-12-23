import { useEffect, useState } from 'react'
import { useApp } from '../../context/AppContext'
import { useTranslation } from '../../lib/useTranslation'
import { inviteRpc } from '../../lib/staffInvites'
import { PendingSupervisors } from './PendingSupervisors'
import { InviteSheet } from './InviteSheet'
import { InviteDisclosure } from './InviteDisclosure'
import { InviteList, type InviteRow } from './InviteList'
import { ResetLinkFlow } from './ResetLink'
import { WorkerRow } from '../supervisor/WorkerRow'
import type { Worker } from '../supervisor/useWorkersData'
import { inviteCard, inviteField, inviteInput, invitePrimary } from './styles'

type NewStaff = { profile_id: string; display_id: string; full_name: string; right_to_work_recorded: boolean;
  contract_type?: string; english_level: number | null; english_level_source: string | null }
export function WorkersInvites({ workers, photos, onActivated }: { workers: Worker[]; photos: Record<string,string>; onActivated(): void }) {
  const { user } = useApp()
  const t = useTranslation()
  const [data, setData] = useState<{ shared: boolean; canResetSupervisors: boolean; invites: InviteRow[]; staff: NewStaff[] }>()
  const [open, setOpen] = useState(false)
  const [target, setTarget] = useState('')
  const [error, setError] = useState(false)
  const [revision, setRevision] = useState(0)
  useEffect(() => {
    let active = true
    void Promise.all([
      inviteRpc<{ can_shared: boolean; can_reset_supervisors: boolean }>('staff_invite_permissions'),
      inviteRpc<InviteRow[]>('supervisor_list_staff_invites'),
      inviteRpc<NewStaff[]>('supervisor_unassigned_new_staff'),
    ]).then(([permissions, invites, staff]) => {
      if (active) { setData({ shared: permissions.can_shared, canResetSupervisors: permissions.can_reset_supervisors, invites, staff }); setError(false) }
    }).catch(() => { if (active) setError(true) })
    return () => { active = false }
  }, [user?.id, user?.company_id, revision])
  const reload = () => setRevision(value => value + 1)
  const invites = data?.invites.filter(row => row.kind !== 'reset') ?? []
  const resets = data?.invites.filter(row => row.kind === 'reset') ?? []
  const eligible = workers.filter(worker => worker.is_active && (worker.role !== 'supervisor' || data?.canResetSupervisors))
  const picked = eligible.find(worker => worker.id === target)
  const count = resets.filter(row => row.state === 'active').length
  const status = !data ? <p role={error ? 'alert' : 'status'}>{t(error ? 'invite_error' : 'invite_loading')}</p> : null
  return <div className="mb-5 space-y-3">
    <InviteDisclosure title={t('invite_list')} description={t('invite_list_description')} storageKey={'workers-invites:' + user?.id}
      count={data ? invites.filter(row => row.state === 'active').length : undefined}>
      {status}
      {data && <>
        <button className={invitePrimary} type="button" onClick={() => setOpen(true)}>{t('invite_title')}</button>
        {open && <InviteSheet shared={data.shared} close={() => setOpen(false)} onCreated={reload} />}
        <InviteList rows={invites} allRows={data.invites} shared={data.shared} onChanged={reload} />
      </>}
    </InviteDisclosure>
    <InviteDisclosure title={t('invite_reset')} description={t('invite_reset_description')} storageKey={'workers-reset:' + user?.id} reset
      count={count || undefined}>
      {status}
      {data && <>
        {eligible.length ? <label className={inviteField}>{t('invite_reset_choose')}
          <select className={inviteInput} value={target} onChange={event => setTarget(event.target.value)}>
            <option value="">{t('invite_reset_choose')}</option>
            {eligible.map(worker => <option key={worker.id} value={worker.id}>{worker.full_name} · {worker.display_id}</option>)}
          </select>
        </label> : <p>{t('invite_reset_empty')}</p>}
        {picked && <ResetLinkFlow key={picked.id} profileId={picked.id} onCreated={reload} />}
        {!!resets.length && <InviteList rows={resets} shared={data.shared} onChanged={reload} />}
      </>}
    </InviteDisclosure>
    {data?.shared && <PendingSupervisors onActivated={() => { reload(); onActivated() }} />}
    {!!data?.staff.length && <section className={inviteCard}><h2 className="font-['Poppins',sans-serif] font-semibold">{t('invite_waiting')}</h2>
      <p className="text-sm">{t('invite_assign_hint')}</p>
      {data.staff.map(person => <WorkerRow key={person.profile_id} photo={photos[person.profile_id]} worker={workers.find(worker => worker.id === person.profile_id) ?? {
        id: person.profile_id, display_id: person.display_id, full_name: person.full_name, role: 'cleaner', is_active: true,
        contract_type: person.contract_type ?? null, pending: false, current_zone: null, avg_rating: null }}>
        {person.contract_type === 'contracted' && !person.right_to_work_recorded && <span className="mt-1 inline-block rounded-full bg-[#B8A77A] px-2 py-1 text-xs text-[#1A1C19]">{t('invite_rtw')}</span>}
        {person.english_level && person.english_level_source === 'self' && <p className="text-sm">{t('invite_self')} · {person.english_level}/5</p>}
      </WorkerRow>)}
    </section>}
    {error && !!data && <p role="alert">{t('invite_error')}</p>}
  </div>
}
