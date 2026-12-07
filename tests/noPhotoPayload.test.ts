import assert from 'node:assert/strict'
import test from 'node:test'
import { noPhotoPayload } from '../src/lib/noPhotoPayload.ts'

test('reports a trimmed reason through WF-5 without any photos or video', () => {
  const report = {
    cleaner_id: 'cleaner-test',
    company_id: 'company-test',
    job_id: 'job-test',
    zone_id: 'zone-test',
    timestamp: '2026-12-07T08:00:00.000Z',
    note: '  La sala estaba cerrada.  ',
  }
  assert.deepEqual(noPhotoPayload(report), {
    ...report,
    note: 'La sala estaba cerrada.',
    image_urls: [],
    video_url: null,
  })
})
