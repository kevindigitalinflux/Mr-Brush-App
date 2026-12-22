import { useId, useState } from 'react'
import { useTranslation } from '../../lib/useTranslation'
import { inviteField, inviteInput } from './styles'

export function InviteStationSearch({ stations, value, onChange }: {
  stations: { id: string; name: string }[]; value: string | null; onChange(value: string | null): void
}) {
  const t = useTranslation()
  const id = useId()
  const [query, setQuery] = useState('')
  const selected = stations.find(station => station.id === value)
  const matches = query.trim() ? stations.filter(station => station.name.toLowerCase().includes(query.trim().toLowerCase())).slice(0, 30) : []
  return <div className={inviteField}>
    <label htmlFor={id}>{t('cover_station_search')}</label>
    {selected ? <div className="flex items-center justify-between gap-2 rounded-lg border p-2">
      <span>{selected.name}</span><button type="button" className="min-h-12 underline" onClick={() => { onChange(null); setQuery('') }}>{t('invite_clear')}</button>
    </div> : <>
      <input id={id} className={inviteInput} type="search" value={query} onChange={event => setQuery(event.target.value)} />
      {query.trim() && <ul className="max-h-64 overflow-y-auto rounded-lg border">
        {matches.map(station => <li key={station.id}><button type="button" className="min-h-12 w-full border-b px-3 text-left" onClick={() => { onChange(station.id); setQuery('') }}>{station.name}</button></li>)}
        {!matches.length && <li className="p-3" role="status">{t('cover_station_empty')}</li>}
      </ul>}
    </>}
  </div>
}
