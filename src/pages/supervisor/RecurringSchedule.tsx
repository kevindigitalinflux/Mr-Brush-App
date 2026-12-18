import { useCallback, useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useApp } from '../../context/AppContext'
import { useTranslation } from '../../lib/useTranslation'
import { postRecurringSync } from '../../lib/webhooks'
import { useIsDesktop } from '../../hooks/useIsDesktop'
import { SupervisorDesktopSidebar } from '../../components/supervisor/SupervisorDesktopSidebar'
import { SupervisorNav } from '../../components/supervisor/SupervisorNav'
import { ScheduleCard } from '../../components/supervisor/schedules/ScheduleCard'
import { ScheduleNameForm } from '../../components/supervisor/schedules/ScheduleForms'
import { scheduleButton, schedulePrimary } from '../../components/supervisor/schedules/styles'
import { loadRecurringSchedules } from '../../lib/recurringScheduleApi'
import { londonTodayString } from '../../lib/dateRange'
import { applyZoneOrder } from '../../lib/zoneOrder'
import { holdAppUpdate } from '../../lib/appUpdateWork'

function BackIcon() {
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path d="M19 12H5M12 19l-7-7 7-7" stroke="#1A1C19" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  )
}

function SyncIcon({ spinning = false }: { spinning?: boolean }) {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" aria-hidden="true" className={spinning ? 'animate-spin' : ''}>
      <path d="M4 4v6h6M20 20v-6h-6M5.5 9a7 7 0 0 1 12.3-3M18.5 15a7 7 0 0 1-12.3 3" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  )
}

function SyncSchedules() {
  const t = useTranslation()
  const [confirm, setConfirm] = useState(false)
  const [syncing, setSyncing] = useState(false)
  const [message, setMessage] = useState<'sv_recurring_sync_success' | 'sv_recurring_sync_error' | null>(null)

  async function sync() {
    setConfirm(false)
    setSyncing(true)
    setMessage(null)
    const release = holdAppUpdate()
    try {
      await postRecurringSync()
      setMessage('sv_recurring_sync_success')
    } catch (error) {
      console.error('Failed to trigger recurring sync:', error)
      setMessage('sv_recurring_sync_error')
    } finally {
      setSyncing(false)
      release()
    }
  }

  return (
    <div className="flex flex-col gap-1.5">
      {!confirm && <button type="button" onClick={() => setConfirm(true)} disabled={syncing}
        className={`${schedulePrimary} inline-flex w-full items-center justify-center gap-2`}>
        <SyncIcon spinning={syncing} />
        {syncing ? t('sv_recurring_syncing') : t('sv_recurring_sync_now')}
      </button>}
      <p className="font-['Lato',sans-serif] text-[11px] text-[#9E9E9E] text-center">{t('sv_recurring_sync_note')}</p>
      {confirm && <div className="space-y-2 rounded-lg bg-[#F1DEAD] p-3 text-sm text-[#534628]">
        <p role="status">{t('sv_recurring_sync_confirm')}</p>
        <div className="flex flex-wrap gap-2">
          <button type="button" className={schedulePrimary} onClick={() => void sync()}>{t('sv_recurring_sync_now')}</button>
          <button type="button" className={scheduleButton} onClick={() => setConfirm(false)}>{t('sv_schedule_cancel')}</button>
        </div>
      </div>}
      {message && <p role="status" className={`text-center text-xs ${message === 'sv_recurring_sync_error' ? 'text-[#BA1A1A]' : 'text-[#2F4A3D]'}`}>{t(message)}</p>}
    </div>
  )
}

type Overview = Awaited<ReturnType<typeof loadRecurringSchedules>>

/** Manage a facility's schedules from the Jobs screen. */
export function RecurringSchedule({ facilityId }: { facilityId: string }) {
  const { user } = useApp()
  return <SchedulesForFacility key={`${user?.id}/${facilityId}`} facilityId={facilityId} />
}

function SchedulesForFacility({ facilityId }: { facilityId: string }) {
  const { user } = useApp()
  const companyId = user?.company_id
  const t = useTranslation()
  const isDesktop = useIsDesktop()
  const navigate = useNavigate()
  const [data, setData] = useState<Overview | null>(null)
  const [failed, setFailed] = useState(false)
  const [adding, setAdding] = useState(false)
  const [today, setToday] = useState(() => londonTodayString())
  const request = useRef<AbortController | null>(null)

  const reload = useCallback(async () => {
    if (!companyId) return
    request.current?.abort()
    const controller = new AbortController()
    request.current = controller
    try {
      const next = await loadRecurringSchedules(facilityId, companyId, controller.signal)
      if (controller.signal.aborted) return
      setData(next)
      setFailed(false)
    } catch (error) {
      if (controller.signal.aborted) return
      console.error('Could not load recurring schedules:', error)
      setFailed(true)
    }
  }, [companyId, facilityId])

  useEffect(() => {
    const timer = window.setTimeout(() => { void reload() }, 0)
    return () => {
      window.clearTimeout(timer)
      request.current?.abort()
    }
  }, [reload, today])

  useEffect(() => {
    const update = () => setToday(londonTodayString())
    const timer = window.setInterval(update, 60_000)
    document.addEventListener('visibilitychange', update)
    return () => {
      window.clearInterval(timer)
      document.removeEventListener('visibilitychange', update)
    }
  }, [])

  function setRuleOrder(scheduleId: string, ids: string[]) {
    setData((previous) => previous && ({
      ...previous, schedules: previous.schedules.map((schedule) => schedule.id === scheduleId
        ? { ...schedule, recurring_zone_rules: applyZoneOrder(schedule.recurring_zone_rules, ids) } : schedule),
    }))
  }

  return (
    <div className={isDesktop ? 'min-h-screen bg-[#F4F4EE]' : 'fixed inset-0 flex flex-col bg-[#F4F4EE]'}>
      {isDesktop && <SupervisorDesktopSidebar active="jobs" />}
      <main className={isDesktop ? 'pl-60' : 'flex-1 overflow-y-auto'}>
        <div className={isDesktop ? 'mx-auto max-w-3xl space-y-5 px-10 py-10' : 'mx-auto max-w-[480px] space-y-4 px-5 pb-28 pt-8'}>
          <header className="flex items-start gap-3">
            <button type="button" aria-label={t('sv_schedule_back')} onClick={() => navigate(`/supervisor/jobs?facility=${facilityId}`)}
              className="flex size-10 shrink-0 items-center justify-center rounded-full hover:bg-[#E3E3DD] focus-visible:ring-2 focus-visible:ring-[#2F4A3D]">
              <BackIcon />
            </button>
            <div className="min-w-0">
              {data?.facilityName && <p className="break-words text-xs font-bold uppercase tracking-wide text-[#6F613A]">{data.facilityName}</p>}
              <h1 className="break-words font-['Poppins',sans-serif] text-2xl font-bold text-[#1A1C19] md:text-[32px]">{t('sv_schedule_title')}</h1>
            </div>
          </header>
          <SyncSchedules />
          {!!data?.duplicates.length && <ul className="space-y-1 rounded-lg bg-[#F1DEAD] p-3 text-sm text-[#534628]">
            {data.duplicates.map(({ cleaner_id, cleaner_name, extra_count }) => <li key={cleaner_id}>
              {t(extra_count === 1 ? 'sv_schedule_duplicate_one' : 'sv_schedule_duplicate_many')
                .replace('{count}', String(extra_count)).replace('{name}', () => cleaner_name)}
            </li>)}
          </ul>}
          {failed && <div className="space-y-2" role="alert">
            <p className="text-sm text-[#BA1A1A]">{t('sv_schedule_load_error')}</p>
            <button className={scheduleButton} type="button" onClick={() => void reload()}>{t('sv_schedule_retry')}</button>
          </div>}
          {!failed && !data && <p role="status" className="text-sm">{t('sv_schedule_loading')}</p>}
          {data && <>
            {adding ? <ScheduleNameForm facilityId={facilityId} onSaved={reload} onCancel={() => setAdding(false)} />
              : <button className={schedulePrimary} type="button" onClick={() => setAdding(true)}>{t('sv_schedule_add')}</button>}
            {!data.schedules.length && <p className="rounded-xl border border-dashed border-[#D0CFCA] p-4 text-sm">{t('sv_schedule_empty')}</p>}
            {data.schedules.map((schedule) => <ScheduleCard key={schedule.id} schedule={schedule} facilityId={facilityId} shiftAlertsEnabled={data.shiftAlertsEnabled}
              cleaners={data.cleaners} today={today} reload={reload} onOrder={(ids) => setRuleOrder(schedule.id, ids)} />)}
          </>}
        </div>
      </main>
      {!isDesktop && <SupervisorNav active="jobs" />}
    </div>
  )
}
