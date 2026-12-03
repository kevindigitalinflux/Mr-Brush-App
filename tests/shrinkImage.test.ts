import assert from 'node:assert/strict'
import { test } from 'node:test'
import { shrinkImageDimensions } from '../src/lib/shrinkImage.ts'

test('limits a landscape image to a 2048 px long edge', () => {
  assert.deepEqual(shrinkImageDimensions(4032, 3024), { width: 2048, height: 1536 })
})

test('limits a portrait image to a 2048 px long edge', () => {
  assert.deepEqual(shrinkImageDimensions(3024, 4032), { width: 1536, height: 2048 })
})

test('does not upscale smaller images', () => {
  assert.deepEqual(shrinkImageDimensions(800, 600), { width: 800, height: 600 })
})

test('keeps dimensions at the 2048 px limit and preserves a thin edge', () => {
  assert.deepEqual(shrinkImageDimensions(2048, 1365), { width: 2048, height: 1365 })
  assert.deepEqual(shrinkImageDimensions(1, 8192), { width: 1, height: 2048 })
})
