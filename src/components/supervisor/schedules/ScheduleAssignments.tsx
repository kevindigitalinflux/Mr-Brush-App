import { useState } from 'react'
import { useApp } from '../../../context/AppContext'
import { useScheduleAction } from '../../../hooks/useScheduleAction'
import { useTranslation } from '../../../lib/useTranslation'
import { londonTodayString } from '../../../lib/dateRange'
import { saveSchedule } from '../../../lib/recurringScheduleApi'
import { formatAssignmentPeriod, type RecurringScheduleData } from '../../../lib/recurringSchedule'
import type { Cleaner } from '../../../pages/supervisor/Jobs'
import { AssignmentForm } from './AssignmentForm'
import { scheduleButton } from './styles'

/** Shows assignment history and edits that affect future runs. */
export function ScheduleAssignments({ schedule, cleaners, today, reload }: {
  schedule: RecurringScheduleData; cleaners: Cleaner[]; today: string; reload: () => Promise<void>
}) {
  const t = useTranslation()
  const { language } = useApp()
  const action = useScheduleAction()
  const [adding, setAdding] = useState(false)
  const [confirm, setConfirm] = useState<{ id: string; kind: 'end' | 'delete' } | null>(null)
  const assignments = schedule.recurring_schedule_assignments

  async function confirmChange(id: string, kind: 'end' | 'delete') {
    if (await action.run(async () => {
      if (kind === 'end') await saveSchedule('end_schedule_assignment', { p_id: id, p_end: londonTodayString() })
      else await saveSchedule('delete_schedule_assignment', { p_id: id })
      await reload()
    })) setConfirm(null)
  }

  return (
    <section className="space-y-3" aria-label={t('sv_schedule_assignments')}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="font-['Poppins',sans-serif] text-base font-semibold">{t('sv_schedule_assignments')}</h3>
        {!adding && <button className={scheduleButton} type="button" disabled={action.busy}
          onClick={() => { setConfirm(null); action.clearError(); setAdding(true) }}>{t('sv_schedule_assign')}</button>}
      </div>
      {adding && <AssignmentForm scheduleId={schedule.id} cleaners={cleaners} onSaved={reload} onCancel={() => setAdding(false)} />}
      {action.busy && <p role="status" className="text-sm">{t('sv_schedule_saving')}</p>}
      {action.error && <p role="alert" className="text-sm text-[#BA1A1A]">{t(action.error)}</p>}
      {assignments.length ? (
        <ul className="divide-y divide-[#E3E3DD]">
          {assignments.map((assignment) => {
            const cleaner = cleaners.find((row) => row.id === assignment.cleaner_id)
            const ending = confirm?.id === assignment.id && confirm.kind === 'end'
            const removing = confirm?.id === assignment.id && confirm.kind === 'delete'
            return (
              <li key={assignment.id} className="space-y-2 py-3">
                <p className="break-words text-sm font-semibold">{cleaner?.full_name || cleaner?.display_id || t('sv_schedule_unknown_cleaner')}</p>
                <p className="text-sm text-[#434B4D]">{formatAssignmentPeriod(assignment, language, t)}</p>
                {ending || removing ? (
                  <div className="flex flex-wrap gap-2">
                    <p className="w-full text-sm">{t(removing ? 'sv_schedule_delete_assignment_confirm'
                      : assignment.start_date && assignment.start_date > today ? 'sv_schedule_end_future_confirm' : 'sv_schedule_end_confirm')}</p>
                    <button className={scheduleButton} type="button" disabled={action.busy}
                      onClick={() => void confirmChange(assignment.id, ending ? 'end' : 'delete')}>
                      {t(ending ? 'sv_schedule_confirm_end' : 'sv_schedule_confirm_delete')}
                    </button>
                    <button className={scheduleButton} type="button" disabled={action.busy}
                      onClick={() => setConfirm(null)}>{t('sv_schedule_cancel')}</button>
                  </div>
                ) : (
                  <div className="flex flex-wrap gap-2">
                    {(!assignment.end_date || assignment.end_date > today) && (
                      <button className={scheduleButton} type="button" disabled={action.busy || adding}
                        onClick={() => setConfirm({ id: assignment.id, kind: 'end' })}>{t('sv_schedule_end_now')}</button>
                    )}
                    <button className={scheduleButton} type="button" disabled={action.busy || adding}
                      onClick={() => setConfirm({ id: assignment.id, kind: 'delete' })}>{t('sv_schedule_delete_assignment')}</button>
                  </div>
                )}
              </li>
            )
          })}
        </ul>
      ) : <p className="text-sm text-[#434B4D]">{t('sv_schedule_no_assignments')}</p>}
    </section>
  )
}
