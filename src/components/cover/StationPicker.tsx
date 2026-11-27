import { useId, useState } from 'react'
import type { Station } from '../../lib/cover'
import { useTranslation } from '../../lib/useTranslation'
import { coverField, coverInput } from './coverStyles'

/** Filters station names and lines, while keeping a real station ID as the field value. */
export function StationPicker({ label, stations, value, onChange }: {
  label: string; stations: Station[]; value: string | null; onChange: (id: string | null) => void
}) {
  const t = useTranslation()
  const id = useId()
  const [search, setSearch] = useState('')
  const query = search.trim().toLocaleLowerCase()
  const matches = stations.filter((station) => station.id === value
    || `${station.name} ${station.lines}`.toLocaleLowerCase().includes(query))
  return (
    <div className={coverField}>
      <label htmlFor={`${id}-list`}>{label}</label>
      <input className={coverInput} type="search" aria-label={t('cover_station_search')} placeholder={t('cover_station_search')}
        value={search} onChange={(event) => setSearch(event.target.value)} />
      <select id={`${id}-list`} className={coverInput} value={value ?? ''}
        onChange={(event) => onChange(event.target.value || null)}>
        <option value="">{t('cover_not_recorded')}</option>
        {matches.map((station) => <option value={station.id} key={station.id}>{station.name}</option>)}
      </select>
      {matches.length === 0 && <p className="font-normal" role="status">{t('cover_station_empty')}</p>}
    </div>
  )
}
