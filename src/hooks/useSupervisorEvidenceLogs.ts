import { useCallback, useEffect, useRef, useState } from 'react'
import { isUnactionedNoPhoto, type EvidenceLog } from '../lib/evidenceGroups'
import { evidenceMedia, type EvidenceFileRow } from '../lib/evidenceMedia'
import { supabase } from '../lib/supabase'
import { supervisorEvidenceQuery } from '../lib/supervisorEvidenceQuery'

interface EvidenceRow {
  id: string
  cleaner_id: string
  created_at: string
  note: string | null
  note_translated: string | null
  status: string
  jobs: { company_id: string } | null
  profiles: { full_name: string | null; display_id: string } | null
  job_zones: { zone_name: string; status: string } | null
  evidence_files: EvidenceFileRow[]
  feedback_comments: NonNullable<EvidenceLog['existing_feedback']>[]
}

const emptyLogs: EvidenceLog[] = []

function mapEvidence(rows: EvidenceRow[], onJob: boolean): EvidenceLog[] {
  return rows.flatMap((row) => {
    const feedback = row.feedback_comments?.[0] ?? null
    const noPhoto = isUnactionedNoPhoto(
      row.status, row.job_zones?.status, row.feedback_comments?.length, row.evidence_files?.length,
    )
    if (!onJob && row.status !== 'pending' && !noPhoto) return []
    return [{
      id: row.id,
      cleaner_id: row.cleaner_id,
      company_id: row.jobs?.company_id ?? '',
      created_at: row.created_at,
      note: row.note,
      note_translated: row.note_translated,
      status: row.status,
      cleaner_name: row.profiles?.full_name || row.profiles?.display_id || null,
      zone_name: row.job_zones?.zone_name ?? 'Unknown Zone',
      media: (row.evidence_files ?? []).map(evidenceMedia),
      existing_feedback: feedback,
      awaiting_review: !feedback && (row.status === 'pending' || noPhoto),
    }]
  })
}

/** Reads scoped evidence and refreshes it without interrupting an open feedback draft. */
export function useSupervisorEvidenceLogs(jobId: string | undefined, userId: string | undefined) {
  const scope = `${userId ?? ''}/${jobId ?? ''}`
  const [result, setResult] = useState<{ scope: string; logs: EvidenceLog[]; error: boolean }>()
  const inFlight = useRef<AbortController | null>(null)
  const feedbackDrafts = useRef(0)
  const deferredRefresh = useRef<(() => void) | null>(null)

  const holdFeedbackRefresh = useCallback(() => {
    feedbackDrafts.current += 1
    return () => {
      feedbackDrafts.current -= 1
      if (!feedbackDrafts.current) queueMicrotask(() => deferredRefresh.current?.())
    }
  }, [])

  const reload = useCallback(async (background = false) => {
    if (!userId) return
    inFlight.current?.abort()
    const request = new AbortController()
    inFlight.current = request
    const { data, error } = await supervisorEvidenceQuery(jobId).abortSignal(request.signal)
    if (request.signal.aborted) return
    inFlight.current = null
    if (background && feedbackDrafts.current) return false
    if (error) {
      console.error('Could not load supervisor evidence', error.code)
      setResult((previous) => ({ scope, logs: previous?.scope === scope ? previous.logs : [], error: true }))
    } else {
      setResult({ scope, logs: mapEvidence(data as unknown as EvidenceRow[], !!jobId), error: false })
    }
    return true
  }, [jobId, scope, userId])

  useEffect(() => {
    if (!userId) return
    let active = true
    let flagRefresh: ReturnType<typeof setTimeout> | undefined
    function refresh() {
      if (!active) return
      if (feedbackDrafts.current) {
        deferredRefresh.current = refresh
        return
      }
      deferredRefresh.current = null
      void reload(true).then((applied) => {
        if (applied === false) refresh()
      })
    }
    queueMicrotask(() => { if (active) void reload() })
    const channel = supabase.channel('supervisor-evidence')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'cleaning_logs' }, (event) => {
        refresh()
        // WF-5 inserts the log before it flags the zone. Recheck even if zones aren't published.
        if (!jobId && event.eventType === 'INSERT' && event.new.status === 'needs_attention') {
          clearTimeout(flagRefresh)
          flagRefresh = setTimeout(refresh, 1500)
        }
      })
    if (!jobId) {
      channel.on('postgres_changes', {
        event: 'UPDATE', schema: 'public', table: 'job_zones', filter: 'status=eq.flagged_no_photo',
      }, refresh)
    }
    channel.subscribe()
    return () => {
      active = false
      inFlight.current?.abort()
      clearTimeout(flagRefresh)
      if (deferredRefresh.current === refresh) deferredRefresh.current = null
      void supabase.removeChannel(channel)
    }
  }, [jobId, userId, reload])

  const current = result?.scope === scope ? result : undefined
  return { logs: current?.logs ?? emptyLogs, loading: !current, error: current?.error ?? false, reload, holdFeedbackRefresh }
}
