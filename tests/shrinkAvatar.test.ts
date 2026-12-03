import assert from 'node:assert/strict'
import { test } from 'node:test'
import { avatarCrop } from '../src/lib/shrinkAvatar.ts'

test('centres a square avatar crop for landscape, portrait and square photos', () => {
  assert.deepEqual(avatarCrop(4032, 3024), { x: 504, y: 0, size: 3024 })
  assert.deepEqual(avatarCrop(3024, 4032), { x: 0, y: 504, size: 3024 })
  assert.deepEqual(avatarCrop(120, 120), { x: 0, y: 0, size: 120 })
})
