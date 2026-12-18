import type { ReactNode } from 'react'
import { londonShiftTime } from '../../lib/shiftTiming'
import { useTranslation } from '../../lib/useTranslation'
import { CleanerCollapsibleBlock } from './CleanerCollapsibleBlock'

/** Shows a cleaner's zone count and progress even when their list is closed. */
export function CleanerZoneBlock({ name, photoUrl, unassigned, done, total, expanded, onToggle, shiftStarts, children }: {
  name: string
  photoUrl?: string
  unassigned: boolean
  done: number
  total: number
  shiftStarts?: { schedule_id: string; started_at: string | null }[]
  expanded: boolean
  onToggle: () => void
  children: ReactNode
}) {
  const t = useTranslation()
  const progress = t('sv_zone_group_progress').replace('{done}', String(done)).replace('{total}', String(total))
  return (
    <CleanerCollapsibleBlock name={name} photoUrl={photoUrl} unassigned={unassigned} expanded={expanded} onToggle={onToggle}
      summary={shiftStarts?.length ? <span className="block max-w-28 text-right">
        {progress}
        {shiftStarts.map(({ started_at: startedAt, schedule_id: scheduleId }) => <span key={scheduleId} className="block font-bold">
          {startedAt ? t('shift_sv_started_at').replace('{time}', londonShiftTime(startedAt)) : t('shift_sv_not_started')}
        </span>)}
      </span> : progress}>
      {children}
    </CleanerCollapsibleBlock>
  )
}
