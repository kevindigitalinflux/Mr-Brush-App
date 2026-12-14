import assert from 'node:assert/strict'
import test from 'node:test'
import { sendNotificationEmail } from '../supabase/functions/send-notifications/smtp.ts'

test('missing Gmail secret returns unconfigured without reaching SMTP', async () => {
  const result = await sendNotificationEmail(undefined, 'fixture@example.invalid', 'Fixture subject', 'Fixture body', 'id', true)
  assert.equal(result, 'unconfigured')
})
