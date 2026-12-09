import { createClient } from 'npm:@supabase/supabase-js@2.105.4'
// @ts-types="npm:@types/web-push@3.6.4"
import webpush from 'npm:web-push@3.6.7'
import { safePushEndpoint, testPushCopy } from './policy.ts'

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
    if (!url || !serviceKey || !publicKey || !privateKey) return reply(503, 'not_configured')
    const db = createClient(url, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } })
    const { data: { user }, error: authError } = await db.auth.getUser(token)
    if (authError || !user || user.is_anonymous) return reply(401, 'not_signed_in')

    let input: { endpoint?: unknown; language?: unknown }
    try {
      const raw = await request.text()
      if (raw.length > 5200) return reply(400, 'invalid_endpoint')
      input = JSON.parse(raw)
    } catch {
      return reply(400, 'invalid_endpoint')
    }
    const endpoint = safePushEndpoint(input?.endpoint)
    const language = input?.language === 'en' || input?.language === 'es' || input?.language === 'pt' ? input.language : null
    if (!endpoint) return reply(400, 'invalid_endpoint')

    const { data: profile, error: profileError } = await db.from('profiles')
      .select('role, is_active, language_preference').eq('id', user.id).maybeSingle()
    if (profileError) return reply(500, 'test_failed')
    if (!profile?.is_active || !['cleaner', 'supervisor'].includes(profile.role)) return reply(403, 'staff_only')
    const { data: subscription, error: readError } = await db.from('push_subscriptions')
      .select('id, p256dh, auth_key').eq('profile_id', user.id).eq('endpoint', endpoint).is('disabled_at', null).maybeSingle()
    if (readError) return reply(500, 'test_failed')
    if (!subscription) return reply(404, 'device_not_enabled')

    const { data: claimed, error: claimError } = await db.rpc('claim_test_push', { p_profile_id: user.id })
    if (claimError) return reply(500, 'test_failed')
    if (!claimed) return reply(429, 'please_wait')

    // Match the owner and keys again when writing so a transfer cannot inherit an old send result.
    const table = db.from('push_subscriptions')
    const match = { id: subscription.id, profile_id: user.id, p256dh: subscription.p256dh, auth_key: subscription.auth_key }
    try {
      await webpush.sendNotification({
        endpoint,
        keys: { p256dh: subscription.p256dh, auth: subscription.auth_key },
      }, JSON.stringify(testPushCopy(language ?? profile.language_preference, profile.role, user.id)), {
        TTL: 60, timeout: 8000,
        vapidDetails: { subject: 'mailto:mrbrushandco@gmail.com', publicKey, privateKey },
      })
    } catch (error) {
      const status = typeof error === 'object' && error && 'statusCode' in error ? Number(error.statusCode) : 0
      const permanent = status === 404 || status === 410
      const { error: writeError } = permanent
        ? await table.delete().match(match)
        : await table.update({ last_error_at: new Date().toISOString() }).match(match)
      if (writeError) console.warn('Test push failure status could not be recorded.')
      return reply(permanent ? 410 : 502, permanent ? 'device_expired' : 'test_failed')
    }
    const result = await table.update({ last_success_at: new Date().toISOString() }).match(match).select('id').maybeSingle()
    if (result.error || !result.data) return reply(409, 'device_not_enabled')
    return reply(200, 'accepted')
  } catch {
    console.warn('Test push could not be processed.')
    return reply(500, 'test_failed')
  }
})
