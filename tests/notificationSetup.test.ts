import assert from 'node:assert/strict'
import { test } from 'node:test'
import { normalizeContactPhone, normalizeContactEmail, setupPolicy, classifyDevicePush } from '../src/lib/notificationSetup.ts'
import { safePushEndpoint, testPushCopy } from '../supabase/functions/send-test-notification/policy.ts'

test('normalizes UK mobiles, landlines and international prefixes', () => {
  for (const input of ['07700 900111', ' 0044 7700 900111 ', '+44 7700\u00a0900111']) {
    assert.equal(normalizeContactPhone(input), '+447700900111')
  }
  assert.equal(normalizeContactPhone('(020) 7946-0000'), '+442079460000')
  for (const input of ['', '007700900111', '+4407700900111', '+4477x900111', '07700']) {
    assert.equal(normalizeContactPhone(input), null)
  }
})

test('accepts a normal email and refuses invalid, overlong and repeated-dot forms', () => {
  assert.equal(normalizeContactEmail('  Fixture+Work@Example.test '), 'fixture+work@example.test')
  for (const email of ['', 'fixture@localhost', 'fixture..work@example.test', 'fixture@-example.test', 'x'.repeat(65) + '@example.test']) {
    assert.equal(normalizeContactEmail(email), null)
  }
})

test('only online staff with a successful incomplete check see setup on Home', () => {
  const home = { role: 'cleaner', home: true, online: true, checked: true, complete: false, deferred: false, task: false, shiftToday: false }
  assert.equal(setupPolicy(home), 'show')
  assert.equal(setupPolicy({ ...home, shiftToday: true }), 'deferrable')
  assert.equal(setupPolicy({ ...home, role: 'supervisor', shiftToday: true }), 'show')
  for (const blocked of [{ role: 'client' }, { online: false }, { checked: false }, { home: false }, { task: true }, { complete: true }, { deferred: true }]) {
    assert.equal(setupPolicy({ ...home, ...blocked }), 'hidden')
  }
})

test('a reassigned endpoint starts unverified and cannot reuse another user’s receipt', () => {
  assert.equal(classifyDevicePush(true, 'previous', 'current', true), 'off')
  assert.equal(classifyDevicePush(false, 'current', 'current', true), 'off')
  assert.equal(classifyDevicePush(true, 'current', 'current', false), 'unverified')
  assert.equal(classifyDevicePush(true, 'current', 'current', true), 'received')
})

test('the test sender accepts only known push services and selects a localized profile destination', () => {
  for (const url of ['https://fcm.googleapis.com/fcm/send/example', 'https://web.push.apple.com/QExample',
    'https://updates.push.services.mozilla.com/wpush/v2/example', 'https://wns-1.notify.windows.com/w/example']) {
    assert.equal(safePushEndpoint(url), url)
  }
  for (const url of ['http://fcm.googleapis.com/path', 'https://fcm.googleapis.com.evil.test/path',
    'https://fcm.googleapis.com@localhost/path', 'https://127.0.0.1/path',
    'https://fcm.googleapis.com:444/path', 'https://fcm.googleapis.com/path#fragment']) {
    assert.equal(safePushEndpoint(url), null)
  }
  assert.equal(testPushCopy('pt', 'supervisor', 'owner').title, 'Notificação de teste')
  assert.equal(testPushCopy('es', 'cleaner', 'owner').path, '/cleaner/profile')
})
