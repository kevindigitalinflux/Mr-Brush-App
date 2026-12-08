import { titleBatches, titleFilter } from '../../supabase/functions/translate-titles/logic'
import { withNetworkTimeout, type WorkJob } from './cleanerCache'
import type { Language } from './i18n'
import { supabase } from './supabase'

/** Applies the cleaner's saved language while keeping original names in the work copy. */
export function localizeZoneTitles(jobs: WorkJob[], titles: ReadonlyMap<string, string>) {
  if (!titles.size) return jobs
  return jobs.map((job) => ({
    ...job,
    zones: job.zones.map((zone) => ({ ...zone, name: titles.get(zone.name.trim()) ?? zone.name })),
  }))
}

/** Reads company translations first and invokes the Edge Function only for missing titles. */
export async function refreshZoneTitles(
  jobs: WorkJob[], companyId: string, language: Language, saved: ReadonlyMap<string, string>,
  onRead: (translations: Map<string, string>) => Promise<void>, signal: AbortSignal,
) {
  if (language === 'en' || !companyId) return
  const titles = [...new Set(jobs.flatMap((job) => job.zones.map((zone) => zone.name.trim())))]
    .filter((title) => title && [...title].length <= 200 && !title.includes('\0') && !saved.has(title))
  if (!titles.length) return

  async function read(requested: string[]) {
    return withNetworkTimeout(async (request) => {
      const rows = await Promise.all(titleBatches(requested).map(async (batch) => {
        const { data, error } = await supabase.from('zone_title_translations')
          .select('source_text, translated_text').eq('company_id', companyId).eq('target_lang', language)
          .filter('source_text', 'in', titleFilter(batch)).abortSignal(request)
        if (error) throw new Error('Could not read saved zone titles')
        return data as { source_text: string; translated_text: string }[]
      }))
      return new Map(rows.flat().map((row) => [row.source_text, row.translated_text]))
    }, 4000, signal)
  }

  const found = await read(titles)
  await onRead(found)
  const missing = titles.filter((title) => !found.has(title))
  for (let start = 0; start < missing.length; start += 40) {
    const batch = missing.slice(start, start + 40)
    const { error } = await withNetworkTimeout((request) => supabase.functions.invoke('translate-titles', {
      body: { titles: batch, target: language }, signal: request,
    }), 14000, signal)
    if (error) console.warn('Could not request translated zone titles.')
    await onRead(await read(batch))
  }
}
