import { useId, useState } from 'react'
import { useAppUpdateWork } from '../../../hooks/useAppUpdateWork'
import { useScheduleAction } from '../../../hooks/useScheduleAction'
import type { RecurringScheduleData } from '../../../lib/recurringSchedule'
import { saveScheduleTimes } from '../../../lib/recurringScheduleApi'
import { validScheduleTimes } from '../../../lib/shiftTiming'
import { useTranslation } from '../../../lib/useTranslation'
import { scheduleButton } from './styles'

/** Edits a schedule's London wall-clock times as one pair. */
export function ScheduleTimeForm({ schedule, reload, alertsEnabled }: {
  schedule: RecurringScheduleData; reload: () => Promise<void>; alertsEnabled: boolean
}) {
  const t = useTranslation()
  const startId = useId()
  const endId = useId()
  const originalStart = schedule.start_time?.slice(0, 5) ?? ''
  const originalEnd = schedule.end_time?.slice(0, 5) ?? ''
  const [start, setStart] = useState(originalStart)
  const [end, setEnd] = useState(originalEnd)
  const action = useScheduleAction()
  const dirty = start !== originalStart || end !== originalEnd
  const valid = validScheduleTimes(start, end)
  useAppUpdateWork(dirty)

  return <form className="space-y-2" onSubmit={(event) => {
    event.preventDefault()
    if (!valid || !dirty) return
    void action.run(async () => {
      await saveScheduleTimes(schedule.id, start || null, end || null)
      await reload()
    })
  }}>
    {!alertsEnabled && <p className="text-sm text-[#434B4D]">{t('shift_alerts_off_note')}</p>}
    <div className="grid grid-cols-2 gap-2 sm:max-w-sm">
      <div className="min-w-0">
        <label htmlFor={startId} className="block text-sm font-semibold text-[#434B4D]">{t('shift_time_start')}</label>
        <input id={startId} type="time" lang="en-GB" step={300} value={start} disabled={action.busy}
          className="min-h-11 w-full rounded-xl border border-[#D0CFCA] bg-white px-2"
          onChange={(event) => setStart(event.target.value)} />
      </div>
      <div className="min-w-0">
        <label htmlFor={endId} className="block text-sm font-semibold text-[#434B4D]">{t('shift_time_end')}</label>
        <input id={endId} type="time" lang="en-GB" step={300} value={end} disabled={action.busy}
          className="min-h-11 w-full rounded-xl border border-[#D0CFCA] bg-white px-2"
          onChange={(event) => setEnd(event.target.value)} />
      </div>
    </div>
    {dirty && !valid && <p className="text-sm text-[#BA1A1A]" role="alert">{t('shift_times_invalid')}</p>}
    {action.error && <p className="text-sm text-[#BA1A1A]" role="alert">{t(action.error)}</p>}
    <button type="submit" className={scheduleButton} disabled={!dirty || !valid || action.busy}>
      {t(action.busy ? 'sv_schedule_saving' : 'shift_times_save')}
    </button>
  </form>
}
