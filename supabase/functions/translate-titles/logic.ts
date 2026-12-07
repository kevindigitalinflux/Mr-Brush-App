export type TitleLanguage = 'en' | 'es' | 'pt'
export type Translation = { source_text: string; translated_text: string; detected_lang: string | null }
export type GoogleTitle = { translatedText?: string; detectedSourceLanguage?: string }

/** Preserves the exact numeric and time prefix, including older imported separators. */
export function splitTitlePrefix(title: string) {
  const prefix = title.match(/^(?:\d+\s+Â?·\s*)?(?:\d{2}:\d{2}(?:\s+|$))?/u)?.[0] ?? ''
  return { prefix, text: title.slice(prefix.length) }
}

/** Validates the raw batch before deduplicating titles for lookup and billing. */
export function parseTitleRequest(value: unknown): { titles: string[]; requested: number; target: TitleLanguage } | null {
  if (!value || typeof value !== 'object' || Object.keys(value).length !== 2) return null
  const { titles, target } = value as { titles?: unknown; target?: unknown }
  if (target !== 'en' && target !== 'es' && target !== 'pt') return null
  if (!Array.isArray(titles) || titles.length < 1 || titles.length > 40) return null
  const trimmed: string[] = []
  for (const title of titles) {
    if (typeof title !== 'string') return null
    const text = title.trim()
    if (!text || [...text].length > 200 || text.includes('\0')) return null
    trimmed.push(text)
  }
  return { titles: [...new Set(trimmed)], requested: trimmed.length, target }
}

/** Encodes arbitrary free-text values for PostgREST's in filter. */
export function titleFilter(titles: readonly string[]) {
  return '(' + titles.map((title) => '"' + title.replaceAll('\\', '\\\\').replaceAll('"', '\\"') + '"').join(',') + ')'
}

/** Bounds GET URLs as well as the number of titles sent on each request. */
export function titleBatches(titles: Iterable<string>) {
  const batches: string[][] = []
  let batch: string[] = []
  let size = 0
  for (const title of new Set(titles)) {
    const length = new URLSearchParams({ v: titleFilter([title]) }).toString().length
    if (size + length > 5000 || batch.length === 40) {
      batches.push(batch)
      batch = []
      size = 0
    }
    batch.push(title)
    size += length
  }
  if (batch.length) batches.push(batch)
  return batches
}

type TitleServices = {
  read: (titles: string[]) => Promise<Translation[]>
  claim: (titles: string[]) => Promise<string[]>
  translate: (texts: string[]) => Promise<GoogleTitle[]>
  save: (translations: Translation[]) => Promise<void>
}

/** Reads the cache first, translates claimed misses, and leaves failed titles unchanged. */
export async function resolveTitles(
  titles: string[], target: TitleLanguage, services: TitleServices,
  counters: { cached: number; sent: number; error?: string },
) {
  const translations = new Map(titles.map((title) => [title, title]))
  const cached = await services.read(titles)
  counters.cached = cached.length
  const found = new Set(cached.map((row) => row.source_text))
  for (const row of cached) translations.set(row.source_text, row.translated_text)
  const missing = titles.filter((title) => !found.has(title))
  if (!missing.length) return Object.fromEntries(translations)

  const claimed = await services.claim(missing)
  const prepared = claimed.map((title) => ({ title, ...splitTitlePrefix(title) }))
  const plain = prepared.filter((entry) => entry.text)
  const rows: Translation[] = prepared.filter((entry) => !entry.text).map(({ title }) => ({
    source_text: title, translated_text: title, detected_lang: null,
  }))

  if (plain.length) {
    counters.sent = plain.length
    try {
      const result = await services.translate(plain.map((entry) => entry.text))
      plain.forEach(({ title, prefix }, index) => {
        const item = result[index]
        if (typeof item?.translatedText !== 'string' || !item.translatedText.trim()) return
        const detected = typeof item.detectedSourceLanguage === 'string' ? item.detectedSourceLanguage : null
        rows.push({ source_text: title, detected_lang: detected,
          translated_text: detected === target ? title : prefix + item.translatedText })
      })
      if (rows.length < prepared.length) counters.error = 'google_partial_response'
    } catch {
      counters.error = 'google_request_failed'
    }
  }
  if (rows.length) {
    await services.save(rows)
    for (const row of rows) translations.set(row.source_text, row.translated_text)
  }
  return Object.fromEntries(translations)
}
