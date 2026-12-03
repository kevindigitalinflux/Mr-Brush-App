import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { supabase } from '../../lib/supabase'
import { todayString } from '../../lib/dateRange'
import type { useClientTeam } from '../../hooks/useClientTeam'
import { useTranslation } from '../../lib/useTranslation'
import { StaffAvatar } from '../StaffAvatar'

type Team = ReturnType<typeof useClientTeam>

// ─── Types ────────────────────────────────────────────────────────────────────

interface ZoneLiveRow {
  id: string
  zoneName: string
  cleanerId: string | null
  status: 'not_started' | 'in_progress' | 'completed' | 'flagged_no_photo'
  completedAt: string | null
}

// ─── Weekly report hook ───────────────────────────────────────────────────────

function useLatestWeeklyReport(facilityId: string): { reportId: string | null } {
  const [reportId, setReportId] = useState<string | null>(null)

  useEffect(() => {
    void (async () => {
      const { data } = await supabase
        .from('weekly_reports')
        .select('id')
        .eq('facility_id', facilityId)
        .order('week_start', { ascending: false })
        .limit(1)
        .maybeSingle()
      setReportId((data as { id: string } | null)?.id ?? null)
    })()
  }, [facilityId])

  return { reportId }
}

// ─── Data hook ────────────────────────────────────────────────────────────────

function useFacilityZones(facilityId: string) {
  const [state, setState] = useState<{ facilityId: string; zones: ZoneLiveRow[] }>()

  useEffect(() => {
    let cancelled = false
    void (async () => {
      const { data: jobRow } = await supabase
        .from('jobs')
        .select('id')
        .eq('facility_id', facilityId)
        .lte('scheduled_date', todayString())
        .neq('status', 'cancelled')
        .order('scheduled_date', { ascending: false })
        .limit(1)
        .maybeSingle()

      if (cancelled) return
      if (!jobRow) { setState({ facilityId, zones: [] }); return }

      const { data: zoneRows } = await supabase
        .from('job_zones')
        .select('id, zone_name, status, cleaner_id')
        .eq('job_id', (jobRow as { id: string }).id)
        .neq('status', 'deleted')
        .order('zone_name')

      const zoneIds = (zoneRows ?? []).map((z) => (z as { id: string }).id)
      const logMap: Record<string, string> = {}

      if (zoneIds.length > 0) {
        const { data: logs } = await supabase
          .from('cleaning_logs')
          .select('job_zone_id, submitted_at')
          .in('job_zone_id', zoneIds)

        for (const log of (logs ?? [])) {
          const l = log as { job_zone_id: string; submitted_at: string }
          if (!logMap[l.job_zone_id]) logMap[l.job_zone_id] = l.submitted_at
        }
      }

      if (!cancelled) setState({ facilityId, zones: (zoneRows ?? []).map((zone) => ({
        id: zone.id as string,
        zoneName: zone.zone_name as string,
        cleanerId: zone.cleaner_id as string | null,
        status: zone.status as ZoneLiveRow['status'],
        completedAt: logMap[zone.id] ?? null,
      })) })
    })()
    return () => { cancelled = true }
  }, [facilityId])

  return { zones: state?.facilityId === facilityId ? state.zones : [], loading: state?.facilityId !== facilityId }
}

function useCleanerNames(allowedIds: string) {
  const [state, setState] = useState<{ key: string; names: Map<string, string> }>()

  useEffect(() => {
    if (!allowedIds) return
    let cancelled = false
    void (async () => {
      const { data, error } = await supabase.from('profiles').select('id, full_name')
        .in('id', allowedIds.split(',')).eq('role', 'cleaner')
      if (cancelled) return
      if (error) console.error('Could not load live status cleaner names', error)
      const names = new Map<string, string>()
      for (const row of data ?? []) {
        if (row.full_name) names.set(row.id, row.full_name)
      }
      setState({ key: allowedIds, names })
    })()
    return () => { cancelled = true }
  }, [allowedIds])

  return state?.key === allowedIds ? state.names : undefined
}

function CleanerZones({ zones, team }: { zones: ZoneLiveRow[]; team: Team }) {
  const t = useTranslation()
  const members = new Map(team.members.map((member) => [member.profile_id, member]))
  const groups = new Map<string | null, ZoneLiveRow[]>()
  for (const zone of zones) {
    const grouped = groups.get(zone.cleanerId) ?? []
    grouped.push(zone)
    groups.set(zone.cleanerId, grouped)
  }
  const allowedIds = [...groups.keys()].filter((id): id is string => id !== null && members.has(id)).sort().join(',')
  const names = useCleanerNames(allowedIds)

  return (
    <div className="divide-y divide-[#F0EFEA]">
      {[...groups].map(([id, assigned]) => {
        const member = id ? members.get(id) : undefined
        const name = member ? names?.get(member.profile_id) || member.full_name || t('staff_name_unavailable')
          : t(id ? 'staff_name_unavailable' : 'staff_unassigned')
        return (
          <section key={id ?? 'unassigned'} aria-label={name} className="py-2">
            <h3 className="flex items-center gap-2 break-words text-sm font-semibold text-[#1A1C19]">
              {member && <StaffAvatar name={name} url={team.photos[member.profile_id]} size="h-7 w-7 text-xs" />}
              {name}
            </h3>
            {assigned.map((zone) => <ZoneRow key={zone.id} zone={zone} />)}
          </section>
        )
      })}
    </div>
  )
}

// ─── Icons ────────────────────────────────────────────────────────────────────

function DocumentIcon() {
  return (
    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
      <polyline points="14 2 14 8 20 8" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
      <line x1="16" y1="13" x2="8" y2="13" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
    </svg>
  )
}

// ─── Zone row ─────────────────────────────────────────────────────────────────

function ZoneRow({ zone }: { zone: ZoneLiveRow }) {
  const t = useTranslation()
  const done = zone.status === 'completed'
  const live = zone.status === 'in_progress'

  return (
    <div className={`flex items-center gap-3 py-2.5 ${live ? 'bg-[#EEF6F1] -mx-5 px-5 rounded-[8px]' : ''}`}>
      {done ? (
        <div className="w-5 h-5 rounded-full bg-[#2F4A3D] flex items-center justify-center shrink-0">
          <svg width="10" height="10" viewBox="0 0 24 24" fill="none">
            <path d="M5 12l5 5L19 7" stroke="white" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        </div>
      ) : live ? (
        <div className="relative w-5 h-5 shrink-0 flex items-center justify-center">
          <div className="absolute inset-0 rounded-full bg-[#B8A77A] animate-ping opacity-40" />
          <div className="w-3 h-3 rounded-full bg-[#B8A77A] relative" />
        </div>
      ) : (
        <div className="w-5 h-5 rounded-full border-2 border-[#D0CFCA] border-t-[#B8A77A] animate-spin shrink-0" />
      )}

      <span className={`flex-1 font-['Lato',sans-serif] text-[13px] ${live ? 'font-bold text-[#2F4A3D]' : 'text-[#434B4D]'}`}>
        {zone.zoneName} — {t(done ? 'staff_live_cleaned' : live ? 'staff_live_in_progress' : 'staff_live_pending')}
      </span>

      {zone.completedAt && (
        <span className="font-['Lato',sans-serif] text-[11px] text-[#9A9A94] shrink-0 tabular-nums">
          {new Date(zone.completedAt).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })}
        </span>
      )}
    </div>
  )
}

// ─── Export ───────────────────────────────────────────────────────────────────

/** Expandable live-status panel for a facility card — mirrors the marketing site dashboard preview. */
export function FacilityLiveView({ facilityId, team }: { facilityId: string; team: Team }) {
  const navigate = useNavigate()
  const t = useTranslation()
  const { zones, loading } = useFacilityZones(facilityId)
  const { reportId } = useLatestWeeklyReport(facilityId)

  if (loading) {
    return (
      <div className="px-5 py-4 border-t border-[#D0CFCA] flex flex-col gap-2.5">
        {[1, 2, 3].map((i) => (
          <div key={i} className="h-8 rounded-[6px] bg-[#F5F4EF] animate-pulse" />
        ))}
      </div>
    )
  }

  if (zones.length === 0) {
    return (
      <div className="px-5 py-5 border-t border-[#D0CFCA] text-center">
        <p className="font-['Lato',sans-serif] text-[13px] text-[#9A9A94]">{t('staff_live_empty')}</p>
      </div>
    )
  }

  return (
    <div className="px-5 pt-3 pb-4 border-t border-[#D0CFCA]">
      <p className="font-['Lato',sans-serif] text-[10px] font-bold uppercase tracking-[1.2px] text-[#9A9A94] mb-2">
        {t('staff_live_status')}
      </p>
      <CleanerZones zones={zones} team={team} />
      {reportId && (
        <div className="flex items-center gap-3 pt-3 mt-2 border-t border-[#F0EFEA]">
          <div className="w-5 h-5 flex items-center justify-center text-[#9A9A94] shrink-0">
            <DocumentIcon />
          </div>
          <span className="flex-1 font-['Lato',sans-serif] text-[13px] text-[#434B4D]">{t('staff_live_report')}</span>
          <button
            onClick={() => navigate(`/client/reports/${reportId}`)}
            className="font-['Lato',sans-serif] text-[12px] font-bold text-[#B8A77A] hover:text-[#a8976a] transition-colors"
          >
            {t('staff_live_report_view')}
          </button>
        </div>
      )}
    </div>
  )
}
