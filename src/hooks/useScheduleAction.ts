import { useRef, useState } from 'react'
import { holdAppUpdate } from '../lib/appUpdateWork'
import { scheduleErrorKey } from '../lib/recurringSchedule'

/** Keeps a write pending and protected through completion, even if its form unmounts. */
export function useScheduleAction() {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const pending = useRef(false)

  async function run(task: () => Promise<unknown>) {
    if (pending.current) return false
    pending.current = true
    setBusy(true)
    setError(null)
    const release = holdAppUpdate()
    try {
      await task()
      return true
    } catch (error: unknown) {
      console.error('Could not save recurring schedule changes:', error)
      setError(scheduleErrorKey(error))
      return false
    } finally {
      pending.current = false
      setBusy(false)
      release()
    }
  }

  return { busy, error, run, clearError: () => setError(null) }
}
