import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { strings } from '../src/lib/i18n/index.ts'
import { smsInstallResultKey, smsInstallResultKeys } from '../src/lib/smsInstall.ts'
import { renderSms, smsText } from '../supabase/functions/_shared/smsCopy.ts'

const read = (file: string) => readFileSync(new URL('../docs/sql/' + file, import.meta.url), 'utf8').replaceAll('\r\n', '\n')
const migration = read('2026-12-16-sms-install-link.sql')

test('every install SMS outcome has a translation in every app language', () => {
  const codes = ['queued', 'sms_disabled', 'test_mode', 'no_phone', 'already_sent_today', 'daily_cap', 'not_allowed']
  assert.deepEqual(Object.keys(smsInstallResultKeys).sort(), codes.sort())
  for (const locale of ['en', 'es', 'pt'] as const) {
    for (const code of [...codes, 'unrecognized']) assert.ok(strings[locale][smsInstallResultKey(code)])
  }
})

test('the install text fits a single basic GSM segment in each recipient language', () => {
  const ID = { display_id: 'C0004' }
  for (const [locale, copy] of [['en', 'Your sign-in ID'], ['es', 'Tu ID de acceso'], ['pt', 'O seu ID de acesso']]) {
    const rendered = renderSms('install_link', ID, locale)
    assert.ok(rendered.includes('https://app.mrbrushandco.co.uk/install'))
    assert.ok(rendered.includes(copy))
    assert.ok(rendered.endsWith('C0004.'))
    assert.equal(smsText(rendered), null)
  }
  assert.equal(renderSms('install_link', ID, 'xx'), renderSms('install_link', ID, 'en'))
  for (const content of ['á', '🙂', '‘quote’', '{extension}']) assert.equal(smsText(content), 'sms_not_gsm7')
  assert.equal(smsText('é'.repeat(160)), null)
  assert.equal(smsText('X'.repeat(161)), 'sms_too_long')
})

test('SMS migration retains every line of the latest preparation logic for existing channels', () => {
  const original = read('2026-12-16-notification-email-tests.sql')
    .match(/create or replace function public\.prepare_notification[\s\S]*?\$\$;/)?.[0]
  assert.ok(original)
  const upgraded = migration.match(/create or replace function public\.prepare_notification[\s\S]*?\$\$;/)?.[0]
  assert.ok(upgraded)
  let position = 0
  for (const line of original.split('\n').filter(Boolean)) {
    const found = upgraded.indexOf('\n' + line + '\n', position)
    if (line === original.split('\n')[0]) continue
    if (line === '$$;') { assert.ok(upgraded.endsWith(line)); break }
    assert.ok(found >= 0, line)
    position = found + line.length + 1
  }
  for (const word of ['sms_disabled', 'no_phone', 'sms_daily_cap', 'sms_reserved_day', "'phone', recipient.phone"]) {
    assert.ok(upgraded.includes(word), word)
  }
  assert.match(migration, /sms_enabled boolean not null default false/)
  assert.match(migration, /sms_daily_cap integer not null default 20/)
  assert.match(migration, /supervisor_team_setup\(\) staff where staff.id = p_cleaner/)
})

test('the send-time cap excludes the current SMS and counts other reservations and unknown outcomes', () => {
  const prepare = migration.match(/create or replace function public\.prepare_notification[\s\S]*?\$\$;/)?.[0]
  const usage = migration.match(/create function public\.sms_daily_usage[\s\S]*?\$\$;/)?.[0]
  assert.ok(prepare)
  assert.ok(usage)
  const predicate = usage.slice(usage.indexOf('select count(*)'), usage.indexOf(';', usage.indexOf('select count(*)')))
    .replaceAll('p_day', 'sms_day').replace("q.channel = 'sms' and (", "q.channel = 'sms' and q.id <> item.id and (")
    .replace(/\s+/g, ' ').trim()
  assert.ok(prepare.replace(/\s+/g, ' ').includes('elsif ( ' + predicate + " ) >= settings.sms_daily_cap then reason := 'sms_daily_cap';"))
  assert.match(migration, /public\.sms_daily_usage\(london_day\) >= settings\.sms_daily_cap/)
})
