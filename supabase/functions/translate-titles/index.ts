import { createClient, type SupabaseClient } from 'npm:@supabase/supabase-js@2.105.4'
import { parseTitleRequest, resolveTitles, titleBatches, titleFilter, type GoogleTitle, type Translation } from './logic.ts'

const allowedOrigins = new Set(['https://app.mrbrushandco.co.uk', 'https://mr-brush-app.pages.dev'])
const cacheTable = 'zone_title_translations'
const leaseTable = 'zone_title_translation_leases'

function headersFor(request: Request) {
  const origin = request.headers.get('origin') ?? ''
  const headers = new Headers({
    'content-type': 'application/json', 'cache-control': 'no-store', vary: 'Origin',
    'access-control-allow-headers': 'authorization, apikey, content-type, x-client-info',
    'access-control-allow-methods': 'POST, OPTIONS',
  })
  if (allowedOrigins.has(origin)) headers.set('access-control-allow-origin', origin)
  return headers
}

async function googleTranslate(texts: string[], target: string, onSend: () => void): Promise<GoogleTitle[]> {
  const key = Deno.env.get('GOOGLE_TRANSLATE_API_KEY')
  if (!key) throw new Error('translation_secret_missing')
  onSend()
  const response = await fetch('https://translation.googleapis.com/language/translate/v2', {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-goog-api-key': key },
    body: JSON.stringify({ q: texts, target, format: 'text' }),
    signal: AbortSignal.timeout(8000),
  })
  if (!response.ok) throw new Error('translation_request_failed')
  const result = await response.json()
  if (!Array.isArray(result?.data?.translations)) throw new Error('translation_response_invalid')
  return result.data.translations
}

async function readTitles(db: SupabaseClient, companyId: string, target: string, titles: string[]) {
  const rows = await Promise.all(titleBatches(titles).map(async (batch) => {
    const { data, error } = await db.from(cacheTable)
      .select('source_text, translated_text, detected_lang')
      .eq('company_id', companyId).eq('target_lang', target)
      .filter('source_text', 'in', titleFilter(batch))
    if (error) throw new Error('translation_cache_read_failed')
    return data as Translation[]
  }))
  return rows.flat()
}

Deno.serve(async (request) => {
  const headers = headersFor(request)
  const json = (data: unknown, status = 200) => new Response(JSON.stringify(data), { status, headers })
  if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers })
  if (request.method !== 'POST') return json({ error: 'method_not_allowed' }, 405)

  const counts = { requested: 0, cached: 0, sent: 0, google_calls: 0, error: undefined as string | undefined }
  let db: SupabaseClient | undefined
  let leaseId: string | undefined
  try {
    const token = request.headers.get('authorization')?.match(/^Bearer (\S+)$/i)?.[1]
    if (!token) return json({ error: 'unauthorized' }, 401)
    const url = Deno.env.get('SUPABASE_URL')
    const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')
    if (!url || !serviceKey) throw new Error('translation_service_unavailable')
    db = createClient(url, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } })
    const { data: auth, error: authError } = await db.auth.getUser(token)
    if (authError || !auth.user || auth.user.is_anonymous) return json({ error: 'unauthorized' }, 401)
    const { data: profile, error } = await db.from('profiles').select('company_id, role, is_active')
      .eq('id', auth.user.id).maybeSingle()
    if (error) throw new Error('translation_profile_lookup_failed')
    if (!profile?.company_id || profile.role !== 'cleaner' || !profile.is_active) {
      return json({ error: 'forbidden' }, 403)
    }
    const raw = await request.text()
    const input = raw.length <= 100_000 ? parseTitleRequest(parseJson(raw)) : null
    if (!input) return json({ error: 'invalid_titles' }, 400)
    counts.requested = input.requested
    const admin = db
    const companyId = profile.company_id as string
    const translations = await resolveTitles(input.titles, input.target, {
      read: (titles) => readTitles(admin, companyId, input.target, titles),
      claim: async (titles) => {
        leaseId = crypto.randomUUID()
        const { data, error } = await admin.rpc('claim_zone_title_translations', {
          p_user_id: auth.user.id, p_company_id: companyId, p_titles: titles,
          p_target: input.target, p_lease_id: leaseId,
        })
        if (error) throw new Error('translation_claim_failed')
        return data as string[]
      },
      translate: (texts) => googleTranslate(texts, input.target, () => { counts.google_calls++ }),
      save: async (rows) => {
        const { error } = await admin.from(cacheTable).upsert(
          rows.map((row) => ({ ...row, company_id: companyId, target_lang: input.target })),
          { onConflict: 'company_id,source_text,target_lang', ignoreDuplicates: true },
        )
        if (error) throw new Error('translation_cache_write_failed')
      },
    }, counts)
    return json({ translations })
  } catch {
    counts.error = 'translation_service_failed'
    return json({ error: counts.error }, 502)
  } finally {
    if (db && leaseId) {
      try {
        const { error } = await db.from(leaseTable).delete().eq('lease_id', leaseId)
        if (error) counts.error ??= 'translation_lease_cleanup_failed'
      } catch {
        counts.error ??= 'translation_lease_cleanup_failed'
      }
    }
    console.info(JSON.stringify({ event: 'translate-titles', ...counts, sent: counts.google_calls ? counts.sent : 0 }))
  }
})

function parseJson(text: string): unknown {
  try {
    return JSON.parse(text)
  } catch {
    return null
  }
}
