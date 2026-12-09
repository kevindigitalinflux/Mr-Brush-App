import assert from 'node:assert/strict'
import test from 'node:test'
import { evidenceGroupStartsOpen, evidenceWaitAge, groupEvidence, isUnactionedNoPhoto } from '../src/lib/evidenceGroups.ts'
import { strings } from '../src/lib/i18n/index.ts'

const log = (id: string, cleanerId: string, hour: string, waiting = true) => ({
  id, cleaner_id: cleanerId, cleaner_name: 'Same Name',
  created_at: `2026-12-09T${hour}:00:00Z`, awaiting_review: waiting,
})

test('groups by cleaner ID, orders longest waits first and keeps newest cards first inside', () => {
  const input = [
    log('A-old', 'a', '06'), log('B-new', 'b', '09'), log('A-new', 'a', '08'),
    log('C-done', 'c', '05', false), log('B-done', 'b', '04', false),
  ]
  const groups = groupEvidence(input)
  assert.deepEqual(groups.map(({ cleanerId, logs }) => [cleanerId, logs.map(({ id }) => id)]), [
    ['a', ['A-new', 'A-old']], ['b', ['B-new', 'B-done']], ['c', ['C-done']],
  ])
  assert.equal(groups[0].oldestWaitingAt, Date.parse(input[0].created_at))
  assert.equal(groups[1].oldestWaitingAt, Date.parse(input[1].created_at))
  assert.equal(groups[2].oldestWaitingAt, null)
  assert.equal(input[0].id, 'A-old')
  assert.deepEqual(groupEvidence([]), [])
})

test('only a sole cleaner starts open', () => {
  assert.deepEqual([0, 1, 2, 3].map(evidenceGroupStartsOpen), [false, true, false, false])
})

test('formats whole minutes, hours and days in each locale', () => {
  for (const language of ['en', 'es', 'pt'] as const) {
    const t = (key: string) => strings[language][key]
    assert.equal(evidenceWaitAge(1, 0, t), '< 1 min')
    assert.equal(evidenceWaitAge(0, 59_999, t), '< 1 min')
    assert.equal(evidenceWaitAge(0, 60_000, t), '1 min')
    assert.equal(evidenceWaitAge(0, 3_600_000, t), '1 h')
    assert.equal(evidenceWaitAge(0, (2 * 60 + 10) * 60_000, t), '2 h 10 min')
    assert.equal(evidenceWaitAge(0, (1440 + 60 + 1) * 60_000, t), '1 d 1 h 1 min')
    assert.ok(t('sv_evidence_oldest').includes('{age}'))
  }
})

test('only the no-photo workflow result without any feedback or media is unactioned', () => {
  assert.equal(isUnactionedNoPhoto('needs_attention', 'flagged_no_photo', 0, 0), true)
  assert.equal(isUnactionedNoPhoto('needs_attention', 'flagged_no_photo', 1, 0), false)
  assert.equal(isUnactionedNoPhoto('needs_attention', 'flagged_no_photo', 0, 1), false)
  assert.equal(isUnactionedNoPhoto('needs_attention', 'completed', 0, 0), false)
  assert.equal(isUnactionedNoPhoto('needs_attention', undefined, 0, 0), false)
  assert.equal(isUnactionedNoPhoto('needs_attention', 'flagged_no_photo', undefined, 0), false)
  assert.equal(isUnactionedNoPhoto('needs_attention', 'flagged_no_photo', 0, undefined), false)
  assert.equal(isUnactionedNoPhoto('reclean_requested', 'flagged_no_photo', 0, 0), false)
})
