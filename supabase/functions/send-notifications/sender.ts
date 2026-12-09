import { timingSafeEqual } from 'node:crypto'
import { renderNotification, type NotificationKind, type NotificationParams } from './copy.ts'
import { isShiftKind } from './shiftCopy.ts'

export interface ClaimedNotification {
  id: string
  claim_token: string
}

export interface PreparedNotification {
  id: string
  kind: NotificationKind
  recipient_id: string
  role: 'supervisor' | 'cleaner'
  language: string | null
  email: string | null
  url: string
  params: NotificationParams
}

export type PushResult = 'accepted' | 'accepted_unrecorded' | 'gone' | 'retry' | 'refused' | 'unknown' | 'unconfigured'
export type MailResult = 'accepted' | 'retry' | 'refused' | 'unknown' | 'unconfigured'
type Copy = ReturnType<typeof renderNotification>
type Outcome = { status: 'sent' | 'retry' | 'failed' | 'dropped'; channel: 'push' | 'email'; error: string | null }

export interface Sender {
  claim(): Promise<ClaimedNotification[]>
  prepare(claim: ClaimedNotification): Promise<PreparedNotification | null>
  recordReminder(claim: ClaimedNotification, copy: Copy): Promise<void>
  push(claim: ClaimedNotification, item: PreparedNotification, copy: Copy): Promise<PushResult[] | null>
  email(item: PreparedNotification, copy: Copy): Promise<MailResult>
  finish(claim: ClaimedNotification, outcome: Outcome): Promise<void>
}

export function validNotifySecret(header: string | null, expected: unknown) {
  const format = /^[A-Za-z0-9_-]{32,128}$/
  if (!header || !format.test(header) || typeof expected !== 'string' || !format.test(expected)) return false
  if (header.length !== expected.length) return false
  const encoder = new TextEncoder()
  return timingSafeEqual(encoder.encode(header), encoder.encode(expected))
}

async function sendClaim(sender: Sender, claim: ClaimedNotification) {
  let outcome: Outcome = { status: 'retry', channel: 'push', error: 'queue_read_error' }
  let attempted = false
  try {
    const item = await sender.prepare(claim)
    if (!item) return
    const message = renderNotification(item.kind, item.params, item.language)
    if (item.kind === 'evening' || item.kind === 'payroll' || isShiftKind(item.kind)) {
      await sender.recordReminder(claim, message)
    }
    attempted = true
    const push = await sender.push(claim, item, message)
    if (push === null) return
    if (push.includes('accepted') || push.includes('accepted_unrecorded')) {
      outcome = { status: 'sent', channel: 'push',
        error: push.every((result) => result === 'accepted' || result === 'gone') ? null : 'partial_push_result' }
    } else if (push.includes('unknown')) {
      outcome = { status: 'failed', channel: 'push', error: 'push_outcome_unknown' }
    } else if (push.includes('retry') || push.includes('unconfigured')) {
      outcome = { status: 'retry', channel: 'push', error: push.includes('unconfigured') ? 'push_not_configured' : 'push_temporary_error' }
    } else if (item.kind === 'complaint' && push.every((result) => result === 'gone') && item.email) {
      const current = await sender.prepare(claim)
      if (!current) return
      if (!current.email) {
        outcome = { status: 'dropped', channel: 'email', error: 'no_contact_email' }
      } else {
        const mail = await sender.email(current, message)
        outcome = { channel: 'email',
          status: mail === 'accepted' ? 'sent' : mail === 'retry' || mail === 'unconfigured' ? 'retry' : 'failed',
          error: mail === 'accepted' ? null : 'smtp_' + mail }
      }
    } else if (push.includes('refused')) {
      outcome = { status: 'failed', channel: 'push', error: 'push_refused' }
    } else {
      outcome = { status: 'dropped', channel: 'push',
        error: item.kind === 'complaint' ? 'no_contact_email' : 'no_push_subscription' }
    }
  } catch {
    if (attempted) outcome = { status: 'failed', channel: 'push', error: 'send_outcome_unknown' }
    console.warn('Notification processing could not be completed.')
  }
  await sender.finish(claim, outcome)
}

/** Processes a bounded claim batch and isolates a failed row from its neighbours. */
export async function runNotificationQueue(sender: Sender) {
  const claims = await sender.claim()
  const results = await Promise.allSettled(claims.map((claim) => sendClaim(sender, claim)))
  const unrecorded = results.filter(({ status }) => status === 'rejected').length
  if (unrecorded) console.warn('Notification outcomes could not be recorded.', unrecorded)
  return { claimed: claims.length, unrecorded }
}
