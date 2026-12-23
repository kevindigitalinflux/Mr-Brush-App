import { useEffect, useState } from 'react'
import { inviteRpc } from '../../lib/staffInvites'
import { useTranslation } from '../../lib/useTranslation'
import { useAppUpdateWork } from '../../hooks/useAppUpdateWork'
import { inviteCard, inviteField, inviteInput, invitePrimary } from './styles'

type Facility = { id: string; name: string; assigned: boolean; expected_hours: number | null }
type CleanerSetup = { contract_type: string | null; supervisor_id: string | null; right_to_work_checked_at: string | null;
  supervisors: { id: string; display_id: string; full_name: string }[]; facilities: Facility[] }

function RightToWork({ profileId, initial }: { profileId: string; initial: string | null }) {
  const t = useTranslation()
  const [checked, setChecked] = useState(initial)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(false)
  useAppUpdateWork(busy)
  async function update() {
    setBusy(true); setError(false)
    try {
      await inviteRpc('manager_set_right_to_work', { p_profile_id: profileId, p_checked: !checked })
      const fresh = await inviteRpc<CleanerSetup>('manager_cleaner_setup', { p_profile_id: profileId })
      setChecked(fresh.right_to_work_checked_at)
    } catch (err) { console.error('Right to work update failed', err); setError(true) }
    finally { setBusy(false) }
  }
  return <section className={inviteCard}>
    <h2 className="font-['Poppins',sans-serif] font-semibold">{t('work_rtw_title')}</h2>
    <p className="font-semibold">{checked ? t('work_rtw_checked').replace('{date}', new Date(checked).toLocaleDateString()) : t('work_rtw_unrecorded')}</p>
    <p className="text-sm text-[#434B4D]">{t('work_rtw_help')}</p>
    <button type="button" className={invitePrimary} disabled={busy} onClick={() => void update()}>{t(checked ? 'work_rtw_undo' : 'work_rtw_mark')}</button>
    {error && <p role="alert" className="text-sm text-[#BA1A1A]">{t('work_rtw_error')}</p>}
  </section>
}

function WorkSetupForm({ profileId, data }: { profileId: string; data: CleanerSetup }) {
  const t = useTranslation()
  const [supervisor, setSupervisor] = useState(data.supervisor_id ?? '')
  const [hours, setHours] = useState<Record<string,string>>(() => Object.fromEntries(data.facilities.filter(f => f.assigned).map(f => [f.id, String(f.expected_hours ?? 8)])))
  const [busy, setBusy] = useState(false)
  const [dirty, setDirty] = useState(false)
  const [message, setMessage] = useState('')
  useAppUpdateWork(busy || dirty)
  const valid = Object.values(hours).every(value => value.trim() && Number.isFinite(Number(value)) && Number(value) >= 0.5 && Number(value) <= 12)
  async function save() {
    if (!valid || busy) return
    setBusy(true); setMessage('')
    try {
      await inviteRpc('manager_set_cleaner_setup', { p_profile_id: profileId, p_supervisor_id: supervisor || null,
        p_facilities: Object.entries(hours).map(([facility_id, value]) => ({ facility_id, expected_hours: Number(value) })) })
      setDirty(false); setMessage('work_setup_saved')
    } catch (err) { console.error('Work setup save failed', err); setMessage('work_setup_error') }
    finally { setBusy(false) }
  }
  function change() { setDirty(true); setMessage('') }
  return <div className="space-y-3">
    <form className={inviteCard} onSubmit={event => { event.preventDefault(); void save() }}>
      <h2 className="font-['Poppins',sans-serif] font-semibold">{t('work_setup_title')}</h2>
      <label className={inviteField}>{t('work_setup_supervisor')}
        <select name="work_supervisor" aria-label={t('work_setup_supervisor')} className={inviteInput} value={supervisor} disabled={busy} onChange={event => { setSupervisor(event.target.value); change() }}>
          <option value="">{t('work_setup_no_supervisor')}</option>
          {data.supervisors.map(person => <option key={person.id} value={person.id}>{person.full_name} · {person.display_id}</option>)}
        </select>
      </label>
      <fieldset className="space-y-3" disabled={busy}>
        <legend className="font-semibold">{t('invite_facilities')}</legend>
        {!data.facilities.length && <p>{t('invite_facilities_empty')}</p>}
        {data.facilities.map(facility => <div key={facility.id} className="space-y-2 rounded-xl border border-[#D0CFCA] p-3">
          <label className="flex min-h-12 items-center gap-3"><input type="checkbox" checked={Object.hasOwn(hours, facility.id)}
            onChange={event => { const selected = event.target.checked; setHours(previous => {
              const next = { ...previous }
              if (selected) next[facility.id] = String(facility.expected_hours ?? 8)
              else delete next[facility.id]
              return next
            }); change() }} />{facility.name}</label>
          {Object.hasOwn(hours, facility.id) && <label className={inviteField}>{t('work_setup_hours')} · {facility.name}
            <input type="number" min={0.5} max={12} step="any" required className={inviteInput} value={hours[facility.id]}
              onChange={event => { setHours(previous => ({ ...previous, [facility.id]: event.target.value })); change() }} />
          </label>}
        </div>)}
      </fieldset>
      <p className="text-sm text-[#434B4D]">{t('work_setup_help')}</p>
      <button className={invitePrimary} disabled={busy || !valid}>{t('work_setup_save')}</button>
      {message && <p role={message === 'work_setup_error' ? 'alert' : 'status'}>{t(message)}</p>}
      {!dirty && supervisor && Object.keys(hours).length > 0 && <p className="text-sm text-[#2F4A3D]">{t('work_setup_ready')}</p>}
    </form>
    {data.contract_type === 'contracted' && <RightToWork profileId={profileId} initial={data.right_to_work_checked_at} />}
  </div>
}

export function CleanerWorkSetup({ profileId }: { profileId: string }) {
  const t = useTranslation()
  const [allowed, setAllowed] = useState(false)
  const [data, setData] = useState<CleanerSetup>()
  const [error, setError] = useState(false)
  useEffect(() => {
    let active = true
    void inviteRpc<{ can_shared: boolean }>('staff_invite_permissions').then(async permission => {
      if (!active || !permission.can_shared) return
      setAllowed(true)
      const setup = await inviteRpc<CleanerSetup>('manager_cleaner_setup', { p_profile_id: profileId })
      if (active) setData(setup)
    }).catch(err => { console.error('Work setup load failed', err); if (active) setError(true) })
    return () => { active = false }
  }, [profileId])
  if (!allowed) return null
  return data ? <WorkSetupForm profileId={profileId} data={data} /> : <section className={inviteCard}>
    <h2 className="font-semibold">{t('work_setup_title')}</h2>
    <p role={error ? 'alert' : 'status'}>{t(error ? 'invite_error' : 'invite_loading')}</p>
  </section>
}
