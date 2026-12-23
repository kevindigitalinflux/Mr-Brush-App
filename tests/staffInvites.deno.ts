import assert from 'node:assert/strict'
import { handleStaffRequest, type StaffAdmin } from '../supabase/functions/staff-signup/handler.ts'

const token = 'abcdefghijklmnopqrstuv'
const password = 'Synthetic-test-pass!'
const body = { action: 'create', token, full_name: 'Test Person', phone: '07700900123', contact_email: 'fixture@example.test', password, language: 'en', area: 'London', english_level: 3, consent: true, privacy_ack: true, privacy_version: '2026-12-22' }
function fake() {
  let sequence = 0, peeks = 0
  const counts = new Map<string, number>()
  const phones = new Set<string>()
  const deleted: string[] = [], released: string[] = [], logs: string[] = []
  const admin: StaffAdmin = {
    salt: 'test', trustedIpHeader: 'cf-connecting-ip', async failedTokenCount(ip) { return counts.get(ip + ':token_failed') ?? 0 }, log: stage => logs.push(stage),
    async rpc(name, args) {
      if (name === 'staff_attempt') {
        const key = args.p_ip_hash + ':' + args.p_action
        const count = (counts.get(key) ?? 0) + 1
        counts.set(key, count)
        return count <= Number(args.p_limit)
      }
      if (name === 'staff_invite_peek') { peeks++; return args.p_token_hash === '58bee62c5730617e6ef0be833bfbf58220bdab3283ff67085380d7249fe83232' ? { ok: false } : { ok: true, kind: 'personal', staff_type: 'permanent', language: 'en' } }
      if (name === 'staff_signup_reserve') { const id = String(++sequence); return { ok: true, signup_id: id, display_id: 'C000' + id } }
      if (name === 'staff_signup_complete') {
        const phone = String(args.p_phone)
        if (phones.has(phone)) throw Object.assign(new Error('staff_signup_duplicate'), { code: 'P0001' })
        phones.add(phone); return { ok: true }
      }
      if (name === 'staff_signup_release') { released.push(String(args.p_signup_id)); return null }
      throw new Error('unexpected RPC')
    },
    async create(email) { return email }, async delete(id) { deleted.push(id) },
    async reset() {}, async verifyChallenge() { return false },
  }
  return { admin, deleted, released, logs, counts, get peeks() { return peeks } }
}
const request = (payload: object) => new Request('https://example.test', { method: 'POST', headers: { 'cf-connecting-ip': '192.0.2.10' }, body: JSON.stringify(payload) })
Deno.test('parallel creates with same phone: one success, one generic failure and compensation', async () => {
  const { admin, deleted, released, logs } = fake()
  const responses = await Promise.all([handleStaffRequest(request(body), admin), handleStaffRequest(request(body), admin)])
  assert.deepEqual(responses.map(r => r.status).sort(), [200, 400])
  const results = await Promise.all(responses.map(r => r.json()))
  const loser = results.find(r => r.ok === false)
  assert.deepEqual(loser, { ok: false, error: 'invalid_request' })
  assert.equal(results.filter(r => r.display_id).length, 1)
  assert.equal(deleted.length, 1); assert.equal(released.length, 1)
  const invalid = await handleStaffRequest(request({ ...body, token: 'bad' }), admin)
  assert.deepEqual(await invalid.json(), loser)
  for (const secret of [token, password, body.phone]) assert.ok(!JSON.stringify({ results, logs }).includes(secret))
})
Deno.test('honeypot and rate limit return generic error', async () => {
  const { admin } = fake()
  const bot = await handleStaffRequest(request({ ...body, website: 'bot' }), admin)
  admin.rpc = async () => false
  const limited = await handleStaffRequest(request(body), admin)
  assert.deepEqual(await bot.json(), await limited.json())
  assert.equal(limited.status, 400)
})

Deno.test('eight valid check and create pairs share one IP without consuming failure budget', async () => {
  const fixture = fake()
  for (let i = 0; i < 8; i++) {
    const check = await handleStaffRequest(request({ action: 'check', token }), fixture.admin)
    assert.equal(check.status, 200)
    const create = await handleStaffRequest(request({ ...body, phone: '0770090012' + i }), fixture.admin)
    assert.equal(create.status, 200)
  }
  assert.equal(fixture.peeks, 16)
  assert.equal([...fixture.counts.keys()].some(key => key.endsWith(':token_failed')), false)
})

Deno.test('six failed lookups: sixth blocked before peek', async () => {
  const fixture = fake()
  for (let i = 0; i < 6; i++) {
    const response = await handleStaffRequest(request({ action: 'check', token: 'zzzzzzzzzzzzzzzzzzzzzz' }), fixture.admin)
    assert.equal(response.status, 400)
    assert.deepEqual(await response.json(), { ok: false, error: 'invalid_request' })
  }
  assert.equal(fixture.peeks, 5)
})

Deno.test('missing or untrusted IP fails closed without an unknown bucket', async () => {
  const fixture = fake()
  for (const action of ['create', 'reset']) {
    const response = await handleStaffRequest(new Request('https://example.test', { method: 'POST',
      headers: { 'x-real-ip': '192.0.2.99' }, body: JSON.stringify({ ...body, action }) }), fixture.admin)
    assert.equal(response.status, 400)
  }
  assert.equal(fixture.counts.size, 0)
  assert.ok(fixture.logs.includes('client_ip_unavailable'))
  fixture.admin.trustedIpHeader = undefined
  await handleStaffRequest(request(body), fixture.admin)
  assert.ok(fixture.logs.includes('ip header present: yes cf-connecting-ip'))
  assert.ok(!fixture.logs.join(' ').includes('192.0.2.'))
})

Deno.test('shared link requires challenge before reservation', async () => {
  const { admin } = fake()
  const rpc = admin.rpc
  let reservations = 0
  admin.rpc = async (name, args) => {
    if (name === 'staff_invite_peek') return { ok: true, kind: 'shared', staff_type: 'permanent', language: 'en' }
    if (name === 'staff_signup_reserve') reservations++
    return rpc(name, args)
  }
  const rejected = await handleStaffRequest(request(body), admin)
  assert.equal(rejected.status, 400)
  assert.equal(reservations, 0)
  admin.verifyChallenge = async challenge => challenge === 'fixture-challenge'
  const accepted = await handleStaffRequest(request({ ...body, turnstile_token: 'fixture-challenge' }), admin)
  assert.equal(accepted.status, 200)
  assert.equal(reservations, 1)
})

Deno.test('reset consumes one use, releases on admin failure, and denies used or expired links', async () => {
  const { admin } = fake()
  const rpc = admin.rpc
  let available = true, fail = true, releases = 0, resets = 0
  admin.rpc = async (name, args) => {
    if (name === 'staff_invite_peek') return available ? { ok: true, kind: 'reset', display_id: 'C0001', language: 'en' } : { ok: false }
    if (name === 'staff_reset_begin') { available = false; return { ok: true, invite_id: 'invite', profile_id: 'profile' } }
    if (name === 'staff_reset_fail') { assert.equal(args.p_invite_id, 'invite'); releases++; available = true; return null }
    return rpc(name, args)
  }
  admin.reset = async (id, value) => {
    assert.equal(id, 'profile')
    assert.equal(value, password)
    resets++
    if (fail) throw new Error('fixture failure')
  }
  const payload = { action: 'reset', token, password }
  const rejected = await handleStaffRequest(request(payload), admin)
  assert.equal(rejected.status, 400)
  assert.equal(releases, 1)
  fail = false
  assert.equal((await handleStaffRequest(request(payload), admin)).status, 200)
  const reused = await handleStaffRequest(request(payload), admin)
  assert.deepEqual(await reused.json(), await rejected.json())
  assert.equal(resets, 2)
})

Deno.test('forgot is uniform and cooldown suppresses repeat requests', async () => {
  const { admin } = fake()
  const rpc = admin.rpc
  const subjects = new Set<unknown>()
  const requests: unknown[] = []
  admin.rpc = async (name, args) => {
    if (name === 'staff_attempt' && args.p_action === 'forgot') {
      if (subjects.has(args.p_subject_hash)) return false
      subjects.add(args.p_subject_hash)
    }
    if (name === 'staff_forgot_password') { requests.push(args.p_display_id); return null }
    return rpc(name, args)
  }
  const results = []
  for (const display_id of ['C0001', 'C0001', 'C9999']) {
    const start = Date.now()
    const result = await handleStaffRequest(request({ action: 'forgot', display_id }), admin)
    assert.ok(Date.now() - start >= 790)
    assert.equal(result.status, 200)
    results.push(await result.json())
  }
  assert.deepEqual(results, [{ ok: true }, { ok: true }, { ok: true }])
  assert.deepEqual(requests, ['C0001', 'C9999'])
})


Deno.test('supervisor signup requires email and returns pending without area or English level', async () => {
  const { admin } = fake()
  const rpc = admin.rpc
  let completions = 0
  admin.rpc = async (name, args) => {
    if (name === 'staff_invite_peek') return { ok: true, kind: 'personal', staff_type: 'supervisor', language: 'en' }
    if (name === 'staff_signup_reserve') return { ok: true, signup_id: 'sup', display_id: 'S0004' }
    if (name === 'staff_signup_complete') {
      completions++
      assert.equal(args.p_english_level, null)
      assert.equal(args.p_station_id, null)
      assert.equal(args.p_privacy_ack, true)
      assert.equal(args.p_privacy_version, '2026-12-22')
      assert.equal(args.p_contact_email, 'test@example.test')
      return { ok: true, pending: true }
    }
    return rpc(name, args)
  }
  const supervisor = { ...body, contact_email: undefined, area: undefined, english_level: undefined }
  assert.equal((await handleStaffRequest(request(supervisor), admin)).status, 400)
  const result = await handleStaffRequest(request({ ...supervisor, contact_email: 'test@example.test' }), admin)
  assert.deepEqual(await result.json(), { display_id: 'S0004', pending: true })
  assert.equal(completions, 1)
})

Deno.test('both signup consents and the privacy version are mandatory before reservation', async () => {
  const { admin } = fake()
  const rpc = admin.rpc
  let reservations = 0
  admin.rpc = async (name, args) => {
    if (name === 'staff_signup_reserve') reservations++
    return rpc(name, args)
  }
  for (const invalid of [{ consent: false }, { privacy_ack: false }, { privacy_version: 'obsolete' }]) {
    const result = await handleStaffRequest(request({ ...body, ...invalid }), admin)
    assert.equal(result.status, 400)
    assert.deepEqual(await result.json(), { ok: false, error: 'invalid_request' })
  }
  assert.equal(reservations, 0)
})


Deno.test('all staff types reject blank or malformed email before reservation', async () => {
  for (const staffType of ['permanent', 'replacement', 'supervisor']) {
    const { admin } = fake()
    const rpc = admin.rpc
    let reservations = 0
    admin.rpc = async (name, args) => {
      if (name === 'staff_invite_peek') return { ok: true, kind: 'personal', staff_type: staffType, language: 'en' }
      if (name === 'staff_signup_reserve') reservations++
      return rpc(name, args)
    }
    for (const contact_email of [undefined, '', 'invalid', 'fixture@example']) {
      const result = await handleStaffRequest(request({ ...body, contact_email }), admin)
      assert.equal(result.status, 400)
      assert.deepEqual(await result.json(), { ok: false, error: 'invalid_request' })
    }
    assert.equal(reservations, 0)
  }
})
