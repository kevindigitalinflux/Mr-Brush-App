import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createCleanerCache, readCleanerWork, type GuideCopy, type WorkJob } from '../src/lib/cleanerCache.ts'

const date = '2026-12-04'
const cleaner = (id: string) => ({ id, name: 'Fixture', display_id: 'Fixture', company_id: 'company' })
const job: WorkJob = { id: 'job', date, siteName: 'Fixture Site', address: '', status: 'not_started', zones: [] }

function fixture() {
  const values = new Map<string, unknown>()
  const cache = createCleanerCache({
    async clear() { values.clear() },
    async keys() { return [...values.keys()] },
    async getItem<T>(key: string) { return (values.get(key) as T) ?? null },
    async removeItem(key) { values.delete(key) },
    async setItem<T>(key: string, value: T) { values.set(key, value); return value },
  })
  return { cache, values }
}

test('saved work is keyed by cleaner and date, with empty dates saved explicitly', async () => {
  const { cache } = fixture()
  await cache.activate(cleaner('a'))
  await cache.saveDays('a', [date, '2026-12-05'], [job])
  assert.deepEqual(await cache.day('a', date), [job])
  assert.deepEqual(await cache.day('a', '2026-12-05'), [])
  assert.equal(await cache.day('a', '2026-12-06'), null)
  assert.equal(await cache.day('b', date), null)
  assert.equal(await cache.identity('b'), null)
  assert.equal(await cache.job('b', job.id, [date]), null)
})

test('sign-out and account switches clear work and reject late writes from the old owner', async () => {
  const { cache, values } = fixture()
  await cache.activate(cleaner('a'))
  await cache.activate(cleaner('a'))
  await cache.saveJob('a', job)
  await cache.activate(null)
  await cache.saveJob('a', job)
  assert.equal(values.size, 0)
  await cache.activate(cleaner('a'))
  await cache.saveJob('a', job)
  await cache.activate(cleaner('b'))
  await cache.saveDays('a', [date], [job])
  assert.equal(await cache.identity('a'), null)
  assert.equal(await cache.day('b', date), null)
  assert(!values.has('a/' + date))
})

test('rejected, offline and hanging requests use saved work without masking a live empty list', async () => {
  const cached = async () => [job]
  const failed = async () => { throw Error('Fixture network failure') }
  assert.deepEqual(await readCleanerWork(failed, cached, { online: true }), { source: 'saved', data: [job] })
  let aborted = false
  const hanging = (signal: AbortSignal) => new Promise<WorkJob[]>(() => {
    signal.addEventListener('abort', () => { aborted = true })
  })
  assert.deepEqual(await readCleanerWork(hanging, cached, { online: true, timeoutMs: 5 }), { source: 'saved', data: [job] })
  assert(aborted)
  assert.deepEqual(await readCleanerWork(failed, async () => null, { online: false }), { source: 'unavailable', data: null })
  assert.deepEqual(await readCleanerWork(async () => [], cached, { online: true }), { source: 'live', data: [] })
})

const fixtureGuide: GuideCopy = {
  hash: 'fixture-revision',
  savedAt: Date.UTC(2026, 11, 4),
  sections: [{
    id: 'fixture-section', facility_id: 'fixture-facility', sort: 1, slug: 'fixture',
    title: { en: 'Fixture guide', es: 'Guía de prueba' }, summary: null, time_label: null,
    steps: [{ t: { en: 'Fixture step', es: 'Paso de prueba' }, photos: ['fixture.png'] }],
  }],
  photos: { 'fixture-facility/fixture.png': new Blob(['synthetic bytes'], { type: 'image/png' }) },
}

test('guide sections and Blob bytes stay with their owner and survive the work date cleanup', async () => {
  const { cache } = fixture()
  await cache.activate(cleaner('a'))
  await cache.beginGuideRefresh('a', 'first')
  assert(await cache.saveGuide('a', 'first', fixtureGuide))
  await cache.saveDays('a', [date], [job])
  assert.equal((await cache.guide('b', fixtureGuide.savedAt)).copy, null)
  const saved = (await cache.guide('a', fixtureGuide.savedAt)).copy
  assert.deepEqual(saved?.sections, fixtureGuide.sections)
  const image = saved?.photos['fixture-facility/fixture.png']
  assert(image instanceof Blob)
  assert.equal(await image.text(), 'synthetic bytes')

  await cache.activate(cleaner('b'))
  assert.equal((await cache.guide('a', fixtureGuide.savedAt)).copy, null)
  assert.equal(await cache.saveGuide('a', 'first', fixtureGuide), false)
  await cache.beginGuideRefresh('b', 'second')
  await cache.saveGuide('b', 'second', fixtureGuide)
  await cache.activate(null)
  assert.deepEqual(await cache.guide('b', fixtureGuide.savedAt), { copy: null, expired: false })
})

test('an empty online result removes the guide and fences off delayed photo writes', async () => {
  const { cache, values } = fixture()
  await cache.activate(cleaner('a'))
  await cache.beginGuideRefresh('a', 'first')
  await cache.saveGuide('a', 'first', fixtureGuide)
  await cache.beginGuideRefresh('a', 'empty')
  assert(await cache.saveGuide('a', 'empty', null))
  assert.equal(values.has('guide/a'), false)
  assert.equal(await cache.saveGuide('a', 'first', fixtureGuide), false)
  assert.equal(await cache.saveGuide('a', 'empty', fixtureGuide), false)
})

test('a guide expires after 60 days and the store discards its contents', async () => {
  const { cache, values } = fixture()
  await cache.activate(cleaner('a'))
  await cache.beginGuideRefresh('a', 'first')
  await cache.saveGuide('a', 'first', fixtureGuide)
  const expires = fixtureGuide.savedAt + 60 * 24 * 60 * 60 * 1000
  assert((await cache.guide('a', expires - 1)).copy)
  assert.deepEqual(await cache.guide('a', expires), { copy: null, expired: true })
  assert.deepEqual(values.get('guide/a'), { copy: null, expired: true, revision: 'first' })
  assert.equal((await cache.guide('a', expires + 1)).expired, true)
})
