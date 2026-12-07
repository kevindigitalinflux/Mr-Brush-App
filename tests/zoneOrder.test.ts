import assert from 'node:assert/strict'
import test from 'node:test'
import { applyZoneOrder, moveZone, nextZoneOrder } from '../src/lib/zoneOrder.ts'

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
