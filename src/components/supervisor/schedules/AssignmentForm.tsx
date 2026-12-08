import { useState, type FormEvent } from 'react'
import { useTranslation } from '../../../lib/useTranslation'
import { useAppUpdateWork } from '../../../hooks/useAppUpdateWork'
import { useScheduleAction } from '../../../hooks/useScheduleAction'
import { saveSchedule } from '../../../lib/recurringScheduleApi'
import { CleanerPicker, type Cleaner } from '../../../pages/supervisor/Jobs'
import { ScheduleForm } from './ScheduleForms'
import { scheduleInput } from './styles'

/** Adds an assignment with either, both, or neither date bound. */
export function AssignmentForm({ scheduleId, cleaners, onSaved, onCancel }: {
  scheduleId: string; cleaners: Cleaner[]; onSaved: () => Promise<void>; onCancel: () => void
}) {
  const t = useTranslation()
  const [cleaner, setCleaner] = useState('')
  const [from, setFrom] = useState('')
  const [until, setUntil] = useState('')
  const [validation, setValidation] = useState<string | null>(null)
  const action = useScheduleAction()
  useAppUpdateWork(!!(cleaner || from || until))

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!cleaner || (from && until && until < from)) {
      setValidation(!cleaner ? 'sv_schedule_cleaner_required' : 'sv_schedule_invalid_dates')
      return
    }
    setValidation(null)
    const saved = await action.run(async () => {
      await saveSchedule('add_schedule_assignment', {
        p_schedule: scheduleId, p_cleaner: cleaner, p_start: from || null, p_end: until || null,
      })
      await onSaved()
    })
    if (saved) onCancel()
  }

  return (
    <ScheduleForm title={t('sv_schedule_assign')} busy={action.busy} onSubmit={submit} onCancel={onCancel}
      error={validation ?? action.error}>
      <div role="group" aria-label={t('sv_schedule_person')} className="space-y-1">
        <p className="text-sm font-semibold">{t('sv_schedule_person')}</p>
        {!cleaners.length && <p className="text-sm">{t('sv_schedule_no_cleaners')}</p>}
        <CleanerPicker cleaners={cleaners} value={cleaner} onChange={setCleaner}
          unassignedLabel={t('sv_schedule_pick_cleaner')} searchPlaceholder={t('sv_schedule_search')} />
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="min-w-0 text-sm font-semibold">{t('sv_schedule_from')}
          <input className={scheduleInput} type="date" value={from} onChange={(event) => setFrom(event.target.value)} />
        </label>
        <label className="min-w-0 text-sm font-semibold">{t('sv_schedule_until')}
          <input className={scheduleInput} type="date" value={until} onChange={(event) => setUntil(event.target.value)} />
        </label>
      </div>
      <p className="text-xs text-[#434B4D]">{t('sv_schedule_date_hint')}</p>
    </ScheduleForm>
  )
}
