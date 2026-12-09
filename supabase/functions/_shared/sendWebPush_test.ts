import { deepStrictEqual, strictEqual } from 'node:assert'
import type { SupabaseClient } from 'npm:@supabase/supabase-js@2.105.4'
import { sendWebPush, type PushDevice } from './sendWebPush.ts'

const device: PushDevice = {
  id: 'fixture-device', profile_id: 'fixture-owner', endpoint: 'https://fcm.googleapis.com/fixture',
  p256dh: 'fixture-public', auth_key: 'fixture-auth',
}
const keys = { publicKey: 'fixture', privateKey: 'fixture' }

function mockDeviceDb(currentOwner = device.profile_id) {
  const writes: string[] = []
  let action = 'read'
  const query = {
    from(table: string) { strictEqual(table, 'push_subscriptions'); return this },
    select() { return this },
    is(column: string, value: null) { strictEqual(column, 'disabled_at'); strictEqual(value, null); return this },
    match(values: Record<string, unknown>) {
      strictEqual(values.profile_id, device.profile_id)
      strictEqual(values.auth_key, device.auth_key)
      if (action !== 'read') writes.push(action)
      return this
    },
    maybeSingle() { return { data: currentOwner === device.profile_id ? { id: device.id } : null, error: null } },
    delete() { action = 'delete'; return this },
    update(values: Record<string, unknown>) { action = Object.keys(values)[0]; return this },
  }
  return { db: query as unknown as SupabaseClient, writes }
}

Deno.test('a 410 provider response removes only the matched device binding', async () => {
  const { db, writes } = mockDeviceDb()
  const result = await sendWebPush(db, device, {}, 60, keys, async () => { throw { statusCode: 410 } })
  strictEqual(result, 'gone')
  deepStrictEqual(writes, ['delete'])
})

Deno.test('a transient refusal records error and an accepted send records success', async () => {
  const refused = mockDeviceDb()
  const accepted = mockDeviceDb()
  strictEqual(await sendWebPush(refused.db, device, {}, 60, keys, async () => { throw { statusCode: 503 } }), 'retry')
  deepStrictEqual(refused.writes, ['last_error_at'])
  strictEqual(await sendWebPush(accepted.db, device, {}, 60, keys,
    async () => ({ statusCode: 201, headers: {}, body: '' })), 'accepted')
  deepStrictEqual(accepted.writes, ['last_success_at'])
})

Deno.test('an endpoint reassigned to another owner never reaches the provider', async () => {
  const { db, writes } = mockDeviceDb('different-owner')
  let called = false
  const result = await sendWebPush(db, device, {}, 60, keys, async () => {
    called = true
    return { statusCode: 201, headers: {}, body: '' }
  })
  strictEqual(called, false)
  strictEqual(result, 'gone')
  deepStrictEqual(writes, [])
})
