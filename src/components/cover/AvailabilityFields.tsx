import { coverWeekdays, type ContactInput, type SmsLanguage } from '../../lib/cover'
import { useTranslation } from '../../lib/useTranslation'
import { coverField, coverFields, coverInput } from './coverStyles'

/** Edits weekday availability and a single optional time window. */
export function AvailabilityFields({ value, onChange }: {
  value: ContactInput; onChange: (fields: Partial<ContactInput>) => void
}) {
  const t = useTranslation()
  const days = value.availability_days ?? []
  return (
    <fieldset className="space-y-3 rounded-[8px] border border-[#D5D5CF] p-3">
      <legend className="px-1 text-sm font-semibold">{t('cover_availability')}</legend>
      <label className={coverField}>
        {t('cover_preferred_language')}
        <select className={coverInput} value={value.preferred_sms_language}
          onChange={(event) => onChange({ preferred_sms_language: event.target.value as SmsLanguage })}>
          {(['en', 'es', 'pt'] as const).map((language) => <option key={language} value={language}>{t(`cover_language_${language}`)}</option>)}
        </select>
      </label>
      <label className="flex min-h-11 items-center gap-2 text-sm">
        <input type="checkbox" checked={value.availability_days !== null}
          className="h-4 w-4 accent-[#2F4A3D]"
          onChange={(event) => onChange({ availability_days: event.target.checked ? [...coverWeekdays] : null })} />
        {t('cover_record_days')}
      </label>
      {value.availability_days !== null && <div className="flex flex-wrap gap-x-4">
        {coverWeekdays.map((day) => (
          <label key={day} className="flex min-h-11 items-center gap-2 text-sm">
            <input type="checkbox" checked={days.includes(day)} className="h-4 w-4 accent-[#2F4A3D]"
              onChange={(event) => onChange({ availability_days: event.target.checked
                ? [...days, day].sort((a, b) => a - b)
                : days.filter((current) => current !== day) })} />
            {t(`cover_day_${day}`)}
          </label>
        ))}
      </div>}
      <div className={coverFields}>
        <label className={coverField}>{t('cover_available_from')}
          <input type="time" className={coverInput} value={value.available_from?.slice(0, 5) ?? ''}
            required={!!value.available_to} onChange={(event) => onChange({ available_from: event.target.value || null })} />
        </label>
        <label className={coverField}>{t('cover_available_to')}
          <input type="time" className={coverInput} value={value.available_to?.slice(0, 5) ?? ''}
            required={!!value.available_from} onChange={(event) => onChange({ available_to: event.target.value || null })} />
        </label>
      </div>
      <label className={coverField}>{t('cover_availability_note')}
        <textarea className={coverInput} rows={2} value={value.availability_note ?? ''}
          onChange={(event) => onChange({ availability_note: event.target.value || null })} />
      </label>
      <label className="flex min-h-11 items-center gap-2 text-sm">
        <input type="checkbox" checked={value.right_to_work_checked} className="h-4 w-4 accent-[#2F4A3D]"
          onChange={(event) => onChange({ right_to_work_checked: event.target.checked })} />
        {t('cover_rtw_checked')}
      </label>
    </fieldset>
  )
}
