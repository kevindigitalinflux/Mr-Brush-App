import type { ZoneSubmissionPayload } from './webhooks'

/** Builds the existing webhook payload for a reason with no media. */
export function noPhotoPayload(report: Omit<ZoneSubmissionPayload, 'image_urls' | 'video_url' | 'note'> & {
  note: string
}): ZoneSubmissionPayload {
  return { ...report, note: report.note.trim(), image_urls: [], video_url: null }
}
