/** Allocates the next position for an append. The database trigger does this under a job lock. */
export function nextZoneOrder(maximum: number | null) {
  return (maximum ?? 0) + 1
}

/** Moves a zone to the target position and leaves all other zones in relative order. */
export function moveZone(ids: string[], from: number, to: number) {
  if (from === to || from < 0 || to < 0 || from >= ids.length || to >= ids.length) return ids
  const ordered = ids.slice()
  const [moving] = ordered.splice(from, 1)
  ordered.splice(to, 0, moving)
  return ordered
}

/** Applies a saved ID order without dropping rows added during the save. */
export function applyZoneOrder<T extends { id: string }>(rows: T[], ids: string[]) {
  const positions = new Map(ids.map((id, index) => [id, nextZoneOrder(index)]))
  const unlisted = nextZoneOrder(ids.length)
  return rows.slice().sort((a, b) =>
    (positions.get(a.id) ?? unlisted) - (positions.get(b.id) ?? unlisted))
}

/** Replaces only one cleaner's positions in the full job order, including unassigned zones. */
export function reorderCleanerZones(
  zones: readonly { id: string; cleaner_id: string | null }[],
  cleanerId: string | null,
  expected: readonly string[],
  ordered: readonly string[],
) {
  const current = zones.filter((zone) => zone.cleaner_id === cleanerId).map((zone) => zone.id)
  const incoming = new Set(ordered)
  if (current.length !== expected.length || current.length !== ordered.length
    || current.length !== incoming.size || current.some((id, index) => id !== expected[index] || !incoming.has(id))) {
    throw new Error('The cleaner’s zone list changed')
  }
  let slot = 0
  return zones.map((zone) => zone.cleaner_id === cleanerId ? ordered[slot++] : zone.id)
}
