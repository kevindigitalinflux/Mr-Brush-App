import { useAppUpdateWork } from '../../hooks/useAppUpdateWork'
import { useState, type FormEvent } from 'react'
import { logCoverError, type CoverRequestDetail, type Station } from '../../lib/cover'
import { useTranslation } from '../../lib/useTranslation'
import { StationPicker } from './StationPicker'
import { coverError, coverHeading, coverPanel, coverPrimary, coverSecondary } from './coverStyles'

/** Shows the request, facility station control and affected zones by date. */
export function CoverRequestSummary({ detail, stations, savingStation, selectionBusy, onSaveStation }: {
  detail: CoverRequestDetail; stations: Station[]; savingStation: boolean; selectionBusy: boolean
  onSaveStation: (facilityId: string, stationId: string | null) => Promise<void>
}) {
  const t = useTranslation()
  const { request, facility_name, facility_station, facility_station_id, absent_name, jobs, zones } = detail
  const jobDates = new Map(jobs.map((job) => [job.id, job.scheduled_date]))
  const dates = new Map<string, (typeof zones)[number][]>()
  for (const zone of zones) {
    const date = zone.job_id === null ? zone.projected_date : jobDates.get(zone.job_id)
    if (!date) continue
    const grouped = dates.get(date) ?? []
    grouped.push(zone)
    dates.set(date, grouped)
  }

  const stationEditor = <FacilityStationEditor stationId={facility_station_id} stations={stations} saving={savingStation}
    selectionBusy={selectionBusy} onSave={(stationId) => onSaveStation(request.facility_id, stationId)} />

  return (<>
    {facility_station_id === null && <section className="space-y-3 rounded-[12px] border border-[#B8A77A] bg-[#F5F4EF] p-4 sm:p-6">
      <p className="text-sm font-semibold text-[#1A1C19]">{t('cover_facility_station_needed')}</p>
      {stationEditor}
    </section>}
    <div className="grid items-start gap-4 lg:grid-cols-2">
      <section className={`${coverPanel} space-y-2`}>
        <h2 className={`${coverHeading} break-words`}>{absent_name} · {facility_name}</h2>
        <p>{request.start_date}{request.end_date !== request.start_date && ` – ${request.end_date}`}</p>
        <p className="text-sm text-[#434B4D]">{t(`cover_status_${request.status}`)} · {t(`cover_reason_${request.reason_code}`)}</p>
        {request.reason_note && <p className="whitespace-pre-wrap break-words text-sm">{request.reason_note}</p>}
        <dl className="grid grid-cols-2 gap-x-3 gap-y-1 text-sm">
          {facility_station_id !== null && <><dt className="font-semibold">{t('cover_facility_station')}</dt><dd>{facility_station}</dd></>}
          <dt className="font-semibold">{t('cover_paid_hours')}</dt><dd>{request.paid_hours ?? t('cover_not_recorded')}</dd>
          <dt className="font-semibold">{t('cover_hourly_rate')}</dt><dd>{request.hourly_rate === null
            ? t('cover_not_recorded') : `£${request.hourly_rate.toFixed(2)}`}</dd>
        </dl>
        {facility_station_id !== null && stationEditor}
      </section>
      <section className={`${coverPanel} space-y-2`}>
        <h2 className={coverHeading}>{t('cover_zones')}</h2>
        {dates.size === 0 ? <p className="text-sm">{t('cover_zones_empty')}</p> :
          [...dates].sort(([a], [b]) => a.localeCompare(b)).map(([date, group]) => (
            <div key={date} className="border-t border-[#D5D5CF] pt-2">
              <h3 className="text-sm font-semibold">{date}</h3>
              <ul className="list-disc space-y-1 pl-5 text-sm">
                {group.map((zone) => (
                  <li className="break-words" key={zone.id}>
                    {zone.zone_name}
                    {zone.job_id === null && (
                      <span className="ml-2 inline-block rounded-full bg-[#F4F4EE] px-2 py-0.5 text-xs font-semibold text-[#434B4D]">
                        {t('cover_zones_weekly_schedule')}
                      </span>
                    )}
                  </li>
                ))}
              </ul>
            </div>
          ))}
      </section>
    </div>
  </>
  )
}

function FacilityStationEditor({ stationId, stations, saving, selectionBusy, onSave }: {
  stationId: string | null; stations: Station[]; saving: boolean; selectionBusy: boolean
  onSave: (stationId: string | null) => Promise<void>
}) {
  const t = useTranslation()
  const [editing, setEditing] = useState(false)
  const [draft, setDraft] = useState(stationId)
  useAppUpdateWork(saving || (editing && draft !== stationId))
  const [failed, setFailed] = useState(false)

  async function save(event: FormEvent) {
    event.preventDefault()
    setFailed(false)
    try {
      await onSave(draft)
    } catch (err) {
      logCoverError('save facility station', err)
      setFailed(true)
    }
  }

  if (!editing) return (
    <button className={coverSecondary} type="button" onClick={() => { setDraft(stationId); setEditing(true) }}>
      {t(stationId === null ? 'cover_set_facility_station' : 'cover_change_facility_station')}
    </button>
  )

  return (
    <form onSubmit={save} className="pt-2">
      <fieldset disabled={saving} className="space-y-3">
        <StationPicker label={t('cover_facility_station')} stations={stations} value={draft} onChange={setDraft} />
        {failed && <p role="alert" className={coverError}>{t('cover_station_save_error')}</p>}
        <div className="flex flex-wrap gap-2">
          <button type="submit" className={coverPrimary} disabled={selectionBusy || draft === stationId}>
            {t(saving ? 'cover_saving' : 'cover_save_station')}
          </button>
          <button type="button" className={coverSecondary} onClick={() => { setFailed(false); setEditing(false) }}>
            {t('cover_cancel')}
          </button>
        </div>
      </fieldset>
    </form>
  )
}
