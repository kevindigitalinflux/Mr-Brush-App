import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createCleanerCache, readCleanerWork, type WorkJob } from '../src/lib/cleanerCache.ts'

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

test('offline titles survive a work refresh and stay scoped by language and company', async () => {
  const { cache } = fixture()
  await cache.activate(cleaner('a'))
  await cache.saveZoneTitles('a', 'company', 'es', new Map([['Bins', 'Contenedores']]))
  await cache.saveDays('a', [date], [job])
  assert.equal((await cache.zoneTitles('a', 'company', 'es')).get('Bins'), 'Contenedores')
  assert.equal((await cache.zoneTitles('a', 'company', 'pt')).size, 0)
  assert.equal((await cache.zoneTitles('b', 'company', 'es')).size, 0)
  await cache.activate({ ...cleaner('a'), company_id: 'new-company' })
  await cache.saveZoneTitles('a', 'company', 'es', new Map([['Bins', 'Contenedores']]))
  assert.equal((await cache.zoneTitles('a', 'new-company', 'es')).size, 0)
})
