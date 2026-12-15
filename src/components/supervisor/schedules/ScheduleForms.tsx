import { useState, type FormEvent, type ReactNode } from 'react'
import { useTranslation } from '../../../lib/useTranslation'
import { useAppUpdateWork } from '../../../hooks/useAppUpdateWork'
import { useScheduleAction } from '../../../hooks/useScheduleAction'
import { saveSchedule, saveScheduleRule } from '../../../lib/recurringScheduleApi'
import type { ScheduleRule } from '../../../lib/recurringSchedule'
import { DayOfWeekPicker } from '../DayOfWeekPicker'
import { scheduleButton, scheduleInput, schedulePrimary } from './styles'

/** Shared visible state and controls for schedule edit forms. */
export function ScheduleForm({ children, onSubmit, onCancel, busy, error, title }: {
  children: ReactNode; onSubmit: (event: FormEvent<HTMLFormElement>) => void
  onCancel: () => void; busy: boolean; error: string | null; title: string
}) {
  const t = useTranslation()
  return (
    <form onSubmit={onSubmit} aria-label={title} className="space-y-3 rounded-xl border border-[#D0CFCA] bg-[#F4F4EE] p-4">
      <h3 className="font-['Poppins',sans-serif] text-base font-semibold">{title}</h3>
      <fieldset disabled={busy} className="space-y-3">
        {children}
        <div className="flex flex-wrap gap-2">
          <button className={schedulePrimary} type="submit">{t(busy ? 'sv_schedule_saving' : 'sv_schedule_save')}</button>
          <button className={scheduleButton} type="button" onClick={onCancel}>{t('sv_schedule_cancel')}</button>
        </div>
      </fieldset>
      {error && <p role="alert" className="text-sm text-[#BA1A1A]">{t(error)}</p>}
    </form>
  )
}

/** Creates or renames a facility schedule. */
export function ScheduleNameForm({ facilityId, schedule, onSaved, onCancel }: {
  facilityId: string; schedule?: { id: string; name: string }; onSaved: () => Promise<void>; onCancel: () => void
}) {
  const t = useTranslation()
  const [name, setName] = useState(schedule?.name ?? '')
  const [invalid, setInvalid] = useState(false)
  const action = useScheduleAction()
  useAppUpdateWork(name !== (schedule?.name ?? ''))

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!name.trim()) { setInvalid(true); return }
    const saved = await action.run(async () => {
      if (schedule) await saveSchedule('rename_recurring_schedule', { p_schedule: schedule.id, p_name: name.trim() })
      else await saveSchedule('create_recurring_schedule', { p_facility: facilityId, p_name: name.trim() })
      await onSaved()
    })
    if (saved) onCancel()
  }

  return (
    <ScheduleForm title={t(schedule ? 'sv_schedule_rename' : 'sv_schedule_add')} onSubmit={submit}
      busy={action.busy} onCancel={onCancel} error={invalid ? 'sv_schedule_name_required' : action.error}>
      <label className="block text-sm font-semibold">
        {t('sv_schedule_name')}
        <input className={scheduleInput} value={name} maxLength={80} onChange={(event) => {
          setName(event.target.value); setInvalid(false); action.clearError()
        }} />
      </label>
    </ScheduleForm>
  )
}

/** Edits the work and weekdays of a schedule zone. Assignment is managed separately. */
export function ScheduleZoneForm({ context, rule, onSaved, onCancel }: {
  context: Parameters<typeof saveScheduleRule>[0]; rule?: ScheduleRule
  onSaved: () => Promise<void>; onCancel: () => void
}) {
  const t = useTranslation()
  const [name, setName] = useState(rule?.zone_name ?? '')
  const [days, setDays] = useState(rule?.days_of_week ?? [])
  const [notes, setNotes] = useState(rule?.notes ?? '')
  const [validation, setValidation] = useState<string | null>(null)
  const action = useScheduleAction()
  useAppUpdateWork(name !== (rule?.zone_name ?? '') || notes !== (rule?.notes ?? '')
    || [...days].sort().join() !== [...(rule?.days_of_week ?? [])].sort().join())

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!name.trim() || !days.length) {
      setValidation(name.trim() ? 'sv_schedule_days_required' : 'sv_schedule_zone_name_required')
      return
    }
    setValidation(null)
    const saved = await action.run(async () => {
      await saveScheduleRule(context, { zone_name: name.trim(), days_of_week: days, notes: notes.trim() || null }, rule?.id)
      await onSaved()
    })
    if (saved) onCancel()
  }

  return (
    <ScheduleForm title={t(rule ? 'sv_schedule_edit_zone' : 'sv_schedule_add_zone')} onSubmit={submit}
      busy={action.busy} onCancel={onCancel} error={validation ?? action.error}>
      <label className="block text-sm font-semibold">{t('sv_schedule_zone_name')}
        <input className={scheduleInput} value={name} onChange={(event) => setName(event.target.value)} />
      </label>
      {rule && name.trim() !== rule.zone_name && <p role="status" className="rounded-lg bg-[#F1DEAD] p-3 text-sm text-[#534628]">{t('sv_schedule_rename_warning')}</p>}
      <div role="group" aria-label={t('sv_schedule_weekdays')} className="space-y-1">
        <p className="text-sm font-semibold">{t('sv_schedule_weekdays')}</p>
        <DayOfWeekPicker value={days} onChange={setDays} />
      </div>
      <label className="block text-sm font-semibold">{t('sv_schedule_notes')}
        <textarea className={scheduleInput} value={notes} rows={3} onChange={(event) => setNotes(event.target.value)} />
      </label>
    </ScheduleForm>
  )
}
