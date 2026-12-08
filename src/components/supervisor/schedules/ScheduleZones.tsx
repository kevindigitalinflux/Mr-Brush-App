import { useState } from 'react'
import { useApp } from '../../../context/AppContext'
import { useScheduleAction } from '../../../hooks/useScheduleAction'
import { useTranslation } from '../../../lib/useTranslation'
import { holdAppUpdate } from '../../../lib/appUpdateWork'
import { changeScheduleRule, saveSchedule } from '../../../lib/recurringScheduleApi'
import type { RecurringScheduleData, ScheduleRule } from '../../../lib/recurringSchedule'
import { SortableZoneList } from '../SortableZoneList'
import { ScheduleZoneForm } from './ScheduleForms'
import { scheduleButton } from './styles'

const weekdays = ['sv_day_sun', 'sv_day_mon', 'sv_day_tue', 'sv_day_wed', 'sv_day_thu', 'sv_day_fri', 'sv_day_sat']

/** Manages the zones that future runs can create for this schedule. */
export function ScheduleZones({ schedule, facilityId, reload, onOrder }: {
  schedule: RecurringScheduleData; facilityId: string; reload: () => Promise<void>; onOrder: (ids: string[]) => void
}) {
  const t = useTranslation()
  const { user } = useApp()
  const action = useScheduleAction()
  const [editing, setEditing] = useState<ScheduleRule | 'new' | null>(null)
  const [confirm, setConfirm] = useState<string | null>(null)
  const rules = schedule.recurring_zone_rules

  async function change(rule: ScheduleRule, active: boolean | null) {
    if (await action.run(async () => {
      await changeScheduleRule(schedule.id, rule.id, active)
      await reload()
    })) setConfirm(null)
  }

  function controls(id: string, saving: boolean) {
    const rule = rules.find((row) => row.id === id)
    if (!rule) return null
    const disabled = action.busy || saving
    if (confirm === id) return <>
      <p className="w-full text-sm">{t('sv_schedule_delete_zone_confirm')}</p>
      <button className={scheduleButton} type="button" disabled={disabled} onClick={() => void change(rule, null)}>
        {t('sv_schedule_confirm_delete')}
      </button>
      <button className={scheduleButton} type="button" disabled={disabled} onClick={() => setConfirm(null)}>{t('sv_schedule_cancel')}</button>
    </>
    return <>
      <button className={scheduleButton} type="button" disabled={disabled}
        onClick={() => { action.clearError(); setEditing(rule) }}>{t('sv_schedule_edit_zone')}</button>
      <button className={scheduleButton} type="button" disabled={disabled} onClick={() => void change(rule, !rule.active)}>
        {t(rule.active ? 'sv_schedule_pause_zone' : 'sv_schedule_resume_zone')}
      </button>
      <button className={scheduleButton} type="button" disabled={disabled} onClick={() => setConfirm(id)}>
        {t('sv_schedule_delete_zone')}
      </button>
    </>
  }

  return (
    <section className="space-y-3" aria-label={t('sv_schedule_zones')}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="font-['Poppins',sans-serif] text-base font-semibold">{t('sv_schedule_zones')}</h3>
        {!editing && <button className={scheduleButton} type="button" disabled={action.busy}
          onClick={() => setEditing('new')}>{t('sv_schedule_add_zone')}</button>}
      </div>
      {action.busy && <p role="status" className="text-sm">{t('sv_schedule_saving')}</p>}
      {action.error && <p role="alert" className="text-sm text-[#BA1A1A]">{t(action.error)}</p>}
      {editing && user ? (
        <ScheduleZoneForm key={editing === 'new' ? editing : editing.id}
          context={{ scheduleId: schedule.id, facilityId, companyId: user.company_id, userId: user.id }}
          rule={editing === 'new' ? undefined : editing} onSaved={reload} onCancel={() => setEditing(null)} />
      ) : rules.length ? (
        <SortableZoneList hint={t('sv_schedule_order_hint')} renderActions={controls}
          zones={rules.map((rule) => ({
            id: rule.id, label: rule.zone_name,
            detail: [[...rule.days_of_week].sort().map((day) => t(weekdays[day])).join(', '),
              rule.active ? null : t('sv_schedule_paused'), rule.notes].filter(Boolean).join(' · '),
          }))}
          save={async (expected, ids) => {
            const release = holdAppUpdate()
            try {
              await saveSchedule('reorder_schedule_rules', { p_schedule: schedule.id, p_expected: expected, p_ids: ids })
              onOrder(ids)
              await reload()
            } finally {
              release()
            }
          }} />
      ) : <p className="text-sm text-[#434B4D]">{t('sv_schedule_no_zones')}</p>}
    </section>
  )
}
