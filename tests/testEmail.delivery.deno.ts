import assert from 'node:assert/strict'
import test from 'node:test'
import { deliverTestEmail } from '../supabase/functions/send-test-notification/testEmail.ts'

test('staff self-test uses only the saved recipient, translates, and handles limits and failed sends', async () => {
  let next: object = { code: 'claimed', email: 'fixture@example.invalid', language: 'es', first_name: 'Roberto' }
  let calls = 0
  let mails = 0
  const db = { async rpc(name: string, args: object) {
    calls++
    assert.equal(name, 'claim_test_email')
    assert.deepEqual(args, { p_profile_id: 'signed-in-fixture' })
    return { data: next, error: null }
  } } as unknown as Parameters<typeof deliverTestEmail>[0]
  const send: NonNullable<Parameters<typeof deliverTestEmail>[3]> = async (_password, address, _title, body, _id, rootLink) => {
    mails++
    assert.equal(address, 'fixture@example.invalid')
    assert.ok(body.startsWith('Hola Roberto,\n\n'))
    assert.equal(rootLink, true)
    return mails === 1 ? 'accepted' : 'unknown'
  }
  const deliver = (password?: string) => deliverTestEmail(db, 'signed-in-fixture', password, send)
  assert.equal((await deliver()).status, 503)
  assert.equal(calls, 0)
  assert.equal((await deliver('fixture')).code, 'accepted')
  assert.equal((await deliver('fixture')).code, 'test_failed')
  for (const [code, status] of [['please_wait', 429], ['no_contact_email', 400], ['staff_only', 403]]) {
    next = { code }
    assert.equal((await deliver('fixture')).status, status)
  }
  assert.equal(mails, 2)
})
