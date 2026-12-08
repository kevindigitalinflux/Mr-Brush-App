import assert from 'node:assert/strict'
import test from 'node:test'
import { applyZoneOrder, moveZone, nextZoneOrder, reorderCleanerZones } from '../src/lib/zoneOrder.ts'

test('the next order is max plus one, starting at one for an empty job', () => {
  assert.equal(nextZoneOrder(null), 1)
  assert.equal(nextZoneOrder(18), 19)
})

test('moves a zone up, down, or across a job without mutating the previous order', () => {
  const ids = ['a', 'b', 'c', 'd']
  assert.deepEqual(moveZone(ids, 1, 0), ['b', 'a', 'c', 'd'])
  assert.deepEqual(moveZone(ids, 1, 2), ['a', 'c', 'b', 'd'])
  assert.deepEqual(moveZone(ids, 3, 0), ['d', 'a', 'b', 'c'])
  assert.equal(moveZone(ids, 0, -1), ids)
  assert.deepEqual(ids, ['a', 'b', 'c', 'd'])
})

test('applies the job order while keeping newly added rows', () => {
  const rows = [{ id: 'a' }, { id: 'b' }, { id: 'new' }, { id: 'newer' }]
  assert.deepEqual(applyZoneOrder(rows, ['b', 'old', 'a']).map((row) => row.id), ['b', 'a', 'new', 'newer'])
})

const mixedZones = [
  { id: 'a1', cleaner_id: 'a' }, { id: 'b1', cleaner_id: 'b' }, { id: 'a2', cleaner_id: 'a' },
  { id: 'u1', cleaner_id: null }, { id: 'a3', cleaner_id: 'a' }, { id: 'b2', cleaner_id: 'b' },
  { id: 'u2', cleaner_id: null },
]
const cleanerA = ['a1', 'a2', 'a3']

test('reorders first, middle and last cleaner slots without moving interleaved zones', () => {
  assert.deepEqual(reorderCleanerZones(mixedZones, 'a', cleanerA, moveZone(cleanerA, 2, 0)),
    ['a3', 'b1', 'a1', 'u1', 'a2', 'b2', 'u2'])
  assert.deepEqual(reorderCleanerZones(mixedZones, 'a', cleanerA, moveZone(cleanerA, 0, 1)),
    ['a2', 'b1', 'a1', 'u1', 'a3', 'b2', 'u2'])
  assert.deepEqual(reorderCleanerZones(mixedZones, 'a', cleanerA, moveZone(cleanerA, 0, 2)),
    ['a2', 'b1', 'a3', 'u1', 'a1', 'b2', 'u2'])
})

test('unassigned zones can move only into unassigned slots', () => {
  assert.deepEqual(reorderCleanerZones(mixedZones, null, ['u1', 'u2'], ['u2', 'u1']),
    ['a1', 'b1', 'a2', 'u2', 'a3', 'b2', 'u1'])
})

test('rejects stale groups, duplicate IDs and IDs belonging to another cleaner', () => {
  assert.throws(() => reorderCleanerZones(mixedZones, 'a', ['a2', 'a1', 'a3'], cleanerA))
  assert.throws(() => reorderCleanerZones(mixedZones, 'a', cleanerA, ['a2', 'a2', 'a3']))
  assert.throws(() => reorderCleanerZones(mixedZones, 'a', cleanerA, ['a2', 'b2', 'a3']))
})
