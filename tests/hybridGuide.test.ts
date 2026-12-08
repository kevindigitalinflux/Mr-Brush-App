import assert from 'node:assert/strict'
import { test } from 'node:test'
import { canSaveGuide, guideAccessEnded, guidePhotoSource, guideSource, GUIDE_MAX_AGE } from '../src/lib/guidePolicy.ts'
import { createGuideStore } from '../src/lib/guideStore.ts'
import { guidePhotoBlob, guidePhotoDataUrl, readGuidePhotoBytes, verifyGuidePhoto } from '../src/lib/guidePhotoBytes.ts'

const sections = [{
  id: 'section', facility_id: 'facility', slug: 'entry', time_label: null, summary: null, sort: 0,
  title: { en: 'Entry', es: 'Entrada' }, steps: [{ t: { en: 'Fixture', es: 'Prueba' }, photos: ['one.jpg'] }],
}]
const path = 'facility/one.jpg'

function fixture() {
  const values = new Map<string, unknown>()
  return {
    values,
    store: createGuideStore({
      async clear() { values.clear() },
      async keys() { return [...values.keys()] },
      async getItem<T>(key: string) { return structuredClone(values.get(key) as T ?? null) },
      async removeItem(key) { values.delete(key) },
      async setItem<T>(key: string, value: T) { values.set(key, structuredClone(value)); return value },
    }),
  }
}

const bytes = async () => readGuidePhotoBytes(new Response(new Uint8Array([1, 2, 3]), {
  headers: { 'Content-Type': 'image/jpeg; charset=binary' },
}))

test('live content wins before and after the backup appears, including an empty authorized response', () => {
  assert.equal(guideSource('waiting', true, false, true), 'loading')
  assert.equal(guideSource('waiting', true, true, true), 'saved')
  assert.equal(guideSource('ready', true, true, true), 'live')
  assert.equal(guideSource('error', true, false, true), 'saved')
  assert.equal(guideSource('waiting', false, false, true), 'saved')
  assert.equal(guideSource('error', false, true, false), 'error')
})

test('a live image wins, then a saved image, then the tile when both fail', () => {
  assert.equal(guidePhotoSource('live', 'saved', new Set()), 'live')
  assert.equal(guidePhotoSource(undefined, 'saved', new Set()), 'saved')
  assert.equal(guidePhotoSource('live', 'saved', new Set(['live'])), 'saved')
  assert.equal(guidePhotoSource('live', 'saved', new Set(['live', 'saved'])), undefined)
})

test('only the two authorized rollout IDs may use saved guides, and only as cleaners', () => {
  for (const display_id of ['C0004', 'C0005']) {
    assert.equal(canSaveGuide({ display_id, role: 'cleaner' }), true)
    assert.equal(canSaveGuide({ display_id, role: 'supervisor' }), false)
    assert.equal(canSaveGuide({ display_id, role: 'client' }), false)
  }
  assert.equal(canSaveGuide(null), false)
  assert.equal(canSaveGuide({ display_id: 'R001', role: 'cleaner' }), false)
})

test('photo bytes are cloned, read back, and rebuilt with their original type and size', async () => {
  const { store } = fixture()
  await store.activate('a')
  await store.begin('a', 'revision')
  await store.saveSections('a', 'revision', sections)
  const photo = await bytes()
  await store.savePhoto('a', 'revision', path, photo)
  const saved = (await store.read('a')).copy?.photos[path]
  assert(saved?.bytes instanceof ArrayBuffer)
  assert.equal(saved.size, 3)
  assert.equal(saved.mime, 'image/jpeg')
  assert.notEqual(saved.bytes, photo.bytes)
  assert.equal(guidePhotoDataUrl(saved), 'data:image/jpeg;base64,AQID')
  assert.deepEqual(new Uint8Array(await guidePhotoBlob(saved)?.arrayBuffer() ?? []), new Uint8Array([1, 2, 3]))
})

test('only bytes with matching metadata and a successful decoder count as saved', async () => {
  const photo = await bytes()
  assert.equal(await verifyGuidePhoto({ ...photo, size: 99 }, async () => true), false)
  assert.equal(await verifyGuidePhoto(photo, async () => { throw new Error('Corrupt image') }), false)
  assert.equal(await verifyGuidePhoto(photo, async () => true), true)
})

test('401, 403, and an empty successful response delete both data and pending write permission', async () => {
  for (const [status, count] of [[401, undefined], [403, undefined], [200, 0]]) {
    const { store, values } = fixture()
    await store.activate('a')
    await store.begin('a', 'rev')
    await store.saveSections('a', 'rev', sections)
    await store.savePhoto('a', 'rev', path, await bytes())
    if (guideAccessEnded(status as number, count)) await store.revoke('a')
    assert.equal((await store.read('a')).copy, null)
    assert.deepEqual([...values.keys()], ['owner'])
    assert.equal(await store.savePhoto('a', 'rev', path, await bytes()), null)
  }
  assert.equal(guideAccessEnded(500, 0), false)
  assert.equal(guideAccessEnded(200, 1), false)
})

test('switching users and signing out remove guide data and block a late save', async () => {
  const { store, values } = fixture()
  await store.activate('a')
  await store.begin('a', 'rev')
  await store.saveSections('a', 'rev', sections)
  assert.equal((await store.read('b')).copy, null)
  await store.activate('b')
  assert.equal(await store.saveSections('a', 'rev', sections), false)
  assert.equal((await store.read('a')).copy, null)
  await store.begin('b', 'new')
  await store.saveSections('b', 'new', sections)
  await store.savePhoto('b', 'new', path, await bytes())
  await store.activate(null)
  assert.equal(values.size, 0)
})

test('after 60 days the stored content and bytes are gone, and a refresh restores them', async () => {
  const { store, values } = fixture()
  await store.activate('a')
  await store.begin('a', 'rev')
  await store.saveSections('a', 'rev', sections, 10)
  await store.savePhoto('a', 'rev', path, await bytes())
  assert((await store.read('a', GUIDE_MAX_AGE + 9)).copy)
  assert.deepEqual(await store.read('a', GUIDE_MAX_AGE + 10), { copy: null, expired: true })
  assert(![...values.keys()].some((key) => key.startsWith('photo/') || key.startsWith('guide/')))
  await store.begin('a', 'new')
  await store.saveSections('a', 'new', sections, GUIDE_MAX_AGE + 20)
  assert.equal((await store.read('a', GUIDE_MAX_AGE + 20)).expired, false)
  assert.equal(await store.savePhoto('a', 'rev', path, await bytes()), null)
})
