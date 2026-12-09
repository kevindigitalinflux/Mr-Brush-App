import { useEffect, useState } from 'react'
import { useApp } from '../context/AppContext'
import { readCleanerWork, withNetworkTimeout } from '../lib/cleanerCache'
import { cleanerCache } from '../lib/cleanerWork'
import { londonTodayString } from '../lib/dateRange'
import { fetchTodayShifts, fetchUpcomingShifts, readShiftTaps, shiftQueueChanged, type ShiftTap } from '../lib/shiftStartQueue'
import type { TodayShift } from '../lib/shiftTiming'

/** Loads timed shifts without delaying the cleaner's normal job list. */
export function useCleanerShifts(owner: string) {
  const { isOnline } = useApp()
  const [now, setNow] = useState(Date.now)
  const today = londonTodayString(new Date(now))
  const [result, setResult] = useState<{ date: string; shifts: TodayShift[] }>()
  const [taps, setTaps] = useState<ShiftTap[]>([])

  useEffect(() => {
    const controller = new AbortController()
    let request = 0
    let prefetched = false
    const prefetch = async () => {
      if (prefetched) return
      prefetched = true
      try {
        const upcoming = await withNetworkTimeout(fetchUpcomingShifts, 4000, controller.signal)
        const noon = Date.parse(today + 'T12:00:00Z')
        const dates = [1, 2].map((offset) => londonTodayString(new Date(noon + offset * 86_400_000)))
        if (!controller.signal.aborted) await cleanerCache.saveShifts(owner, today, upcoming, dates)
      } catch {
        prefetched = false
        if (!controller.signal.aborted) console.warn('Could not save upcoming timed shifts.')
      }
    }
    const load = async () => {
      const sequence = ++request
      try {
        const response = await readCleanerWork(fetchTodayShifts, () => cleanerCache.shifts(owner, today), {
          online: isOnline && navigator.onLine, signal: controller.signal,
        })
        if (controller.signal.aborted || request !== sequence) return
        const shifts = response.data?.filter((shift) => shift.shift_date === today) ?? []
        setResult({ date: today, shifts })
        if (response.source === 'live') {
          await cleanerCache.saveShifts(owner, today, shifts)
          void prefetch()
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
    const poll = window.setInterval(refresh, 15_000)
    window.addEventListener(shiftQueueChanged, loadTaps)
    return () => {
      controller.abort()
      window.clearInterval(poll)
      window.removeEventListener(shiftQueueChanged, loadTaps)
    }
  }, [owner, today, isOnline])

  return { now, result: result?.date === today ? result : undefined, taps, today }
}
