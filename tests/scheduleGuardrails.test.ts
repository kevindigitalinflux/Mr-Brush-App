import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { renderCleanerEmail, renderTestEmail } from '../supabase/functions/send-notifications/copy.ts'

const migration = (name: string) => readFileSync(new URL('../docs/sql/2026-12-16-' + name + '.sql', import.meta.url), 'utf8')

test('rename migration matches the original key on unstarted, unlogged tasks and guards collisions', () => {
  const sql = migration('rename-safe-recurring')
  assert.match(sql, /old\.zone_name is distinct from new\.zone_name/)
  assert.match(sql, /j\.scheduled_date >= \(statement_timestamp\(\) at time zone 'Europe\/London'\)::date/)
  assert.match(sql, /z\.status = 'not_started' and z\.zone_name = old\.zone_name/)
  assert.match(sql, /z\.recurring_assignment_key = z\.job_id::text \|\| '::' \|\| old\.zone_name/)
  assert.match(sql, /not exists \(select 1 from public\.cleaning_logs l where l\.job_zone_id = z\.id\)/)
  assert.match(sql, /not exists \(select 1 from public\.job_zones other where other\.recurring_assignment_key = task\.new_key\)/)
  assert.match(sql, /exception when unique_violation/)
})

test('duplicate count uses assigned sites, the existing due-rule RPC, and live rows only', () => {
  const sql = migration('recurring-duplicate-check')
  assert.match(sql, /p\.id = auth\.uid\(\) and p\.role = 'supervisor' and p\.is_active/)
  assert.match(sql, /join public\.supervisor_facilities sf on sf\.profile_id = c\.id/)
  assert.match(sql, /j\.status <> 'cancelled' and z\.status <> 'deleted'/)
  assert.match(sql, /lateral public\.recurring_zones_due\(c\.today\)/)
  assert.match(sql, /greatest\(coalesce\(l\.total, 0\) - coalesce\(d\.total, 0\), 0\)/)
})

test('reclean and test greetings are localized and use only the first name', () => {
  for (const [locale, greeting] of [['en', 'Hi'], ['es', 'Hola'], ['pt', 'Olá']]) {
    for (const render of [renderCleanerEmail, renderTestEmail]) {
      const email = render(locale, ' Roberto Fixture\nHidden')
      assert.ok(email.body.startsWith(greeting + ' Roberto,\n\n'))
      assert.doesNotMatch(JSON.stringify(email), /Fixture|Hidden/)
      assert.ok(!render(locale).body.startsWith(greeting + ','))
    }
  }
})

test('test-email quota is an atomic, private three-attempt London-day allowance', () => {
  const sql = migration('notification-email-tests')
  assert.match(sql, /attempts between 1 and 3/)
  assert.match(sql, /on conflict \(profile_id\) do update/)
  assert.match(sql, /limits\.attempts < 3/)
  assert.match(sql, /grant execute on function public\.claim_test_email\(uuid\) to service_role/)
  assert.match(sql, /'email', recipient\.contact_email/)
})
