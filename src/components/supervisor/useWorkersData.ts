import { useCallback, useEffect, useState } from 'react'
import { useApp } from '../../context/AppContext'
import { todayString } from '../../lib/dateRange'
import { supabase } from '../../lib/supabase'
import { inviteRpc } from '../../lib/staffInvites'

export type Worker = {
  id: string; display_id: string; full_name: string; role: string; is_active: boolean
  contract_type: string | null; pending: boolean; current_zone: string | null; avg_rating: number | null
}

export function useWorkersData() {
  const { user } = useApp()
  const [workers, setWorkers] = useState<Worker[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(false)
  const load = useCallback(async (silent = false) => {
    if (!user) return
    if (!silent) setLoading(true)
    try {
      const permission = await inviteRpc<{ can_reset_supervisors: boolean }>('staff_invite_permissions')
      const roles = permission.can_reset_supervisors ? ['cleaner', 'replacement_cleaner', 'supervisor'] : ['cleaner', 'replacement_cleaner']
      const [profiles, zones, ratings, pending] = await Promise.all([
        supabase.from('profiles').select('id, display_id, full_name, role, is_active, contract_type')
          .eq('company_id', user.company_id).in('role', roles).order('full_name'),
        supabase.from('job_zones').select('id, cleaner_id, zone_name, status, jobs!inner(scheduled_date)').eq('jobs.scheduled_date', todayString()),
        supabase.from('cleaner_ratings').select('cleaner_id, rating'),
        permission.can_reset_supervisors ? inviteRpc<{ profile_id: string }[]>('manager_pending_supervisors') : Promise.resolve([]),
      ])
      if (profiles.error || zones.error || ratings.error) throw new Error('worker_load_failed')
      const pendingIds = new Set(pending.map(person => person.profile_id))
      const ratingsById = new Map<string, number[]>()
      for (const rating of ratings.data ?? []) {
        const values = ratingsById.get(rating.cleaner_id) ?? []
        values.push(rating.rating); ratingsById.set(rating.cleaner_id, values)
      }
      const activeZones = new Map<string, string>()
      for (const zone of zones.data ?? []) {
        if (zone.cleaner_id && ['in_progress', 'not_started'].includes(zone.status)) activeZones.set(zone.cleaner_id, zone.zone_name)
      }
      setWorkers((profiles.data ?? []).map(profile => {
        const values = ratingsById.get(profile.id) ?? []
        return { ...profile, full_name: profile.full_name ?? profile.display_id, is_active: profile.is_active !== false,
          pending: pendingIds.has(profile.id), current_zone: activeZones.get(profile.id) ?? null,
          avg_rating: values.length ? values.reduce((sum, value) => sum + value, 0) / values.length : null }
      }))
      setError(false)
    } catch { setError(true) } finally { setLoading(false) }
  }, [user])
  useEffect(() => { if (user) queueMicrotask(() => void load()) }, [load, user])
  useEffect(() => {
    if (!user) return
    const channel = supabase.channel('supervisor-workers')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'job_zones' }, () => void load(true)).subscribe()
    return () => { void supabase.removeChannel(channel) }
  }, [user, load])
  return { workers, loading, error, load }
}
