import { useRef, useState, type ReactNode } from 'react'
import { useSupervisorCleanerPhotos } from '../../hooks/useSupervisorCleanerPhotos'
import { useSupervisorShiftStarts } from '../../hooks/useSupervisorShiftStarts'
import { holdAppUpdate } from '../../lib/appUpdateWork'
import { useTranslation } from '../../lib/useTranslation'
import { reorderCleanerZones } from '../../lib/zoneOrder'
import { CleanerZoneBlock } from './CleanerZoneBlock'
import { SortableZoneList } from './SortableZoneList'

type GroupedZone = {
  id: string
  zone_name: string
  status: string
  cleaner_id: string | null
  cleaner_name: string | null
}

/** Keeps expansion state across view changes and scopes each drag to one cleaner. */
export function CleanerZoneGroups<Zone extends GroupedZone>({ jobId, zones, save, renderGroup, remove }: {
  jobId?: string
  zones: Zone[]
  save?: (expected: string[], ordered: string[]) => Promise<void>
  renderGroup?: (cleanerId: string | null, zones: Zone[], done: number) => ReactNode
  remove?: (id: string) => void
}) {
  const t = useTranslation()
  const [expanded, setExpanded] = useState(() => new Map<string | null, boolean>())
  const [saving, setSaving] = useState(false)
  const savingRef = useRef(false)
  const groups = new Map<string | null, Zone[]>()
  for (const zone of zones) {
    const group = groups.get(zone.cleaner_id) ?? []
    group.push(zone)
    groups.set(zone.cleaner_id, group)
  }
  const photos = useSupervisorCleanerPhotos([...groups.keys()].filter((id): id is string => id !== null))
  const starts = useSupervisorShiftStarts(jobId)
  const entries = [...groups].sort(([a], [b]) => Number(a === null) - Number(b === null))
  const assignedCount = groups.size - Number(groups.has(null))

  async function saveGroup(cleanerId: string | null, expected: string[], ordered: string[]) {
    if (!save || savingRef.current) throw new Error('A job order save is already in progress')
    const next = reorderCleanerZones(zones, cleanerId, expected, ordered)
    savingRef.current = true
    setSaving(true)
    const release = holdAppUpdate()
    try {
      await save(zones.map((zone) => zone.id), next)
    } finally {
      savingRef.current = false
      setSaving(false)
      release()
    }
  }

  return (
    <div className="space-y-3">
      {entries.map(([cleanerId, group]) => {
        const open = expanded.get(cleanerId) ?? (cleanerId === null ? assignedCount === 0 : assignedCount === 1)
        const done = group.filter((zone) => zone.status === 'completed' || zone.status === 'flagged_no_photo').length
        return (
          <CleanerZoneBlock key={cleanerId ?? 'unassigned'}
            name={cleanerId ? group[0].cleaner_name ?? t('staff_name_unavailable') : t('sv_unassigned')}
            photoUrl={cleanerId ? photos[cleanerId] : undefined} unassigned={cleanerId === null}
            expanded={open} onToggle={() => setExpanded((previous) => new Map(previous).set(cleanerId, !open))}
            shiftStarts={cleanerId ? starts.get(cleanerId) : undefined} done={done} total={group.length}>
            {save ? <SortableZoneList zones={group.map((zone) => ({ id: zone.id, label: zone.zone_name }))}
              disabled={saving} remove={remove} save={(expected, ordered) => saveGroup(cleanerId, expected, ordered)} />
              : renderGroup?.(cleanerId, group, done)}
          </CleanerZoneBlock>
        )
      })}
    </div>
  )
}
