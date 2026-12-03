export type Mode = 'orphans' | 'retention'
type PurgeRequest = { mode: Mode; dryRun: boolean; confirm: boolean }
export type Bucket = 'evidence-photos' | 'evidence-videos'
export type Candidate = {
  bucket: Bucket
  path: string
  bytes: number
  created_at: string
  updated_at: string
  object_id: string
}

/** Accepts explicit booleans and defaults to dry run. */
export function parseRequest(value: unknown): PurgeRequest | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null
  const { mode, dry_run, confirm } = value as Record<string, unknown>
  if ((mode !== 'orphans' && mode !== 'retention')
    || (dry_run !== undefined && typeof dry_run !== 'boolean')
    || (confirm !== undefined && typeof confirm !== 'boolean')) return null

  return { mode, dryRun: dry_run !== false, confirm: confirm === true }
}

/** Applies the real-run gates, before making any Storage request. */
export function deletionRefusal(
  request: PurgeRequest,
  settings: { enabled: boolean; max_files_per_run: number },
  count: number,
) {
  if (!request.confirm) return 'confirmation_required'
  if (!settings.enabled) return 'purge_disabled'
  if (count > settings.max_files_per_run) return 'file_cap_exceeded'
  return null
}

/** Uses Storage's bucket and full object name as the object identity. */
export function objectKey(file: Candidate): string {
  return `${file.bucket}/${file.path}`
}

/** Rejects invalid metadata, unexpected buckets and duplicate objects. */
export function validateCandidates(value: unknown): Candidate[] {
  if (!Array.isArray(value)) throw new Error('invalid_candidate_manifest')
  const files = value as Candidate[]
  const keys = new Set<string>()
  for (const file of files) {
    if (!file || (file.bucket !== 'evidence-photos' && file.bucket !== 'evidence-videos')
      || typeof file.path !== 'string' || !file.path || file.path.startsWith('/')
      || !Number.isSafeInteger(file.bytes) || file.bytes < 0
      || typeof file.created_at !== 'string' || !Number.isFinite(Date.parse(file.created_at))
      || typeof file.updated_at !== 'string' || !Number.isFinite(Date.parse(file.updated_at))
      || typeof file.object_id !== 'string' || !file.object_id
      || keys.has(objectKey(file))) throw new Error('invalid_candidate_manifest')
    keys.add(objectKey(file))
  }
  return files
}

/** Summarises the exact file list using UTC calendar months and decimal MB. */
export function summarize(files: Candidate[]) {
  const months = new Map<string, { month: string; files: number; bytes: number }>()
  let bytes = 0
  let oldest = Infinity
  let newest = -Infinity
  for (const file of files) {
    const date = Date.parse(file.created_at)
    const month = new Date(date).toISOString().match(/^\d{4}-\d{2}/)?.[0] ?? ''
    const total = months.get(month) ?? { month, files: 0, bytes: 0 }
    total.files++
    total.bytes += file.bytes
    months.set(month, total)
    bytes += file.bytes
    oldest = Math.min(oldest, date)
    newest = Math.max(newest, date)
  }
  return {
    files: files.length,
    bytes,
    mb: bytes / 1_000_000,
    oldest: files.length ? new Date(oldest).toISOString() : null,
    newest: files.length ? new Date(newest).toISOString() : null,
    by_month: Array.from(months.values()).sort((a, b) => a.month.localeCompare(b.month))
      .map((month) => ({ ...month, mb: month.bytes / 1_000_000 })),
  }
}

/** Identifies the same object versions regardless of response order. */
export async function manifestHash(files: Candidate[]): Promise<string> {
  const rows = files.map((file) => [objectKey(file), file.object_id, file.updated_at, file.bytes])
    .sort(([a], [b]) => String(a) < String(b) ? -1 : String(a) > String(b) ? 1 : 0)
  const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(JSON.stringify(rows)))
  return Array.from(new Uint8Array(hash), (byte) => byte.toString(16).padStart(2, '0')).join('')
}

/** Splits a manifest into same-bucket Storage API batches. */
export function batches(files: Candidate[]): Candidate[][] {
  const result: Candidate[][] = []
  for (const bucket of ['evidence-photos', 'evidence-videos']) {
    const inBucket = files.filter((file) => file.bucket === bucket)
    for (let offset = 0; offset < inBucket.length; offset += 100) {
      result.push(inBucket.slice(offset, offset + 100))
    }
  }
  return result
}

/** Trusts only exact names returned by the Storage API for the requested batch. */
export function confirmedFiles(batch: Candidate[], data: { name: string }[]) {
  const names = new Set(data.map((file) => file.name))
  return batch.filter((file) => names.has(file.path))
}
