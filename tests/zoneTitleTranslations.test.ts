import assert from 'node:assert/strict'
import test from 'node:test'
import {
  parseTitleRequest, resolveTitles, splitTitlePrefix, titleBatches, titleFilter, type Translation,
} from '../supabase/functions/translate-titles/logic.ts'

test('keeps number and time prefixes out of the translated text', () => {
  for (const [title, prefix, text] of [
    ['03 Â· 06:50 Open studio', '03 Â· 06:50 ', 'Open studio'],
    ['03 · 06:50 Open studio, Second floor', '03 · 06:50 ', 'Open studio, Second floor'],
    ['Bins', '', 'Bins'],
    ['08:20 Bins', '08:20 ', 'Bins'],
    ['10 Â· 08:20 Bins', '10 Â· 08:20 ', 'Bins'],
    ['10 · Bins', '10 · ', 'Bins'],
  ]) assert.deepEqual(splitTitlePrefix(title), { prefix, text })
})

test('limits inputs, trims and deduplicates titles, and quotes REST filter values', () => {
  assert.deepEqual(parseTitleRequest({ titles: [' Bins ', 'Bins'], target: 'pt' }), {
    titles: ['Bins'], target: 'pt', requested: 2,
  })
  for (const value of [
    { titles: ['x'.repeat(201)], target: 'pt' }, { titles: Array(41).fill('Bins'), target: 'es' },
    { titles: [''], target: 'es' }, { titles: [1], target: 'es' }, { titles: ['Bins'], target: 'fr' },
    { titles: ['Bins'], target: 'es', company_id: 'untrusted' },
  ]) assert.equal(parseTitleRequest(value), null)
  assert.equal(titleFilter(['Bins, left', 'op"en']), '("Bins, left","op\\"en")')
  assert.deepEqual(titleBatches(Array.from({ length: 43 }, (_, index) => String(index))).map((batch) => batch.length), [40, 3])
})

test('charges one mock Google request for new titles and zero when the same title repeats', async () => {
  const cache = new Map<string, Translation>()
  const calls: string[][] = []
  const services = {
    read: async (titles: string[]) => titles.flatMap((title) => cache.get(title) ?? []),
    claim: async (titles: string[]) => titles,
    translate: async (titles: string[]) => {
      calls.push(titles)
      return [
        { translatedText: 'Estudio abierto', detectedSourceLanguage: 'en' },
        { translatedText: 'Copy', detectedSourceLanguage: 'es' },
      ]
    },
    save: async (rows: Translation[]) => {
      for (const row of rows) cache.set(row.source_text, row)
    },
  }
  const source = '03 · 06:50 Open studio'
  const titles = [source, 'Contenedores']
  const first = { cached: 0, sent: 0 }
  const second = { cached: 0, sent: 0 }
  assert.deepEqual(await resolveTitles(titles, 'es', services, first), {
    [source]: '03 · 06:50 Estudio abierto', Contenedores: 'Contenedores',
  })
  assert.deepEqual(await resolveTitles(titles, 'es', services, second), {
    [source]: '03 · 06:50 Estudio abierto', Contenedores: 'Contenedores',
  })
  assert.deepEqual(calls, [['Open studio', 'Contenedores']])
  assert.deepEqual(first, { cached: 0, sent: 2 })
  assert.deepEqual(second, { cached: 2, sent: 0 })
})

test('retains original titles without caching failed or already claimed work', async () => {
  const title = '08:20 Bins'
  const counts = { cached: 0, sent: 0 }
  const services = {
    read: async () => [],
    claim: async () => [title],
    translate: async () => { throw new Error('mock Google unavailable') },
    save: async () => assert.fail('should not cache a failed translation'),
  }
  assert.deepEqual(await resolveTitles([title], 'pt', services, counts), { [title]: title })
  assert.deepEqual(counts, { cached: 0, sent: 1, error: 'google_request_failed' })
  const concurrent = { cached: 0, sent: 0 }
  assert.deepEqual(await resolveTitles([title], 'pt', { ...services, claim: async () => [] }, concurrent), {
    [title]: title,
  })
  assert.deepEqual(concurrent, { cached: 0, sent: 0 })
})
