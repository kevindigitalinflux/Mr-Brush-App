import type { Station, CoverLocation } from '../../lib/cover'
import { useTranslation } from '../../lib/useTranslation'
import { StationPicker } from './StationPicker'
import { coverField, coverFields, coverInput } from './coverStyles'

/** Records a station or an area, with optional coordinates for area-based ranking. */
export function CoverLocationFields({ value, stations, onChange }: {
  value: CoverLocation; stations: Station[]; onChange: (change: Partial<CoverLocation>) => void
}) {
  const t = useTranslation()
  return (
    <fieldset className="space-y-3 rounded-[8px] border border-[#D5D5CF] p-3">
      <legend className="px-1 text-sm font-semibold">{t('cover_station_or_area')}</legend>
      <div className={coverFields}>
        <StationPicker label={t('cover_nearest_station')} stations={stations} value={value.nearest_station_id}
          onChange={(id) => onChange({ nearest_station_id: id })} />
        <label className={coverField}>{t('cover_area_name')}
          <input className={coverInput} maxLength={120} value={value.area_label ?? ''}
            onChange={(event) => onChange({ area_label: event.target.value || null })} />
        </label>
        <label className={coverField}>{t('cover_area_latitude')}
          <input className={coverInput} type="number" inputMode="decimal" step="any" min={-90} max={90}
            defaultValue={value.area_latitude ?? ''} required={value.area_longitude !== null}
            onChange={(event) => onChange({ area_latitude: event.target.value ? event.target.valueAsNumber : null })} />
        </label>
        <label className={coverField}>{t('cover_area_longitude')}
          <input className={coverInput} type="number" inputMode="decimal" step="any" min={-180} max={180}
            defaultValue={value.area_longitude ?? ''} required={value.area_latitude !== null}
            onChange={(event) => onChange({ area_longitude: event.target.value ? event.target.valueAsNumber : null })} />
        </label>
      </div>
      <p className="text-xs text-[#434B4D]">{t('cover_area_help')}</p>
    </fieldset>
  )
}
