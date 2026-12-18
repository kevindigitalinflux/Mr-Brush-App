import { useEffect, useState } from 'react'
import { withNetworkTimeout } from '../lib/cleanerCache'
import { supabase } from '../lib/supabase'

type JobShiftStart = { cleaner_id: string; schedule_id: string; started_at: string | null }
const empty = new Map<string, JobShiftStart[]>()

/** Refreshes job-scoped starts without delaying the cleaner blocks. */
export function useSupervisorShiftStarts(jobId?: string) {
  const [result, setResult] = useState<{ jobId: string; rows: Map<string, JobShiftStart[]> }>()
  useEffect(() => {
    if (!jobId) return
    const controller = new AbortController()
    const load = async () => {
      if (!navigator.onLine) return
      try {
        const rows = await withNetworkTimeout(async (signal) => {
          const status = await supabase.rpc('staff_shift_alerts_enabled').abortSignal(signal)
          if (status.error) throw status.error
          if (status.data !== true) return []
          const { data, error } = await supabase.rpc('supervisor_job_shift_starts', { p_job_id: jobId }).abortSignal(signal)
          if (error) throw error
          return (data ?? []) as JobShiftStart[]
        }, 4000, controller.signal)
        if (controller.signal.aborted) return
        const grouped = new Map<string, JobShiftStart[]>()
        for (const row of rows) {
          const starts = grouped.get(row.cleaner_id) ?? []
          starts.push(row)
          grouped.set(row.cleaner_id, starts)
        }
        setResult({ jobId, rows: grouped })
      } catch {
        if (!controller.signal.aborted) console.warn('Could not refresh shift starts for this job.')
      }
    }
    void load()
    const timer = window.setInterval(load, 30_000)
    window.addEventListener('online', load)
    return () => {
      controller.abort()
      window.clearInterval(timer)
      window.removeEventListener('online', load)
    }
  }, [jobId])
  return result && result.jobId === jobId ? result.rows : empty
}
