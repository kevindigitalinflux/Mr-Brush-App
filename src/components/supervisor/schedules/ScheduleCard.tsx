import { useId, useState } from 'react'
import { useApp } from '../../../context/AppContext'
import { useScheduleAction } from '../../../hooks/useScheduleAction'
import { useTranslation } from '../../../lib/useTranslation'
import { saveSchedule } from '../../../lib/recurringScheduleApi'
import { formatAssignmentPeriod, scheduleStatus, type RecurringScheduleData } from '../../../lib/recurringSchedule'
import type { Cleaner } from '../../../pages/supervisor/Jobs'
import { ScheduleAssignments } from './ScheduleAssignments'
import { ScheduleNameForm } from './ScheduleForms'
import { ScheduleTimeForm } from './ScheduleTimeForm'
import { ScheduleZones } from './ScheduleZones'
import { scheduleButton } from './styles'

/** One schedule with its coverage, zones and assignments. */
export function ScheduleCard({ schedule, facilityId, cleaners, today, reload, onOrder, shiftAlertsEnabled }: {
  schedule: RecurringScheduleData; facilityId: string; cleaners: Cleaner[]; today: string
  shiftAlertsEnabled: boolean; reload: () => Promise<void>; onOrder: (ids: string[]) => void
}) {
  const t = useTranslation()
  const { language } = useApp()
  const { status, current, summary } = scheduleStatus(schedule, schedule.recurring_schedule_assignments, today)
  const [panel, setPanel] = useState<'unopened' | 'expanded' | 'collapsed'>(() =>
    status === 'covering' ? 'expanded' : 'unopened')
  const expanded = panel === 'expanded'
  const [renaming, setRenaming] = useState(false)
  const [confirmDelete, setConfirmDelete] = useState(false)
  const panelId = useId()
  const action = useScheduleAction()

  const chip = status === 'covering' ? 'bg-[#D7E6DB] text-[#2F4A3D]'
    : status === 'paused' ? 'bg-[#E3E3DD] text-[#434B4D]' : 'bg-[#F1DEAD] text-[#6F613A]'

  function toggle() {
    setPanel(expanded ? 'collapsed' : 'expanded')
  }

  return (
    <article className="rounded-xl border border-[#D0CFCA] bg-white">
      <div className="flex flex-wrap items-start gap-2 p-4">
        <button type="button" onClick={toggle} aria-expanded={expanded} aria-controls={panelId}
          className="min-w-0 flex-1 rounded-lg text-left focus-visible:ring-2 focus-visible:ring-[#2F4A3D]"
          aria-label={schedule.name}>
          <span className="flex items-start justify-between gap-3 font-['Poppins',sans-serif] font-semibold text-[#1A1C19]">
            <span className="break-words min-w-0">{schedule.name}</span>
            <span aria-hidden="true">{expanded ? '⌃' : '⌄'}</span>
          </span>
          <span className="mt-1 block break-words text-sm text-[#434B4D]">
            {summary.size ? [...summary].map(([cleanerId, periods]) => {
              const cleaner = cleaners.find((row) => row.id === cleanerId)
              return (
                <span className="block" key={cleanerId}>
                  <span className={status === 'covering' && current?.cleaner_id === cleanerId ? 'font-semibold' : undefined}>
                    {cleaner?.full_name || cleaner?.display_id || t('sv_schedule_unknown_cleaner')}
                  </span> ·
                  {' '}{periods.map((period) => formatAssignmentPeriod(period, language, t)).join(', ')}
                </span>
              )
            }) : t('sv_schedule_unassigned')}
          </span>
          <span className="mt-1 block text-sm text-[#434B4D]">
            {schedule.start_time && schedule.end_time
              ? t('shift_time_range').replace('{start}', schedule.start_time.slice(0, 5)).replace('{end}', schedule.end_time.slice(0, 5))
              : t('shift_times_hint')}
          </span>
          <span className={`mt-2 inline-block rounded-full px-2 py-1 text-xs font-semibold ${chip}`}>
            {t(`sv_schedule_status_${status}`)}
          </span>
        </button>
        <button type="button" className={scheduleButton} disabled={action.busy}
          onClick={() => void action.run(async () => {
            await saveSchedule('set_recurring_schedule_active', { p_schedule: schedule.id, p_active: !schedule.active })
            await reload()
          })}>{t(action.busy ? 'sv_schedule_saving' : schedule.active ? 'sv_schedule_pause' : 'sv_schedule_resume')}</button>
      </div>
      {action.error && <p role="alert" className="px-4 pb-4 text-sm text-[#BA1A1A]">{t(action.error)}</p>}
      <div id={panelId} hidden={!expanded}>
        {panel !== 'unopened' && (
          <div className="space-y-5 border-t border-[#E3E3DD] p-4">
            <div className="flex flex-wrap gap-2">
              <button className={scheduleButton} type="button" disabled={renaming || action.busy}
                onClick={() => { setConfirmDelete(false); setRenaming(true) }}>{t('sv_schedule_rename')}</button>
              <button className={scheduleButton} type="button" disabled={renaming || action.busy}
                onClick={() => setConfirmDelete(true)}>{t('sv_schedule_delete')}</button>
            </div>
            {renaming && <ScheduleNameForm facilityId={facilityId} schedule={schedule} onSaved={reload}
              onCancel={() => setRenaming(false)} />}
            {confirmDelete && (
              <div className="space-y-2 rounded-lg bg-[#FDECEA] p-3">
                <p className="text-sm">{t('sv_schedule_delete_confirm')}</p>
                <div className="flex flex-wrap gap-2">
                  <button className={scheduleButton} type="button" disabled={action.busy}
                    onClick={() => void action.run(async () => {
                      await saveSchedule('delete_recurring_schedule', { p_schedule: schedule.id })
                      await reload()
                    })}>{t('sv_schedule_confirm_delete')}</button>
                  <button className={scheduleButton} type="button" disabled={action.busy}
                    onClick={() => setConfirmDelete(false)}>{t('sv_schedule_cancel')}</button>
                </div>
              </div>
            )}
            <ScheduleTimeForm key={`${schedule.start_time}/${schedule.end_time}`} schedule={schedule} reload={reload} alertsEnabled={shiftAlertsEnabled} />
            <ScheduleZones facilityId={facilityId} schedule={schedule} reload={reload} onOrder={onOrder} />
            <ScheduleAssignments schedule={schedule} cleaners={cleaners} today={today} reload={reload} />
          </div>
        )}
      </div>
    </article>
  )
}
