import { supabase } from './supabase'

const fields = `
  id, cleaner_id, created_at, note, note_translated, status,
  jobs!cleaning_logs_job_id_fkey ( company_id ),
  profiles!cleaning_logs_cleaner_id_fkey ( full_name, display_id ),
  job_zones ( zone_name, status ),
  evidence_files ( public_url, file_type, purged_at ),
  feedback_comments ( status, comment )
`

function pendingEvidenceQuery(columns: string, countOnly = false) {
  return supabase.from('cleaning_logs')
    .select(`${columns}, flagged_zone:job_zones()`, countOnly ? { count: 'exact', head: true } : undefined)
    .eq('flagged_zone.status', 'flagged_no_photo')
    .or('status.eq.pending,and(status.eq.needs_attention,flagged_zone.not.is.null,feedback_comments.is.null,evidence_files.is.null)')
}

/** Reads the same pending queue counted on the Dashboard, or all evidence for one job. */
export function supervisorEvidenceQuery(jobId: string | undefined) {
  const query = jobId
    ? supabase.from('cleaning_logs').select(fields).eq('job_id', jobId)
    : pendingEvidenceQuery(fields)
  return query.order('created_at', { ascending: false }).order('id', { ascending: false })
}

/** Counts the queue without downloading evidence or notes. */
export function countPendingSupervisorEvidence() {
  return pendingEvidenceQuery('id, feedback_comments(), evidence_files()', true)
}
