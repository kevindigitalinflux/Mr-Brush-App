import { createClient, type SupabaseClient } from 'npm:@supabase/supabase-js@2.105.4'
import { sendWebPush, type PushDevice } from '../_shared/sendWebPush.ts'
import { runNotificationQueue, validNotifySecret, type Sender, type PreparedNotification, type ClaimedNotification } from './sender.ts'
import { sendNotificationEmail } from './smtp.ts'
import { sendSmsWorks } from './smsworks.ts'
import { renderNotification } from './copy.ts'
import { isShiftKind } from './shiftCopy.ts'

function createSender(db: SupabaseClient, projectUrl: string, notificationSecret: string): Sender {
  const args = (claim: ClaimedNotification) => ({ p_id: claim.id, p_claim: claim.claim_token })
  const prepare: Sender['prepare'] = async (claim) => {
    const { data, error } = await db.rpc('prepare_notification', args(claim))
    if (error) throw new Error('queue_prepare_failed')
    return data as PreparedNotification | null
  }
  return {
    async claim() {
      const { data, error } = await db.rpc('claim_notification_queue')
      if (error) throw new Error('queue_claim_failed')
      return data as ClaimedNotification[]
    },
    prepare,
    async recordReminder(claim, message) {
      const { error } = await db.rpc('record_notification_reminder', {
        ...args(claim), p_title: message.title, p_message: message.body,
      })
      if (error) throw new Error('queue_bell_failed')
    },
    async push(claim, item) {
      const { data, error } = await db.from('push_subscriptions').select('id, profile_id, endpoint, p256dh, auth_key')
        .eq('profile_id', item.recipient_id).is('disabled_at', null)
      if (error) return ['retry']
      const devices = data as PushDevice[]
      if (!devices.length) return []
      const publicKey = Deno.env.get('VAPID_PUBLIC_KEY')
      const privateKey = Deno.env.get('VAPID_PRIVATE_KEY')
      if (!publicKey || !privateKey) return ['unconfigured']
      const current = await prepare(claim)
      if (!current || current.kind === 'install_link' || current.kind === 'alert_text') return null
      const payload = { ...renderNotification(current.kind, current.params, current.language),
        owner: current.recipient_id, kind: current.kind, role: current.role, url: current.url,
        ...(isShiftKind(current.kind) || current.kind === 'complaint' ? { eventId: current.id } : {}) }
      return await Promise.all(devices.map((device) => sendWebPush(db, device, payload, 60, { publicKey, privateKey })
        .catch(() => 'unknown' as const)))
    },
    email(item, message) {
      return sendNotificationEmail(Deno.env.get('GMAIL_APP_PASSWORD'), item.email!, message.title, message.body, item.id, item.channel === 'email')
    },
    async sms(item, content) {
      const phone = item.phone ?? ''
      const result = await sendSmsWorks({ token: Deno.env.get('SMSWORKS_TOKEN'), notificationSecret,
        projectUrl, phone, queueId: item.id, content })
      if (result.status === 'accepted') {
        try {
          const { error } = await db.rpc('record_sms_submit', { p_queue: item.id, p_phone: phone,
            p_message_id: result.messageId, p_segments: result.segments })
          if (error) console.warn('Could not record SMS acceptance.')
        } catch {
          console.warn('Could not record SMS acceptance.')
        }
      }
      return result
    },
    async finish(claim, outcome) {
      const { error } = await db.rpc('finish_notification', {
        ...args(claim), p_outcome: outcome.status, p_channel: outcome.channel, p_error: outcome.error,
      })
      if (error) throw new Error('queue_finish_failed')
    },
  }
}

Deno.serve(async (request) => {
  const reply = (status: number, body: object) => Response.json(body, { status, headers: { 'Cache-Control': 'no-store' } })
  if (request.method !== 'POST') return reply(405, { error: 'method_not_allowed' })
  const secret = request.headers.get('x-notify-secret')
  if (!secret || !/^[A-Za-z0-9_-]{32,128}$/.test(secret)) return reply(401, { error: 'unauthorized' })
  try {
    const url = Deno.env.get('SUPABASE_URL')
    const key = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')
    if (!url || !key) return reply(503, { error: 'not_configured' })
    const db = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } })
    const { data: expected, error } = await db.rpc('notification_secret')
    if (error || !expected) return reply(503, { error: 'secret_unavailable' })
    if (!validNotifySecret(secret, expected)) return reply(401, { error: 'unauthorized' })
    // Scheduling metadata is accepted only from the database, never from the request.
    const result = await runNotificationQueue(createSender(db, url, expected))
    return reply(result.unrecorded ? 500 : 200, result)
  } catch {
    console.warn('Notification queue run failed.')
    return reply(500, { error: 'queue_run_failed' })
  }
})
