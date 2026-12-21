import { timingSafeEqual } from 'node:crypto'
import { renderAlertText, renderCleanerEmail, renderNotification, renderSms, type NotificationKind, type NotificationParams } from './copy.ts'

import { isShiftKind } from './shiftCopy.ts'
import type { SmsResult } from './smsworks.ts'

export interface ClaimedNotification {
  id: string
  claim_token: string
}

export interface PreparedNotification {
  id: string
  channel?: 'push' | 'email' | 'sms'
  kind: NotificationKind | 'install_link' | 'alert_text'
  phone?: string
  display_id?: string
  recipient_id: string
  role: 'supervisor' | 'cleaner'
  language: string | null
  email: string | null
  first_name?: string | null
  url: string
  params: NotificationParams
}

export type PushResult = 'accepted' | 'accepted_unrecorded' | 'gone' | 'retry' | 'refused' | 'unknown' | 'unconfigured'
export type MailResult = 'accepted' | 'retry' | 'refused' | 'unknown' | 'unconfigured'
type Copy = ReturnType<typeof renderNotification>
type Outcome = { status: 'sent' | 'retry' | 'failed' | 'dropped'; channel: 'push' | 'email' | 'sms'; error: string | null }

export interface Sender {
  claim(): Promise<ClaimedNotification[]>
  prepare(claim: ClaimedNotification): Promise<PreparedNotification | null>
  recordReminder(claim: ClaimedNotification, copy: Copy): Promise<void>
  push(claim: ClaimedNotification, item: PreparedNotification, copy: Copy): Promise<PushResult[] | null>
  email(item: PreparedNotification, copy: Copy): Promise<MailResult>
  sms?(item: PreparedNotification, content: string): Promise<SmsResult>
  finish(claim: ClaimedNotification, outcome: Outcome): Promise<void>
}

export function validNotifySecret(header: string | null, expected: unknown) {
  const format = /^[A-Za-z0-9_-]{32,128}$/
  if (!header || !format.test(header) || typeof expected !== 'string' || !format.test(expected)) return false
  if (header.length !== expected.length) return false
  const encoder = new TextEncoder()
  return timingSafeEqual(encoder.encode(header), encoder.encode(expected))
}

function mailOutcome(mail: MailResult): Outcome {
  return { channel: 'email', status: mail === 'accepted' ? 'sent' : mail === 'retry' || mail === 'unconfigured' ? 'retry' : 'failed',
    error: mail === 'accepted' ? null : 'smtp_' + mail }
}

async function sendClaim(sender: Sender, claim: ClaimedNotification) {
  let outcome: Outcome = { status: 'retry', channel: 'push', error: 'queue_read_error' }
  let attempted = false
  let channel: Outcome['channel'] = 'push'
  try {
    const item = await sender.prepare(claim)
    if (!item) return
    if (item.channel === 'sms') {
      channel = 'sms'
      attempted = true
      outcome = await deliverSms(sender, item)
    } else if (item.channel === 'email') {
      channel = 'email'
      if (item.role !== 'cleaner' || !item.email) {
        outcome = { status: 'dropped', channel, error: !item.email ? 'no_contact_email' : 'inactive_recipient' }
      } else {
        attempted = true
        outcome = mailOutcome(await sender.email(item, renderCleanerEmail(item.language, item.first_name)))
      }
    } else {
      const pushOutcome = await deliverPush(sender, claim, item, () => { attempted = true })
      if (!pushOutcome) return
      outcome = pushOutcome
    }
  } catch {
    if (attempted) outcome = { status: 'failed', channel, error: 'send_outcome_unknown' }
    console.warn('Notification processing could not be completed.')
  }
  await sender.finish(claim, outcome)
}

function smsContent(item: PreparedNotification) {
  if (!item.phone) return null
  if (item.kind === 'install_link' && item.display_id && item.role === 'cleaner') {
    return renderSms(item.kind, { display_id: item.display_id }, item.language)
  }
  // A missed complaint or shift alert is texted to supervisors and managers only.
  if (item.kind === 'alert_text' && item.role === 'supervisor') return renderAlertText(item.params, item.language)
  return null
}

async function deliverSms(sender: Sender, item: PreparedNotification): Promise<Outcome> {
  const content = smsContent(item)
  if (!content) return { status: 'failed', channel: 'sms', error: 'invalid_sms_recipient' }
  const result = await sender.sms?.(item, content)
  switch (result?.status) {
    case 'accepted': return { status: 'sent', channel: 'sms', error: null }
    case 'refused': return { status: 'failed', channel: 'sms', error: result.code ?? 'sms_refused' }
    case 'unknown': return { status: 'failed', channel: 'sms', error: 'send_outcome_unknown' }
    case 'retry': return { status: 'retry', channel: 'sms', error: 'sms_temporary_error' }
    default: return { status: 'retry', channel: 'sms', error: 'sms_not_configured' }
  }
}

async function deliverPush(sender: Sender, claim: ClaimedNotification, item: PreparedNotification,
  markAttempted: () => void): Promise<Outcome | null> {
  let outcome: Outcome
  if (item.kind === 'install_link' || item.kind === 'alert_text') return { status: 'failed', channel: 'push', error: 'invalid_channel' }
  const message = renderNotification(item.kind, item.params, item.language)
  if (item.kind === 'evening' || item.kind === 'payroll' || isShiftKind(item.kind)) await sender.recordReminder(claim, message)
  markAttempted()
  const push = await sender.push(claim, item, message)
  if (push === null) return null
  if (push.includes('accepted') || push.includes('accepted_unrecorded')) {
    outcome = { status: 'sent', channel: 'push',
      error: push.every((result) => result === 'accepted' || result === 'gone') ? null : 'partial_push_result' }
  } else if (push.includes('unknown')) {
    outcome = { status: 'failed', channel: 'push', error: 'push_outcome_unknown' }
  } else if (push.includes('retry') || push.includes('unconfigured')) {
    outcome = { status: 'retry', channel: 'push', error: push.includes('unconfigured') ? 'push_not_configured' : 'push_temporary_error' }
  } else if (item.kind === 'complaint' && push.every((result) => result === 'gone') && item.email) {
    const current = await sender.prepare(claim)
    if (!current) return null
    if (!current.email) {
      outcome = { status: 'dropped', channel: 'email', error: 'no_contact_email' }
    } else {
      outcome = mailOutcome(await sender.email(current, message))
    }
  } else if (push.includes('refused')) {
    outcome = { status: 'failed', channel: 'push', error: 'push_refused' }
  } else {
    outcome = { status: 'dropped', channel: 'push',
      error: item.kind === 'complaint' ? 'no_contact_email' : 'no_push_subscription' }
  }
  return outcome
}

/** Processes a bounded claim batch and isolates a failed row from its neighbours. */
export async function runNotificationQueue(sender: Sender) {
  const claims = await sender.claim()
  const results = await Promise.allSettled(claims.map((claim) => sendClaim(sender, claim)))
  const unrecorded = results.filter(({ status }) => status === 'rejected').length
  if (unrecorded) console.warn('Notification outcomes could not be recorded.', unrecorded)
  return { claimed: claims.length, unrecorded }
}
