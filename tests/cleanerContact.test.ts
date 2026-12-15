import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { strings } from '../src/lib/i18n/index.ts'
import { setupPolicy } from '../src/lib/notificationSetup.ts'
import { renderCleanerEmail } from '../supabase/functions/send-notifications/copy.ts'
import { runNotificationQueue, type ClaimedNotification, type MailResult, type PreparedNotification, type Sender } from '../supabase/functions/send-notifications/sender.ts'

const sql = readFileSync(new URL('../docs/sql/2026-12-15-cleaner-optional-email.sql', import.meta.url), 'utf8').replaceAll('\r\n', '\n')

test('phone-only setup policy and optional email labels are available in every locale', () => {
  assert.match(sql, /p.role = 'cleaner' or p.contact_email is not null/)
  assert.match(sql, /v_email is null and v_role = 'supervisor'/)
  const home = { role: 'cleaner', home: true, online: true, checked: true, deferred: false, task: false, shiftToday: false }
  assert.equal(setupPolicy({ ...home, complete: true }), 'hidden')
  assert.equal(setupPolicy({ ...home, complete: false }), 'show')
  for (const locale of ['en', 'es', 'pt'] as const) assert.ok(strings[locale].setup_cleaner_email_optional)
})

test('the SQL allow-list enables reclean only and protects the existing queue paths', () => {
  const kinds = sql.match(/select coalesce\(p_kind in \(([^)]+)\), false\)/)?.[1].match(/\w+/g)
  assert.deepEqual(kinds, ['reclean'])
  for (const kind of ['evening', 'complaint', 'payroll', 'cover_offer', 'cover_confirmed']) assert.ok(!kinds?.includes(kind))
  assert.match(sql, /new\.channel = 'push' and new\.status = 'pending'/)
  assert.match(sql, /new\.dedupe_key \|\| ':email'/)
  assert.match(sql, /on conflict \(dedupe_key\) do nothing/)
  assert.match(sql, /not s\.test_mode or coalesce\(new\.recipient_id = any\(s\.test_allow_list\)/)
  assert.match(sql, /s\.cleaner_email_mode <> 'off' and nullif\(btrim\(p\.contact_email\)/)
  assert.match(sql, /settings\.cleaner_email_mode = 'fallback'[\s\S]*push_status = 'sent'[\s\S]*ps\.disabled_at is null/)
  assert.match(sql, /reclean_no_longer_requested[\s\S]*notification_send_after\(run_at/)
  assert.match(sql, /when item\.kind = 'complaint' then 'push' else item\.channel/)
})

const push: PreparedNotification = { id: 'push', kind: 'reclean', recipient_id: 'fixture', role: 'cleaner',
  channel: 'push', language: 'es', email: null, url: '/cleaner/notifications', params: { note: 'PRIVATE', zone: 'PRIVATE' } }
const email: PreparedNotification = { ...push, id: 'email', channel: 'email', email: 'fixture@example.invalid' }

function fixture(result: MailResult, prepared: PreparedNotification | null = email) {
  const sends: string[] = []
  const outcomes: Array<Parameters<Sender['finish']>[1] & { id: string }> = []
  let claims: ClaimedNotification[] = [{ id: 'push', claim_token: 'p' }, { id: 'email', claim_token: 'e' }]
  const sender: Sender = {
    async claim() { const batch = claims; claims = []; return batch },
    async prepare(claim) { return claim.id === 'email' ? prepared : push },
    async recordReminder() { assert.fail('Reclean must leave its bell to WF-11') },
    async push(_claim, item) { sends.push(item.id); return ['accepted'] },
    async email(item, copy) {
      sends.push(item.id)
      assert.deepEqual(copy, renderCleanerEmail('es'))
      assert.doesNotMatch(JSON.stringify(copy), /PRIVATE/)
      return result
    },
    async finish(claim, outcome) { outcomes.push({ id: claim.id, ...outcome }) },
  }
  return { sender, sends, outcomes }
}

test('reclean copy is private and localized in all three languages', () => {
  const copies = ['en', 'es', 'pt'].map((locale) => renderCleanerEmail(locale))
  assert.equal(new Set(copies.map((copy) => copy.title)).size, 3)
  assert.equal(new Set(copies.map((copy) => copy.body)).size, 3)
})

test('independent email claims record accepted, retryable, refused or uncertain outcomes', async () => {
  for (const [result, status, error] of [
    ['accepted', 'sent', null], ['retry', 'retry', 'smtp_retry'], ['unconfigured', 'retry', 'smtp_unconfigured'],
    ['refused', 'failed', 'smtp_refused'], ['unknown', 'failed', 'smtp_unknown'],
  ] as const) {
    const f = fixture(result)
    await Promise.all([runNotificationQueue(f.sender), runNotificationQueue(f.sender)])
    assert.deepEqual(f.sends.sort(), ['email', 'push'])
    assert.deepEqual(f.outcomes.find((outcome) => outcome.id === 'email'), { id: 'email', channel: 'email', status, error })
    assert.equal(f.outcomes.find((outcome) => outcome.id === 'push')?.status, 'sent')
  }
})

test('no mail provider call after a prepare-time guard or missing email', async () => {
  for (const item of [null, { ...email, email: null }, { ...email, role: 'supervisor' as const }]) {
    const f = fixture('accepted', item)
    await runNotificationQueue(f.sender)
    assert.deepEqual(f.sends, ['push'])
    assert.equal(f.outcomes.find((outcome) => outcome.id === 'email')?.status, item ? 'dropped' : undefined)
  }
})

test('evening reminders default to off and leave the original payroll SQL intact', () => {
  const baseline = readFileSync(new URL('../docs/sql/2026-12-09-notifications-stage2.sql', import.meta.url), 'utf8').replaceAll('\r\n', '\n')
  const original = baseline.match(/create function public\.enqueue_timed_notifications\([\s\S]*?\$\$;/)?.[0]
  assert.ok(original)
  const restored = original.replace('create function', 'create or replace function')
  const timed = sql.match(/^create or replace function public\.enqueue_timed_notifications\([\s\S]*?\$\$;/m)?.[0]
  assert.match(sql, /add column evening_reminders_enabled boolean not null default false;/)
  assert.ok(timed)
  assert.match(timed, /select \* into strict settings from public\.notification_settings;/)
  assert.match(timed, /if settings\.evening_reminders_enabled and london_now::time >= time '18:00' and london_now::time < time '19:00' then\n {4}perform public\.enqueue_notification\('evening'/)
  assert.equal(timed.slice(timed.indexOf('  if london_now::date = payroll_monday')),
    original.slice(original.indexOf('  if london_now::date = payroll_monday')))
  const rollback = sql.split('-- Rollback.')[1].replace(/^-- ?/gm, '')
  assert.ok(rollback.includes(restored))
  assert.match(rollback, /drop column evening_reminders_enabled;/)
})
