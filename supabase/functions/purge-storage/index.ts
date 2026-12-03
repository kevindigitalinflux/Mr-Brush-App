import { timingSafeEqual } from 'node:crypto'
import { createClient } from 'npm:@supabase/supabase-js@2.105.4'
import { batches, confirmedFiles, deletionRefusal, manifestHash, objectKey, parseRequest, summarize, validateCandidates } from './logic.ts'
import type { Candidate, Mode } from './logic.ts'

type Settings = { enabled: boolean; retention_days: number; max_files_per_run: number }
type Status = 'deleting' | 'succeeded' | 'failed' | 'needs_review'
type Audit = {
  days: number | null
  files: number
  bytes: number
  errors: string[]
  manifest_hash: string | null
  pending: Candidate[]
  removed: Candidate[]
}
type Log = Audit & {
  id: string
  run_at: string
  mode: Mode | 'invalid'
  dry_run: boolean
  status: Status | 'started'
}
type Database = {
  public: {
    Tables: {
      storage_purge_settings: { Row: Settings & { id: boolean }; Insert: never; Update: never; Relationships: [] }
      storage_purge_log: {
        Row: Log
        Insert: Pick<Log, 'mode' | 'dry_run'>
        Update: Partial<Audit> & { status: Status }
        Relationships: []
      }
    }
    Views: Record<never, never>
    Functions: {
      purge_secret: { Args: Record<never, never>; Returns: string | null }
      purge_manifest: { Args: { mode: Mode; days: number; keys?: string[] }; Returns: unknown }
      purge_mark_done: { Args: { paths: string[] }; Returns: string[] }
    }
  }
}
type Client = ReturnType<typeof createClient<Database>>

class PurgeError extends Error {
  constructor(readonly code: string, readonly status = 500) {
    super(code)
  }
}

function reply(body: Record<string, unknown>, status = 200) {
  return Response.json(body, { status, headers: { 'Cache-Control': 'no-store' } })
}

async function readSettings(db: Client): Promise<Settings> {
  const { data, error } = await db.from('storage_purge_settings')
    .select('enabled, retention_days, max_files_per_run').eq('id', true).single()
  if (error || typeof data?.enabled !== 'boolean'
    || !Number.isSafeInteger(data.retention_days) || data.retention_days < 1
    || !Number.isSafeInteger(data.max_files_per_run) || data.max_files_per_run < 1) {
    throw new PurgeError('settings_read_failed')
  }
  return data
}

async function readManifest(db: Client, mode: Mode, days: number, keys?: string[]) {
  const { data, error } = await db.rpc('purge_manifest', { mode, days, keys })
  if (error) throw new PurgeError('candidate_read_failed')
  try {
    return validateCandidates(data)
  } catch (error) {
    if (error instanceof Error && error.message === 'invalid_candidate_manifest') {
      throw new PurgeError('invalid_candidate_manifest')
    }
    throw error
  }
}

async function saveAudit(db: Client, id: string, status: Status, audit: Audit) {
  const { error } = await db.from('storage_purge_log').update({ ...audit, status }).eq('id', id).select('id').single()
  if (error) {
    if (error.code === '23505' && status === 'deleting') throw new PurgeError('purge_already_active', 409)
    throw new PurgeError('audit_write_failed')
  }
}

async function checkOrphanReview(db: Client, hash: string) {
  const { data, error } = await db.from('storage_purge_log')
    .select('manifest_hash').eq('mode', 'orphans').eq('dry_run', true).eq('status', 'succeeded')
    .gte('run_at', new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString())
    .order('run_at', { ascending: false }).limit(1).maybeSingle()
  if (error) throw new PurgeError('orphan_review_lookup_failed')
  if (data?.manifest_hash !== hash) throw new PurgeError('matching_orphan_dry_run_required', 409)
}

async function applyBatch(db: Client, id: string, mode: Mode, days: number, count: number, batch: Candidate[], audit: Audit) {
  const settings = await readSettings(db)
  if (!settings.enabled || count > settings.max_files_per_run || (mode === 'retention' && settings.retention_days !== days)) {
    throw new PurgeError('settings_changed', 409)
  }
  const current = await readManifest(db, mode, days, batch.map(objectKey))
  if (await manifestHash(current) !== await manifestHash(batch)) throw new PurgeError('candidate_set_changed', 409)

  // Persist intent before calling Storage. Leave it unresolved if a reply or
  // the evidence marker cannot be confirmed, so a retry cannot hide the gap.
  audit.pending = batch
  await saveAudit(db, id, 'deleting', audit)
  const { data, error } = await db.storage.from(batch[0].bucket).remove(batch.map((file) => file.path))
  if (error || !Array.isArray(data)) throw new PurgeError('storage_delete_uncertain', 502)
  const removed = confirmedFiles(batch, data)
  audit.removed.push(...removed)
  audit.files += removed.length
  audit.bytes += removed.reduce((bytes, file) => bytes + file.bytes, 0)

  if (mode === 'retention' && removed.length) {
    const keys = removed.map(objectKey)
    const { data: marked, error: markError } = await db.rpc('purge_mark_done', { paths: keys })
    if (markError || !Array.isArray(marked) || keys.some((key) => !marked.includes(key))) {
      throw new PurgeError('evidence_marker_incomplete', 502)
    }
  }

  const confirmed = new Set(removed.map(objectKey))
  const unresolved = batch.filter((file) => !confirmed.has(objectKey(file)))
  if (unresolved.length > 0) {
    audit.pending = unresolved
    throw new PurgeError('partial_storage_confirmation', 502)
  }
  // Keep the local pending batch until the audit update succeeds.
  await saveAudit(db, id, 'deleting', { ...audit, pending: [] })
  audit.pending = []
}

async function runPurge(db: Client, plan: ReturnType<typeof parseRequest>) {
  const { data, error } = await db.from('storage_purge_log').insert({
    mode: plan?.mode ?? 'invalid',
    dry_run: plan?.dryRun ?? true,
  }).select('id').single()
  if (error || !data) {
    console.error('purge audit could not start')
    return reply({ error: 'audit_start_failed' }, 503)
  }

  const id = data.id
  const audit: Audit = { days: null, files: 0, bytes: 0, errors: [], manifest_hash: null, pending: [], removed: [] }
  try {
    if (!plan) throw new PurgeError('invalid_request', 400)
    const settings = await readSettings(db)
    const days = plan.mode === 'orphans' ? 1 : settings.retention_days
    audit.days = days
    if (!plan.dryRun) {
      const refusal = deletionRefusal(plan, settings, 0)
      if (refusal) throw new PurgeError(refusal, 409)
    }

    const files = await readManifest(db, plan.mode, days)
    const summary = summarize(files)
    audit.manifest_hash = await manifestHash(files)
    if (plan.dryRun) {
      audit.files = summary.files
      audit.bytes = summary.bytes
      await saveAudit(db, id, 'succeeded', audit)
      return reply({ run_id: id, mode: plan.mode, dry_run: true, days, ...summary, candidates: files })
    }

    const refusal = deletionRefusal(plan, settings, files.length)
    if (refusal) throw new PurgeError(refusal, 409)
    if (plan.mode === 'orphans') await checkOrphanReview(db, audit.manifest_hash)
    await saveAudit(db, id, 'deleting', audit)
    for (const batch of batches(files)) await applyBatch(db, id, plan.mode, days, files.length, batch, audit)
    await saveAudit(db, id, 'succeeded', audit)
    return reply({ run_id: id, mode: plan.mode, dry_run: false, days, ...summarize(audit.removed) })
  } catch (error) {
    const failure = error instanceof PurgeError ? error : new PurgeError('purge_run_failed')
    audit.errors.push(failure.code)
    try {
      await saveAudit(db, id, audit.pending.length ? 'needs_review' : 'failed', audit)
    } catch {
      console.error('purge audit update failed', id)
      return reply({ error: 'audit_write_failed', run_id: id }, 503)
    }
    console.error('purge run stopped', id, failure.code)
    return reply({ error: failure.code, run_id: id, files: audit.files, bytes: audit.bytes }, failure.status)
  }
}

Deno.serve(async (request) => {
  if (request.method !== 'POST') return reply({ error: 'method_not_allowed' }, 405)

  const secret = request.headers.get('x-purge-secret')
  // Vault creates a UUID. Reject requests with other shapes before touching the database.
  if (!secret || !/^[a-f0-9-]{36}$/.test(secret)) return reply({ error: 'unauthorized' }, 401)
  const url = Deno.env.get('SUPABASE_URL')
  const key = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')
  if (!url || !key) {
    console.error('purge service environment missing')
    return reply({ error: 'service_unavailable' }, 503)
  }
  const db = createClient<Database>(url, key, { auth: { persistSession: false, autoRefreshToken: false } })
  const { data: expected, error } = await db.rpc('purge_secret')
  if (error || typeof expected !== 'string' || !/^[a-f0-9-]{36}$/.test(expected)) {
    console.error('purge Vault secret unavailable')
    return reply({ error: 'service_unavailable' }, 503)
  }
  const encoder = new TextEncoder()
  if (!timingSafeEqual(encoder.encode(secret), encoder.encode(expected))) return reply({ error: 'unauthorized' }, 401)

  const body: unknown = await request.json().catch(() => null)
  return runPurge(db, parseRequest(body))
})
