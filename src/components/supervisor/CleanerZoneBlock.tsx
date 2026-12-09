import type { ReactNode } from 'react'
import { useTranslation } from '../../lib/useTranslation'
import { CleanerCollapsibleBlock } from './CleanerCollapsibleBlock'

/** Shows a cleaner's zone count and progress even when their list is closed. */
export function CleanerZoneBlock({ name, photoUrl, unassigned, done, total, expanded, onToggle, children }: {
  name: string
  photoUrl?: string
  unassigned: boolean
  done: number
  total: number
  expanded: boolean
  onToggle: () => void
  children: ReactNode
}) {
  const t = useTranslation()
  return (
    <CleanerCollapsibleBlock name={name} photoUrl={photoUrl} unassigned={unassigned} expanded={expanded} onToggle={onToggle}
      summary={t('sv_zone_group_progress').replace('{done}', String(done)).replace('{total}', String(total))}>
      {children}
    </CleanerCollapsibleBlock>
  )
}
