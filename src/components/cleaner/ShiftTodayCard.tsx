import { useRef, useState } from 'react'
import { useApp } from '../../context/AppContext'
import { useCleanerShifts } from '../../hooks/useCleanerShifts'
import { holdAppUpdate } from '../../lib/appUpdateWork'
import { londonTodayString } from '../../lib/dateRange'
import { saveShiftTap, sendShiftStart, type ShiftTap } from '../../lib/shiftStartQueue'
import { canStartShift, londonShiftTime, type TodayShift } from '../../lib/shiftTiming'
import { useTranslation } from '../../lib/useTranslation'

/** Renders today's timed shifts independently of the Home job list. */
export function ShiftTodayCard({ owner }: { owner: string }) {
  const { now, result, taps, today } = useCleanerShifts(owner)
  const t = useTranslation()
  const expired = taps.some((tap) => tap.status === 'expired' && (
    tap.date < today || !result?.shifts.some((shift) => shift.schedule_id === tap.scheduleId)
  ))

  if (!result?.enabled) return null

  return <>
    {expired && <p role="status" className="rounded-xl border border-[#D0CFCA] bg-white px-4 py-3 text-sm text-[#434B4D]">
      {t('shift_start_expired')}
    </p>}
    {result?.shifts.map((shift) => <ShiftCard key={shift.schedule_id + '/' + shift.shift_date}
      owner={owner} shift={shift} now={now}
      tap={taps.find((tap) => tap.scheduleId === shift.schedule_id && tap.date === today)} />)}
  </>
}

function ShiftCard({ owner, shift, now, tap }: { owner: string; shift: TodayShift; now: number; tap?: ShiftTap }) {
  const t = useTranslation()
  const { isOnline, retryOfflineQueue } = useApp()
  const [busy, setBusy] = useState(false)
  const [failure, setFailure] = useState(false)
  const [local, setLocal] = useState<ShiftTap>()
  const sending = useRef(false)
  const current = tap && local && tap.capturedAt >= local.capturedAt ? tap : local ?? tap
  const started = shift.reported_at ?? shift.started_at ?? (current?.status === 'sent' ? current.recordedAt : null)
  const queued = current?.status === 'queued' && !started
  const expired = current?.status === 'expired' && !started
  const allowed = canStartShift(shift, now)

  async function start() {
    const captured = new Date()
    if (sending.current || started || queued || shift.shift_date !== londonTodayString(captured)
      || !canStartShift(shift, Number(captured))) return
    sending.current = true
    setBusy(true)
    setFailure(false)
    const release = holdAppUpdate()
    const entry: ShiftTap = { scheduleId: shift.schedule_id, date: shift.shift_date,
      capturedAt: captured.toISOString(), status: 'queued' }
    try {
      if (!navigator.onLine) {
        await saveShiftTap(owner, entry)
        setLocal(entry)
      } else {
        const confirmed = await sendShiftStart(owner, entry, false)
        const saved: ShiftTap = { ...entry, status: 'sent', recordedAt: confirmed.reported_at ?? confirmed.started_at }
        setLocal(saved)
        try {
          await saveShiftTap(owner, saved)
        } catch {
          console.warn('Could not cache the confirmed shift start.')
        }
      }
    } catch {
      console.warn('Could not start the shift.')
      setFailure(true)
    } finally {
      sending.current = false
      setBusy(false)
      release()
    }
  }

  return <section className="space-y-3 rounded-xl border border-[#D0CFCA] bg-white p-4">
    <h2 className="font-['Poppins',sans-serif] text-lg font-semibold text-[#1A1C19]">{t('shift_today')
      .replace('{start}', londonShiftTime(shift.start_at)).replace('{end}', londonShiftTime(shift.end_at))}</h2>
    <p className="text-sm text-[#434B4D]">{shift.facility_name}</p>
    {started ? <p role="status" className="font-bold text-[#2F4A3D]">
      {t('shift_started_at').replace('{time}', londonShiftTime(started))}
    </p> : queued ? <div>
      <p role="status" className="font-bold text-[#434B4D]">{t('shift_start_queued')}</p>
      {isOnline && <button type="button" className="min-h-11 text-sm font-bold text-[#2F4A3D] underline"
        onClick={retryOfflineQueue}>{t('shift_start_retry')}</button>}
    </div> : <>
      <button type="button" disabled={busy || !allowed} onClick={() => void start()}
        className="min-h-14 w-full rounded-xl bg-[#2F4A3D] px-4 font-bold text-white focus-visible:ring-2 focus-visible:ring-[#B8A77A] disabled:opacity-60">
        {t(busy ? 'shift_start_saving' : 'shift_start_button')}
      </button>
      {!allowed && <p className="text-sm text-[#434B4D]">{t('shift_start_window')}</p>}
      {expired && <p role="alert" className="text-sm text-[#BA1A1A]">{t('shift_start_expired')}</p>}
      {failure && <p role="alert" className="text-sm text-[#BA1A1A]">{t('shift_start_error')}</p>}
    </>}
  </section>
}
