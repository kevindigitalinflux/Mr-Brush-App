import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { inviteStations } from '../src/lib/inviteStations.ts'
import { notificationLink } from '../src/lib/notificationLinks.ts'

test('anonymous station picker matches every seeded station ID and name', () => {
  const sql = readFileSync(new URL('../docs/sql/2026-12-22-london-stations-seed.sql', import.meta.url), 'utf8')
  const rows = [...sql.matchAll(/\('([A-Z0-9]+)', '((?:[^']|'')+)', ([\d.-]+), ([\d.-]+), '((?:[^']|'')+)'\)/g)]
  assert.equal(rows.length, inviteStations.length)
  assert.equal(new Set(rows.map(row => row[1])).size, rows.length)
  assert.ok(rows.length > 600)
  assert.deepEqual(rows.map(row => ({ id: row[1], name: row[2].replaceAll("''", "'") })), inviteStations)
  for (const mode of ['Underground', 'Overground', 'Elizabeth line', 'DLR', 'Tram', 'National Rail']) {
    assert.ok(rows.some(row => row[5].includes(mode)), mode)
  }
  assert.match(sql, /on conflict \(id\) do update/)
})

test('supervisor signup bell links only supervisors to Workers', () => {
  assert.equal(notificationLink({ type: 'supervisor_signup' }, 'supervisor'), '/supervisor/workers')
  assert.equal(notificationLink({ type: 'supervisor_signup' }, 'cleaner'), null)
})

import { signupFields } from '../supabase/functions/staff-signup/validation.ts'
import { privacyText } from '../src/pages/invites/privacyText.ts'

test('signup email is required and format checked for every staff type', () => {
  const base = { full_name: 'Fixture Person', phone: '07700900123', password: 'Synthetic-test-pass!', language: 'en',
    area: 'London', english_level: 3, consent: true, privacy_ack: true, privacy_version: '2026-12-22' }
  for (const type of ['permanent', 'replacement', 'supervisor']) {
    for (const contact_email of [undefined, '', 'bad-address', 'fixture@example']) {
      assert.equal(signupFields({ ...base, contact_email }, type), null)
    }
    const valid = signupFields({ ...base, contact_email: 'fixture@example.test' }, type)
    assert.equal(valid?.p_contact_email, 'fixture@example.test')
  }
  assert.match(privacyText, /a contact email\./)
  assert.doesNotMatch(privacyText, /optional for cleaners/)
})

test('new cleaner signup bell opens their worker profile for work setup', () => {
  const profile_id = '00000000-0000-4000-8000-000000000001'
  assert.equal(notificationLink({ type: 'staff_signup', profile_id }, 'supervisor'), '/supervisor/workers/' + profile_id)
  assert.equal(notificationLink({ type: 'staff_signup', profile_id }, 'cleaner'), null)
})
