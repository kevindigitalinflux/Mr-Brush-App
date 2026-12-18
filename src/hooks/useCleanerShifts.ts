import { useEffect, useRef, useState } from 'react'
import { useApp } from '../context/AppContext'
import { readCleanerWork, withNetworkTimeout } from '../lib/cleanerCache'
import { cleanerCache } from '../lib/cleanerWork'
import { londonTodayString } from '../lib/dateRange'
import { fetchTodayShifts, fetchUpcomingShifts, readShiftTaps, shiftQueueChanged, type ShiftTap } from '../lib/shiftStartQueue'
import { supabase } from '../lib/supabase'
import type { TodayShift } from '../lib/shiftTiming'

/** Loads timed shifts without delaying the cleaner's normal job list. */
export function useCleanerShifts(owner: string) {
  const { isOnline } = useApp()
  const [now, setNow] = useState(Date.now)
  const today = londonTodayString(new Date(now))
  const [result, setResult] = useState<{ date: string; shifts: TodayShift[]; enabled: boolean }>()
  const [taps, setTaps] = useState<ShiftTap[]>([])

  const gate = useRef<{ owner: string; enabled: boolean; checkedAt: number } | null>(null)

  useEffect(() => {
    if (gate.current?.owner !== owner) gate.current = null
    const controller = new AbortController()
    let request = 0
    let prefetched = false
    const noon = Date.parse(today + 'T12:00:00Z')
    const dates = [1, 2].map((offset) => londonTodayString(new Date(noon + offset * 86_400_000)))
    const prefetch = async () => {
      if (prefetched) return
      prefetched = true
      const sequence = request
      try {
        const upcoming = await withNetworkTimeout(fetchUpcomingShifts, 4000, controller.signal)
        if (!controller.signal.aborted && request === sequence) await cleanerCache.saveShifts(owner, today, upcoming, dates)
        else prefetched = false
      } catch {
        prefetched = false
        if (!controller.signal.aborted) console.warn('Could not save upcoming timed shifts.')
      }
    }
    const load = async () => {
      const sequence = ++request
      try {
        const response = await readCleanerWork(async (signal) => {
          const previous = gate.current
          if (previous && !previous.enabled && Date.now() - previous.checkedAt < 300_000) {
            return { enabled: false, shifts: [] }
          }
          const status = await supabase.rpc('staff_shift_alerts_enabled').abortSignal(signal)
          if (status.error) throw status.error
          const enabled = status.data === true
          if (!controller.signal.aborted) gate.current = { owner, enabled, checkedAt: Date.now() }
          return { enabled, shifts: enabled ? await fetchTodayShifts(signal) : [] }
        }, async () => {
          const shifts = await cleanerCache.shifts(owner, today)
          return shifts ? { enabled: shifts.length > 0, shifts } : null
        }, {
          online: isOnline && navigator.onLine, signal: controller.signal,
        })
        if (controller.signal.aborted || request !== sequence) return
        const shifts = response.data?.shifts.filter((shift) => shift.shift_date === today) ?? []
        const enabled = response.data?.enabled === true
        setResult({ date: today, shifts, enabled })
        if (response.source === 'live') {
          await cleanerCache.saveShifts(owner, today, shifts, enabled ? [today] : [today, ...dates])
          if (enabled) void prefetch()
          else prefetched = false
        }
      } catch {
        if (!controller.signal.aborted) console.warn('Could not load the timed shift card.')
      }
    }
    const loadTaps = async () => {
      try {
        const saved = await readShiftTaps(owner)
        if (!controller.signal.aborted) setTaps(saved)
      } catch {
        console.warn('Could not read queued shift starts.')
      }
    }
    const refresh = () => {
      setNow(Date.now())
      void load()
    }
    void load()
    void loadTaps()
    const poll = window.setInterval(() => {
      if (gate.current?.enabled !== false) refresh()
    }, 15_000)
    const foreground = () => {
      if (!document.hidden && gate.current?.enabled === false && Date.now() - gate.current.checkedAt >= 300_000) refresh()
    }
    document.addEventListener('visibilitychange', foreground)
    window.addEventListener(shiftQueueChanged, loadTaps)
    return () => {
      controller.abort()
      window.clearInterval(poll)
      document.removeEventListener('visibilitychange', foreground)
      window.removeEventListener(shiftQueueChanged, loadTaps)
    }
  }, [owner, today, isOnline])

  return { now, result: result?.date === today ? result : undefined, taps, today }
}
