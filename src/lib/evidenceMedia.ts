export type EvidenceMediaType = 'image' | 'video'
export type EvidenceMedia = { type: EvidenceMediaType; url: string } | { type: EvidenceMediaType; url: null }
export type EvidenceFileRow = { public_url: string; file_type: string | null; purged_at?: string | null }

/** Drops the public URL before a purged evidence row reaches the renderer. */
export function evidenceMedia(row: EvidenceFileRow): EvidenceMedia {
  return {
    type: row.file_type?.startsWith('video/') ? 'video' : 'image',
    url: row.purged_at ? null : row.public_url,
  }
}
