import type { WorkSource } from '../../hooks/useCleanerWork'
import { useTranslation } from '../../lib/useTranslation'

/** Distinguishes a saved list, a failed load, and a successful empty result. */
export function SavedWorkNotice({ source }: { source: WorkSource }) {
  const t = useTranslation()
  if (source !== 'saved' && source !== 'unavailable') return null
  return (
    <p role="status" className="rounded-lg bg-[#F1DEAD] px-3 py-2 text-sm text-[#6F613A]">
      {t(source === 'saved' ? 'offline_saved_work' : 'offline_no_saved_work')}
    </p>
  )
}
