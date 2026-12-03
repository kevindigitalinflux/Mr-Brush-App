import assert from 'node:assert/strict'
import { test } from 'node:test'
import { batches, confirmedFiles, deletionRefusal, manifestHash, parseRequest, summarize, validateCandidates } from '../supabase/functions/purge-storage/logic.ts'
import type { Candidate } from '../supabase/functions/purge-storage/logic.ts'
import { evidenceMedia } from '../src/lib/evidenceMedia.ts'

function file(index: number, overrides: Partial<Candidate> = {}): Candidate {
  return {
    bucket: 'evidence-photos',
    path: `fixture/${index}.jpg`,
    bytes: 500_000,
    created_at: '2026-06-20T10:00:00Z',
    updated_at: '2026-06-20T10:00:00Z',
    object_id: `fixture-${index}`,
    ...overrides,
  }
}

test('purge defaults to dry run and rejects invalid modes or boolean coercion', () => {
  assert.deepEqual(parseRequest({ mode: 'orphans', confirm: true }), { mode: 'orphans', dryRun: true, confirm: true })
  for (const value of [undefined, null, [], { mode: 'everything' }, { mode: 'retention', dry_run: 'false' },
    { mode: 'retention', dry_run: false, confirm: 1 }, { mode: 'retention', dry_run: null }]) {
    assert.equal(parseRequest(value), null)
  }
})

test('destructive runs require explicit confirmation, enablement and the full manifest under the cap', () => {
  const request = { mode: 'retention' as const, dryRun: false, confirm: true }
  const settings = { enabled: true, max_files_per_run: 400 }
  assert.equal(deletionRefusal({ ...request, confirm: false }, settings, 10), 'confirmation_required')
  assert.equal(deletionRefusal(request, { ...settings, enabled: false }, 10), 'purge_disabled')
  assert.equal(deletionRefusal(request, settings, 401), 'file_cap_exceeded')
  assert.equal(deletionRefusal(request, settings, 400), null)
})

test('dry-run totals preserve exact bytes and group by UTC calendar month', () => {
  const summary = summarize([
    file(1, { created_at: '2026-07-01T00:30:00+01:00' }),
    file(2, { created_at: '2026-07-10T10:00:00Z', bytes: 750_000 }),
    file(3),
  ])
  assert.deepEqual(summary, {
    files: 3, bytes: 1_750_000, mb: 1.75, oldest: '2026-06-20T10:00:00.000Z', newest: '2026-07-10T10:00:00.000Z',
    by_month: [
      { month: '2026-06', files: 2, bytes: 1_000_000, mb: 1 },
      { month: '2026-07', files: 1, bytes: 750_000, mb: 0.75 },
    ],
  })
  assert.deepEqual(summarize([]), { files: 0, bytes: 0, mb: 0, oldest: null, newest: null, by_month: [] })
})

test('manifest validation fails closed and review hashes detect replaced or missing objects', async () => {
  const files = [file(1), file(2)]
  assert.deepEqual(validateCandidates(files), files)
  assert.throws(() => validateCandidates([file(1), file(1)]), /invalid_candidate_manifest/)
  assert.throws(() => validateCandidates([{ ...file(1), bytes: null }]), /invalid_candidate_manifest/)
  assert.throws(() => validateCandidates([{ ...file(1), bucket: 'facility-guide' }]), /invalid_candidate_manifest/)
  assert.equal(await manifestHash(files), await manifestHash(files.toReversed()))
  assert.notEqual(await manifestHash(files), await manifestHash([file(1)]))
  assert.notEqual(await manifestHash(files), await manifestHash([file(1), file(2, { updated_at: '2026-06-21T00:00:00Z' })]))
})

test('batches stay within one bucket and only exact Storage acknowledgements count', () => {
  const files = Array.from({ length: 101 }, (_, index) => file(index))
  files.push(file(0, { bucket: 'evidence-videos' }))
  const chunks = batches(files)
  assert.deepEqual(chunks.map((batch) => batch.length), [100, 1, 1])
  assert(chunks.every((batch) => batch.every((item) => item.bucket === batch[0].bucket)))
  assert.deepEqual(confirmedFiles(chunks[0], [{ name: file(0).path }, { name: file(0).path }, { name: 'wrong.jpg' }]), [file(0)])
})

test('purged media drops the URL and keeps its photo or video type', () => {
  const row = { public_url: 'https://fixture.invalid/media', file_type: 'video/webm' }
  assert.deepEqual(evidenceMedia(row), { url: row.public_url, type: 'video' })
  assert.deepEqual(evidenceMedia({ ...row, purged_at: '2026-12-01' }), { url: null, type: 'video' })
  assert.deepEqual(evidenceMedia({ ...row, file_type: null, purged_at: '2026-12-01' }), { url: null, type: 'image' })
})
