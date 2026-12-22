import { useEffect, useState } from 'react'
import { inviteRpc } from '../../lib/staffInvites'
import { useTranslation } from '../../lib/useTranslation'
import { inviteCard, invitePrimary } from './styles'

type FacilityData = { assigned: string[]; facilities: { id: string; display_id: string; name: string }[] }

export function SupervisorFacilities({ profileId }: { profileId: string }) {
  const t = useTranslation()
  const [data, setData] = useState<FacilityData>()
  const [chosen, setChosen] = useState<string[]>([])
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')
  useEffect(() => {
    let active = true
    void inviteRpc<FacilityData>('manager_supervisor_facilities', { p_profile_id: profileId })
      .then(value => { if (active) { setData(value); setChosen(value.assigned) } })
      .catch(() => { if (active) setMessage('invite_error') })
    return () => { active = false }
  }, [profileId])
  return <section className={inviteCard}>
    <h3 className="font-bold">{t('invite_facilities')}</h3>
    {!data && !message && <p role="status">{t('invite_loading')}</p>}
    {data && <>
      {!data.facilities.length && <p>{t('invite_facilities_empty')}</p>}
      {data.facilities.map(facility => <label key={facility.id} className="flex min-h-12 items-center gap-3">
        <input type="checkbox" checked={chosen.includes(facility.id)} disabled={busy} onChange={event => {
          const checked = event.target.checked
          setMessage(''); setChosen(previous => checked ? [...previous, facility.id] : previous.filter(id => id !== facility.id))
        }} />{facility.name} ({facility.display_id})
      </label>)}
      <button className={invitePrimary} disabled={busy} onClick={() => {
        setBusy(true); setMessage('')
        void inviteRpc('manager_set_supervisor_facilities', { p_profile_id: profileId, p_facility_ids: chosen })
          .then(() => setMessage('invite_facilities_saved')).catch(() => setMessage('invite_error')).finally(() => setBusy(false))
      }}>{t('invite_facilities_save')}</button>
    </>}
    {message && <p role={message === 'invite_error' ? 'alert' : 'status'}>{t(message)}</p>}
  </section>
}

export function SupervisorFacilityAccess({ profileId }: { profileId: string }) {
  const [allowed, setAllowed] = useState(false)
  useEffect(() => {
    let active = true
    void inviteRpc<{ can_shared: boolean }>('staff_invite_permissions').then(value => { if (active) setAllowed(value.can_shared) })
      .catch(() => { if (active) setAllowed(false) })
    return () => { active = false }
  }, [])
  return allowed ? <SupervisorFacilities key={profileId} profileId={profileId} /> : null
}
