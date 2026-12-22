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
