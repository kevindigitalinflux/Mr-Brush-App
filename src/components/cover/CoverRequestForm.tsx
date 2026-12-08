import { useAppUpdateWork } from '../../hooks/useAppUpdateWork'
import { useState, type FormEvent } from 'react'
import { useNavigate } from 'react-router-dom'
import { coverReasons, createCoverRequest, logCoverError, type Cleaner, type Facility, type NewRequest, type Station } from '../../lib/cover'
import { todayString } from '../../lib/dateRange'
import { useTranslation } from '../../lib/useTranslation'
import { StationPicker } from './StationPicker'
import { coverError, coverField, coverFields, coverHeading, coverInput, coverPanel, coverPrimary, coverSecondary } from './coverStyles'

/** Creates a request for an active cleaner at one of the supervisor's facilities. */
export function CoverRequestForm({ facilities, cleaners, stations, onClose }: {
  facilities: Facility[]; cleaners: Cleaner[]; stations: Station[]; onClose: () => void;
}) {
  const t = useTranslation()
  const navigate = useNavigate()
  const [input, setInput] = useState<NewRequest>(() => {
    const date = todayString()
    return { p_facility_id: '', p_absent_profile_id: '', p_start_date: date, p_end_date: date,
      p_reason_code: 'other', p_reason_note: '', p_nearest_station_id: null }
  })
  const [saving, setSaving] = useState(false)
  const [initial] = useState(input)
  useAppUpdateWork(saving || input !== initial)
  const [error, setError] = useState(false)
  const facility = facilities.find((item) => item.id === input.p_facility_id)
  const update = (change: Partial<NewRequest>) => setInput((previous) => ({ ...previous, ...change }))

  async function save(event: FormEvent) {
    event.preventDefault()
    setSaving(true)
    setError(false)
    try {
      const id = await createCoverRequest(input)
      navigate(`/supervisor/absence/${id}`)
    } catch (err) {
      logCoverError('create cover request', err)
      setError(true)
      setSaving(false)
    }
  }

  if (!facilities.length || !cleaners.length) {
    return <p role="status" className={coverPanel}>{t(!facilities.length ? 'cover_no_facilities' : 'cover_workers_empty')}</p>
  }

  return (
    <form id="cover-new-request" className={`${coverPanel} space-y-4`} onSubmit={save}>
      <h2 className={coverHeading}>{t('cover_new_request')}</h2>
      <fieldset className="space-y-4 disabled:opacity-70" disabled={saving}>
        <div className={coverFields}>
          <label className={coverField}>{t('cover_facility')}
            <select className={coverInput} required value={input.p_facility_id}
              onChange={(event) => update({ p_facility_id: event.target.value, p_nearest_station_id: null })}>
              <option value="">{t('cover_choose_facility')}</option>
              {facilities.map((item) => <option value={item.id} key={item.id}>{item.name}</option>)}
            </select>
          </label>
          <label className={coverField}>{t('cover_absent_cleaner')}
            <select className={coverInput} required value={input.p_absent_profile_id}
              onChange={(event) => update({ p_absent_profile_id: event.target.value })}>
              <option value="">{t('cover_choose_cleaner')}</option>
              {cleaners.map((item) => <option value={item.id} key={item.id}>{item.full_name ?? item.display_id}</option>)}
            </select>
          </label>
          <label className={coverField}>{t('cover_start_date')}
            <input type="date" className={coverInput} required value={input.p_start_date} onChange={(event) => {
              const date = event.target.value
              update({ p_start_date: date, p_end_date: date > input.p_end_date ? date : input.p_end_date })
            }} />
          </label>
          <label className={coverField}>{t('cover_end_date')}
            <input type="date" className={coverInput} required min={input.p_start_date} value={input.p_end_date}
              onChange={(event) => update({ p_end_date: event.target.value })} />
          </label>
          <label className={coverField}>{t('cover_reason')}
            <select className={coverInput} value={input.p_reason_code}
              onChange={(event) => update({ p_reason_code: event.target.value as NewRequest['p_reason_code'] })}>
              {coverReasons.map((reason) => <option key={reason} value={reason}>{t(`cover_reason_${reason}`)}</option>)}
            </select>
          </label>
          {facility && !facility.nearest_station_id &&
            <StationPicker key={facility.id} label={t('cover_facility_station')} stations={stations}
              value={input.p_nearest_station_id} onChange={(id) => update({ p_nearest_station_id: id })} />}
        </div>
        <label className={coverField}>{t('cover_reason_note')}
          <textarea className={coverInput} rows={2} maxLength={500} value={input.p_reason_note}
            onChange={(event) => update({ p_reason_note: event.target.value })} />
        </label>
        {error && <p role="alert" className={coverError}>{t('cover_create_error')}</p>}
        <div className="flex flex-wrap gap-2">
          <button className={coverPrimary} type="submit">{t(saving ? 'cover_saving' : 'cover_create')}</button>
          <button className={coverSecondary} type="button" onClick={onClose}>{t('cover_cancel')}</button>
        </div>
      </fieldset>
    </form>
  )
}
