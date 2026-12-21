import assert from 'node:assert/strict'
import test from 'node:test'
import { renderAlertText, smsText } from '../supabase/functions/_shared/smsCopy.ts'
import { runNotificationQueue, type Sender, type PreparedNotification } from '../supabase/functions/send-notifications/sender.ts'

const queueId = '11111111-2222-4333-8444-555555555555'
const shift = (source: string, alert: Record<string, unknown>) => ({ source_id: 'x', source_kind: source, alert })
const alert = { cleaner: 'Cristina Arichavala', facility: 'Journey London Office', start: '06:30' }

test('every wording is exactly as approved, in three languages, within one GSM segment', () => {
  const expected: Record<string, [string, string, string]> = {
    shift_not_started: [
      'Mr Brush: Cristina has not started the 06:30 shift at Journey London Office. Open the app.',
      'Mr Brush: Cristina no ha empezado el turno de las 06:30 en Journey London Office. Abre la app.',
      'Mr Brush: Cristina ainda nao iniciou o turno das 06:30 em Journey London Office. Abra a app.'],
    shift_finished: [
      'Mr Brush: Cristina finished all zones at Journey London Office. Open the app to review.',
      'Mr Brush: Cristina termino todas las zonas en Journey London Office. Abre la app para revisar.',
      'Mr Brush: Cristina terminou todas as zonas em Journey London Office. Abra a app para rever.'],
    shift_unfinished: [
      'Mr Brush: Cristina still has zones open at Journey London Office. Open the app.',
      'Mr Brush: Cristina aun tiene zonas pendientes en Journey London Office. Abre la app.',
      'Mr Brush: Cristina ainda tem zonas por concluir em Journey London Office. Abra a app.'],
    complaint: [
      'Mr Brush: new client complaint at Journey London Office. Open the app.',
      'Mr Brush: nueva queja de un cliente en Journey London Office. Abre la app.',
      'Mr Brush: nova reclamacao de um cliente em Journey London Office. Abra a app.'],
  }
  for (const [source, texts] of Object.entries(expected)) {
    ;['en', 'es', 'pt'].forEach((language, index) => {
      const text = renderAlertText(shift(source, alert), language)
      assert.equal(text, texts[index])
      assert.equal(smsText(text ?? ''), null, source + ' ' + language)
    })
  }
  assert.equal(renderAlertText(shift('complaint', alert), 'fr'), expected.complaint[0])
})

test('accents are repaired, unsupported characters dropped, and unusable data falls back to a generic text', () => {
  const accented = renderAlertText(shift('shift_finished', { cleaner: 'José Núñez', facility: 'Café Ação 🙂 Hub' }), 'en')
  assert.equal(accented, 'Mr Brush: José finished all zones at Café Acao Hub. Open the app to review.')
  assert.equal(smsText(accented ?? ''), null)
  assert.equal(renderAlertText(shift('shift_finished', { cleaner: '🙂', facility: 'Hub' }), 'en'),
    'Mr Brush: a cleaner finished all zones. Open the app to review.')
  assert.equal(renderAlertText(shift('shift_not_started', { cleaner: 'Ana', facility: 'Hub' }), 'es'),
    'Mr Brush: una persona no ha empezado su turno. Abre la app.')
  assert.equal(renderAlertText({ source_kind: 'complaint', alert: { facility: '' } }, 'pt'),
    'Mr Brush: nova reclamacao de um cliente. Abra a app.')
  assert.equal(renderAlertText({ source_kind: 'evening' }, 'en'), null)
  const long = renderAlertText(shift('shift_not_started', { cleaner: 'N'.repeat(90), facility: 'F'.repeat(300), start: '06:30' }), 'es')
  assert.ok(long && long.length <= 160 && smsText(long) === null)
})

function senderFor(prepared: Partial<PreparedNotification>, sms: (content: string) => 'accepted' | 'refused', seen: unknown[]): Sender {
  return {
    async claim() { return [{ id: queueId, claim_token: 'fixture' }] },
    async prepare() { return { id: queueId, kind: 'alert_text', channel: 'sms', role: 'supervisor', recipient_id: 'fixture',
      phone: '+447700900123', display_id: 'S0003', email: null, language: 'en', url: '/supervisor/issues',
      params: shift('complaint', alert), ...prepared } },
    async push() { assert.fail() }, async email() { assert.fail() }, async recordReminder() { assert.fail() },
    async sms(_item, content) {
      seen.push(content)
      return sms(content) === 'accepted' ? { status: 'accepted', messageId: 'provider-id', segments: 1 } : { status: 'refused', code: 'sms_refused_http403' }
    },
    async finish(_claim, outcome) { seen.push(outcome) },
  }
}

test('the queue sends the fallback text to a supervisor and records the provider result', async () => {
  const seen: unknown[] = []
  await runNotificationQueue(senderFor({}, () => 'accepted', seen))
  assert.deepEqual(seen, ['Mr Brush: new client complaint at Journey London Office. Open the app.',
    { status: 'sent', channel: 'sms', error: null }])
  const refused: unknown[] = []
  await runNotificationQueue(senderFor({}, () => 'refused', refused))
  assert.deepEqual(refused[1], { status: 'failed', channel: 'sms', error: 'sms_refused_http403' })
})

test('a fallback text is never sent to a cleaner, without a phone, or with unusable data', async () => {
  for (const change of [{ role: 'cleaner' as const }, { phone: undefined }, { params: { source_kind: 'evening' } }]) {
    const seen: unknown[] = []
    await runNotificationQueue(senderFor(change, () => assert.fail('must not send'), seen))
    assert.deepEqual(seen, [{ status: 'failed', channel: 'sms', error: 'invalid_sms_recipient' }])
  }
})
