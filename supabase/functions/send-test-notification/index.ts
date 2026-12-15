import { createClient } from 'npm:@supabase/supabase-js@2.105.4'
import { safePushEndpoint, testPushCopy } from './policy.ts'
import { deliverTestEmail } from './testEmail.ts'
import { sendWebPush } from '../_shared/sendWebPush.ts'

const origins = new Set(['https://app.mrbrushandco.co.uk', 'https://mr-brush-app.pages.dev'])

Deno.serve(async (request) => {
  const origin = request.headers.get('origin')
  const headers = new Headers({
    'content-type': 'application/json', 'cache-control': 'no-store', vary: 'Origin',
    'access-control-allow-headers': 'authorization, apikey, content-type, x-client-info',
    'access-control-allow-methods': 'POST, OPTIONS',
  })
  const reply = (status: number, code: string) => new Response(JSON.stringify({ code }), { status, headers })
  if (origin && !origins.has(origin)) return reply(403, 'origin_denied')
  if (origin) headers.set('access-control-allow-origin', origin)
  if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers })
  if (request.method !== 'POST') return reply(405, 'method_not_allowed')
  const token = request.headers.get('authorization')?.match(/^Bearer (\S+)$/i)?.[1]
  if (!token) return reply(401, 'not_signed_in')

  try {
    const url = Deno.env.get('SUPABASE_URL')
    const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')
    const publicKey = Deno.env.get('VAPID_PUBLIC_KEY')
    const privateKey = Deno.env.get('VAPID_PRIVATE_KEY')
    if (!url || !serviceKey) return reply(503, 'not_configured')
    const db = createClient(url, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } })
    const { data: { user }, error: authError } = await db.auth.getUser(token)
    if (authError || !user || user.is_anonymous) return reply(401, 'not_signed_in')

    let input: { endpoint?: unknown; language?: unknown; channel?: unknown }
    try {
      const raw = await request.text()
      if (raw.length > 5200) return reply(400, 'invalid_endpoint')
      input = JSON.parse(raw)
    } catch {
      return reply(400, 'invalid_endpoint')
    }
    const isEmail = input?.channel === 'email'
    const endpoint = isEmail ? null : safePushEndpoint(input?.endpoint)
    const language = input?.language === 'en' || input?.language === 'es' || input?.language === 'pt' ? input.language : null
    if (!isEmail && !endpoint) return reply(400, 'invalid_endpoint')

    const { data: profile, error: profileError } = await db.from('profiles')
      .select('role, is_active, language_preference').eq('id', user.id).maybeSingle()
    if (profileError) return reply(500, 'test_failed')
    if (!profile?.is_active || !['cleaner', 'supervisor'].includes(profile.role)) return reply(403, 'staff_only')
    if (isEmail) {
      const result = await deliverTestEmail(db, user.id, Deno.env.get('GMAIL_APP_PASSWORD'))
      return reply(result.status, result.code)
    }
    if (!publicKey || !privateKey) return reply(503, 'not_configured')
    if (!endpoint) return reply(400, 'invalid_endpoint')
    const { data: subscription, error: readError } = await db.from('push_subscriptions')
      .select('id, p256dh, auth_key').eq('profile_id', user.id).eq('endpoint', endpoint).is('disabled_at', null).maybeSingle()
    if (readError) return reply(500, 'test_failed')
    if (!subscription) return reply(404, 'device_not_enabled')

    const { data: claimed, error: claimError } = await db.rpc('claim_test_push', { p_profile_id: user.id })
    if (claimError) return reply(500, 'test_failed')
    if (!claimed) return reply(429, 'please_wait')

    const outcome = await sendWebPush(db, { ...subscription, profile_id: user.id, endpoint },
      testPushCopy(language ?? profile.language_preference, profile.role, user.id), 60, { publicKey, privateKey })
    if (outcome === 'accepted') return reply(200, 'accepted')
    if (outcome === 'accepted_unrecorded') return reply(409, 'device_not_enabled')
    if (outcome === 'gone') return reply(410, 'device_expired')
    return reply(502, 'test_failed')
  } catch {
    console.warn('Test notification could not be processed.')
    return reply(500, 'test_failed')
  }
})
