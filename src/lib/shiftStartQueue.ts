import localforage from 'localforage'
import { holdAppUpdate } from './appUpdateWork'
import { withNetworkTimeout } from './cleanerCache'
import { storedSessionUserId } from './cleanerSession'
import { londonTodayString } from './dateRange'
import { supabase } from './supabase'
import type { ShiftStart, TodayShift } from './shiftTiming'

export type ShiftTap = {
  scheduleId: string
  date: string
  capturedAt: string
  status: 'queued' | 'sent' | 'expired'
  recordedAt?: string
}

const store = localforage.createInstance({ name: 'mr_brush_offline_starts' })
const key = (owner: string, tap: ShiftTap) => `${owner}/${tap.date}/${tap.scheduleId}`
export const shiftQueueChanged = 'mr-brush-shift-queue-change'

/** Saves a bounded text-only entry, separately from photo evidence. */
export async function saveShiftTap(owner: string, tap: ShiftTap) {
  await store.setItem(key(owner, tap), tap)
  window.dispatchEvent(new Event(shiftQueueChanged))
}

/** Only reads entries belonging to the current account, including recent rejected taps. */
export async function readShiftTaps(owner: string) {
  const prefix = owner + '/'
  const keys = (await store.keys()).filter((key) => key.startsWith(prefix))
  const taps = await Promise.all(keys.map((key) => store.getItem<ShiftTap>(key)))
  return taps.filter((tap): tap is ShiftTap => tap !== null)
}

/** Calls the start RPC with the date of the tap, even during a later reconnect. */
export async function sendShiftStart(owner: string, tap: ShiftTap, offline: boolean) {
  if (storedSessionUserId() !== owner) throw new Error('Shift start owner changed')
  return withNetworkTimeout(async (signal) => {
    const { data, error } = await supabase.rpc('start_my_shift', {
      p_schedule: tap.scheduleId, p_shift_date: tap.date, p_reported_at: offline ? tap.capturedAt : null,
    }).abortSignal(signal)
    if (error) throw error
    const start = data as ShiftStart | null
    if (!start?.started_at) throw new Error('Shift start was not confirmed')
    return start
  })
}

/** Uses the existing submission queue reconnect and retry lifecycle. */
export async function flushShiftStarts(owner: string) {
  const today = londonTodayString()
  const discardBefore = londonTodayString(new Date(Date.now() - 7 * 86_400_000))
  for (const tap of await readShiftTaps(owner)) {
    if (tap.date < discardBefore) {
      await store.removeItem(key(owner, tap))
      window.dispatchEvent(new Event(shiftQueueChanged))
      continue
    }
    if (tap.status !== 'queued' || storedSessionUserId() !== owner || !navigator.onLine) continue
    if (tap.date < today) {
      await saveShiftTap(owner, { ...tap, status: 'expired' })
      continue
    }
    try {
      const start = await sendShiftStart(owner, tap, true)
      await saveShiftTap(owner, { ...tap, status: 'sent', recordedAt: start.reported_at ?? start.started_at })
    } catch (error) {
      const code = (error as { code?: string } | null)?.code
      console.warn('Queued shift start could not sync.', code ?? 'network_or_storage')
      if (code === 'MB301' || code === 'MB302' || code === 'MB303' || code === '42501') {
        await saveShiftTap(owner, { ...tap, status: 'expired' })
      }
    }
  }
}

/** Fetches the signed-in cleaner's current timed shifts. */
export async function fetchTodayShifts(signal: AbortSignal) {
  const { data, error } = await supabase.rpc('my_shifts_today').abortSignal(signal)
  if (error) throw error
  return (data ?? []) as TodayShift[]
}

/** Prefetches only this cleaner's next two London days for an offline morning. */
export async function fetchUpcomingShifts(signal: AbortSignal) {
  const { data, error } = await supabase.rpc('my_upcoming_shifts').abortSignal(signal)
  if (error) throw error
  return (data ?? []) as TodayShift[]
}

/** Keeps the active cleaner's queued starts safe across navigation. */
export function watchShiftUpdateHold(owner: string) {
  let revision = 0
  let release: (() => void) | undefined
  const refresh = async () => {
    const current = ++revision
    try {
      const queued = (await readShiftTaps(owner)).some((tap) => tap.status === 'queued')
      if (current !== revision) return
      if (queued) release ??= holdAppUpdate()
      else {
        release?.()
        release = undefined
      }
    } catch {
      console.warn('Could not check queued shift starts for an app update.')
    }
  }
  window.addEventListener(shiftQueueChanged, refresh)
  void refresh()
  return () => {
    revision++
    window.removeEventListener(shiftQueueChanged, refresh)
    release?.()
  }
}
