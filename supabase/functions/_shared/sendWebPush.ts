// @ts-types="npm:@types/web-push@3.6.4"
import webpush from 'npm:web-push@3.6.7'
import type { SupabaseClient } from 'npm:@supabase/supabase-js@2.105.4'
import { safePushEndpoint } from './pushEndpoint.ts'

export type PushDevice = {
  id: string
  profile_id: string
  endpoint: string
  p256dh: string
  auth_key: string
}

function deviceMatch(device: PushDevice) {
  return { id: device.id, profile_id: device.profile_id, p256dh: device.p256dh, auth_key: device.auth_key }
}

/** Sends only to an active binding belonging to the given recipient. No provider error bodies leave this module. */
export async function sendWebPush(
  db: SupabaseClient, device: PushDevice, payload: object, ttl: number,
  keys: { publicKey: string; privateKey: string },
  transport = webpush.sendNotification.bind(webpush),
): Promise<'accepted' | 'accepted_unrecorded' | 'gone' | 'retry' | 'refused' | 'unknown'> {
  const match = deviceMatch(device)
  const endpoint = safePushEndpoint(device.endpoint)
  if (!endpoint) return 'refused'
  const { data, error: readError } = await db.from('push_subscriptions').select('id')
    .match(match).is('disabled_at', null).maybeSingle()
  if (readError) return 'retry'
  if (!data) return 'gone'

  try {
    await transport({ endpoint, keys: { p256dh: device.p256dh, auth: device.auth_key } },
      JSON.stringify(payload), {
        TTL: ttl, timeout: 8000,
        vapidDetails: { subject: 'mailto:mrbrushandco@gmail.com', ...keys },
      })
  } catch (error) {
    const status = typeof error === 'object' && error && 'statusCode' in error ? Number(error.statusCode) : 0
    const gone = status === 404 || status === 410
    const table = db.from('push_subscriptions')
    const { error: writeError } = gone
      ? await table.delete().match(match)
      : await table.update({ last_error_at: new Date().toISOString() }).match(match)
    if (writeError) console.warn('Could not record push subscription failure.')
    if (gone) return 'gone'
    if (status === 429 || status >= 500) return 'retry'
    return status ? 'refused' : 'unknown'
  }

  const result = await db.from('push_subscriptions')
    .update({ last_success_at: new Date().toISOString() }).match(match).is('disabled_at', null).select('id').maybeSingle()
  if (result.error || !result.data) {
    console.warn('Push accepted but subscription success could not be recorded.')
    return 'accepted_unrecorded'
  }
  return 'accepted'
}
