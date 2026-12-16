import assert from 'node:assert/strict'
import test from 'node:test'
import { sendSmsWorks } from '../supabase/functions/send-notifications/smsworks.ts'
import { runNotificationQueue, type Sender } from '../supabase/functions/send-notifications/sender.ts'
import { smsReportToken } from '../supabase/functions/_shared/smsReportToken.ts'
import { handleSmsDeliveryReport } from '../supabase/functions/sms-delivery-report/handler.ts'

const queueId = '11111111-2222-4333-8444-555555555555'
const config = { token: 'fixture', notificationSecret: 'fixture-only', projectUrl: 'https://project.example.invalid',
  phone: '+447700900123', queueId, content: 'Fixture' }

test('provider tag is a 32-character alphanumeric hex string and ttl is omitted', async () => {
  const transport: typeof fetch = async (_url, init) => {
    assert.equal(_url, 'https://api.thesmsworks.co.uk/v1/message/send')
    assert.equal(init?.method, 'POST')
    assert.equal(new Headers(init?.headers).get('authorization'), 'JWT fixture')
    const body = JSON.parse(String(init?.body))
    assert.match(body.tag, /^[A-Za-z0-9]{32}$/)
    assert.equal(body.tag, queueId.replaceAll('-', ''))
    assert.deepEqual(Object.keys(body).sort(), ['content', 'deliveryreporturl', 'destination', 'sender', 'tag'])
    assert.equal(body.destination, '447700900123')
    assert.equal(body.sender, 'MrBrush')
    assert.equal(body.deliveryreporturl, config.projectUrl + '/functions/v1/sms-delivery-report?k=' + smsReportToken(config.notificationSecret))
    return Response.json({ messageid: 'provider-only-id' }, { status: 201 })
  }
  const result = await sendSmsWorks(config, transport)
  assert.deepEqual(result, { status: 'accepted', messageId: 'provider-only-id', segments: 1 })
  assert.equal(config.queueId, queueId)
  assert.equal((await sendSmsWorks({ ...config, token: 'JWT fixture' }, transport)).status, 'accepted')
})

test('SMS distinguishes preflight failures, HTTP refusals, retryable errors, and uncertain outcomes', async () => {
  const never: typeof fetch = () => { assert.fail('must not attempt transport') }
  assert.equal((await sendSmsWorks({ ...config, token: undefined }, never)).status, 'unconfigured')
  for (const [content, code] of [['á', 'sms_not_gsm7'], ['x'.repeat(161), 'sms_too_long']]) {
    assert.deepEqual(await sendSmsWorks({ ...config, content }, never), { status: 'refused', code })
  }
  assert.equal((await sendSmsWorks(config, async () => new Response(null, { status: 503 }))).status, 'retry')
  assert.deepEqual(await sendSmsWorks(config, async () => new Response(null, { status: 400 })),
    { status: 'refused', code: 'sms_refused_http400' })
  assert.deepEqual(await sendSmsWorks(config, async () => new Response(
    JSON.stringify({ status: 'error', errorCode: 4004, message: 'secret detail' }), { status: 400 })),
  { status: 'refused', code: 'sms_refused_http400_e4004' })
  assert.equal((await sendSmsWorks(config, async () => new Response('broken', { status: 201 }))).status, 'unknown')
  assert.equal((await sendSmsWorks(config, async () => { throw new TypeError('fetch failed', { cause: { code: 'ENOTFOUND' } }) })).status, 'retry')
  assert.equal((await sendSmsWorks(config, async () => { throw new DOMException('deadline', 'TimeoutError') })).status, 'unknown')
  assert.equal((await sendSmsWorks(config, async () => { throw new TypeError('connection reset') })).status, 'unknown')
})

test('the queue sends SMS independently and never retries an uncertain SMS', async () => {
  const outcomes: unknown[] = []
  let status: 'accepted' | 'unknown' | 'unconfigured' = 'accepted'
  const sender: Sender = {
    async claim() { return [{ id: queueId, claim_token: 'fixture' }] },
    async prepare() { return { id: queueId, kind: 'install_link', channel: 'sms', role: 'cleaner',
      recipient_id: 'fixture', phone: config.phone, display_id: 'C0004', email: null,
      language: 'es', params: {}, url: '/install' } },
    async push() { assert.fail() }, async email() { assert.fail() }, async recordReminder() { assert.fail() },
    async sms(_item, content) {
      assert.match(content, /Tu ID de acceso es C0004/)
      return status === 'accepted' ? { status, messageId: 'provider-id', segments: 1 } : { status }
    },
    async finish(_claim, outcome) { outcomes.push(outcome) },
  }
  await runNotificationQueue(sender)
  status = 'unknown'
  await runNotificationQueue(sender)
  status = 'unconfigured'
  await runNotificationQueue(sender)
  assert.deepEqual(outcomes, [
    { status: 'sent', channel: 'sms', error: null },
    { status: 'failed', channel: 'sms', error: 'send_outcome_unknown' },
    { status: 'retry', channel: 'sms', error: 'sms_not_configured' },
  ])
})

test('delivery report authenticates before parsing and forwards only safe provider fields', async () => {
  const accepted: unknown[] = []
  let secretReads = 0
  const store = { async secret() { secretReads++; return config.notificationSecret },
    async record(report: unknown) { accepted.push(report) } }
  const url = config.projectUrl + '/functions/v1/sms-delivery-report'
  const call = (token: string | null, body: string) => handleSmsDeliveryReport(
    new Request(url + (token ? '?k=' + token : ''), { method: 'POST', body }), store)
  assert.equal((await handleSmsDeliveryReport(new Request(url), store)).status, 405)
  assert.equal((await call(null, 'broken')).status, 401)
  assert.equal(secretReads, 0)
  assert.equal((await call('0'.repeat(64), 'broken')).status, 401)
  const token = smsReportToken(config.notificationSecret)
  assert.equal((await call(token, 'broken')).status, 400)
  for (const [status, mapped] of [['SENT', 'submitted'], ['DELIVERED', 'delivered'], ['UNDELIVERABLE', 'failed'], ['REJECTED', 'rejected'], ['mystery', 'unknown_status']]) {
    assert.equal((await call(token, JSON.stringify({ messageid: 'provider-id', status, tag: queueId,
      content: 'never retain this fixture', destination: config.phone, failurereason: { code: 5001, details: 'private' } }))).status, 200)
    assert.deepEqual(accepted.at(-1), { p_message_id: 'provider-id', p_status: mapped, p_failure_code: 5001 })
  }
  const warnings: unknown[][] = []
  const warn = console.warn
  console.warn = (...args: unknown[]) => { warnings.push(args) }
  try {
    const request = new Request(url + '?k=' + token, { method: 'POST', body: JSON.stringify({
      messageid: 'provider-id', status: 'DELIVERED', content: 'private message', destination: config.phone,
    }) })
    const response = await handleSmsDeliveryReport(request, { ...store,
      async record() { throw new Error('private message and ' + config.phone) } })
    assert.equal(response.status, 200)
  } finally { console.warn = warn }
  assert.deepEqual(warnings, [['Could not record an SMS delivery status.']])
})
