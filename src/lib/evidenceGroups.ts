import type { EvidenceMedia } from './evidenceMedia'

export interface EvidenceLog {
  id: string
  cleaner_id: string
  cleaner_name: string | null
  company_id: string
  created_at: string
  note: string | null
  note_translated: string | null
  status: string
  zone_name: string
  media: EvidenceMedia[]
  existing_feedback: { status: string; comment: string | null } | null
  awaiting_review: boolean
}

/** Requires both the workflow's flagged zone and an explicit absence of feedback and media. */
export function isUnactionedNoPhoto(
  status: string, zoneStatus: string | undefined, feedbackCount: number | undefined, fileCount: number | undefined,
): boolean {
  return status === 'needs_attention' && zoneStatus === 'flagged_no_photo' && feedbackCount === 0 && fileCount === 0
}

type GroupableLog = Pick<EvidenceLog, 'cleaner_id' | 'created_at' | 'awaiting_review'>

export interface EvidenceGroup<Log extends GroupableLog = EvidenceLog> {
  cleanerId: string
  logs: Log[]
  oldestWaitingAt: number | null
}

/** Groups by profile ID and puts the longest wait first, with newest cards inside each group. */
export function groupEvidence<Log extends GroupableLog>(logs: readonly Log[]): EvidenceGroup<Log>[] {
  const byCleaner = new Map<string, EvidenceGroup<Log>>()
  const newestFirst = [...logs].sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at))
  for (const log of newestFirst) {
    const group = byCleaner.get(log.cleaner_id) ?? { cleanerId: log.cleaner_id, logs: [], oldestWaitingAt: null }
    group.logs.push(log)
    if (log.awaiting_review) group.oldestWaitingAt = Date.parse(log.created_at)
    byCleaner.set(log.cleaner_id, group)
  }
  return [...byCleaner.values()].sort((a, b) =>
    (a.oldestWaitingAt ?? Infinity) - (b.oldestWaitingAt ?? Infinity))
}

/** Opens a new block by default only when it is the sole cleaner. */
export function evidenceGroupStartsOpen(groupCount: number): boolean {
  return groupCount === 1
}

/** Formats the elapsed wait in whole days, hours and minutes. */
export function evidenceWaitAge(oldestAt: number, now: number, t: (key: string) => string): string {
  const elapsed = Math.max(0, Math.floor((now - oldestAt) / 60_000))
  if (elapsed === 0) return t('sv_evidence_age_under_minute')
  const days = Math.floor(elapsed / 1440)
  const hours = Math.floor(elapsed / 60) % 24
  const minutes = elapsed % 60
  return [
    days && t('sv_evidence_age_days').replace('{count}', String(days)),
    hours && t('sv_evidence_age_hours').replace('{count}', String(hours)),
    minutes && t('sv_evidence_age_minutes').replace('{count}', String(minutes)),
  ].filter(Boolean).join(' ')
}
