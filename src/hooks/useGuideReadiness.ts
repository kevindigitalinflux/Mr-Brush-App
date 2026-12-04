import { useEffect, useState } from 'react'
import { useApp } from '../context/AppContext'
import { withNetworkTimeout } from '../lib/cleanerCache'
import { londonTodayString } from '../lib/dateRange'
import { canSaveGuide } from '../lib/guidePolicy'
import { upcomingGuideStarts, type GuideReadiness } from '../lib/guideReadiness'
import { supabase } from '../lib/supabase'

export type ReadinessResult =
  | { phase: 'loading' | 'error' }
  | { phase: 'ready'; rows: GuideReadiness[]; enabled: ReadonlySet<string> }

/** Keeps the supervisor's readiness results tied to their current account. */
export function useGuideReadiness(cleanerId?: string): ReadinessResult {
  const { user, isOnline } = useApp()
  const userId = user?.role === 'supervisor' ? user.id : null
  const [result, setResult] = useState<{ userId: string; cleanerId?: string; value: ReadinessResult }>()

  useEffect(() => {
    if (!userId || !isOnline) return
    const session = new AbortController()
    let latest: AbortController | undefined
    async function load(id: string) {
      latest?.abort()
      const request = new AbortController()
      latest = request
      try {
        const value = await withNetworkTimeout(async (signal) => {
          const { data, error } = await supabase.rpc('supervisor_guide_readiness').abortSignal(signal)
          if (error) throw new Error('Guide readiness request failed')
          const rows = (data ?? []) as GuideReadiness[]
          const enabled = new Set<string>()
          if (cleanerId) return { rows: rows.filter((row) => row.profile_id === cleanerId), enabled }

          const starts = upcomingGuideStarts(rows, londonTodayString())
          const ids = [...new Set(starts.map((row) => row.profile_id))]
          const visible = new Set<string>()
          for (let offset = 0; offset < ids.length; offset += 100) {
            const { data: profiles, error: profileError } = await supabase.from('profiles')
              .select('id, display_id, role').in('id', ids.slice(offset, offset + 100)).abortSignal(signal)
            if (profileError) throw new Error('Guide rollout lookup failed')
            for (const profile of profiles ?? []) {
              visible.add(profile.id)
              if (canSaveGuide(profile)) enabled.add(profile.id)
            }
          }
          return { rows: starts.filter((row) => visible.has(row.profile_id)), enabled }
        }, undefined, request.signal)
        if (!request.signal.aborted) setResult({ userId: id, cleanerId, value: { phase: 'ready', ...value } })
      } catch (error) {
        if (!request.signal.aborted) {
          console.warn('Could not load guide readiness.', error instanceof Error ? error.name : 'Unknown error')
          setResult({ userId: id, cleanerId, value: { phase: 'error' } })
        }
      }
    }
    void load(userId)
    window.addEventListener('focus', () => { void load(userId) }, { signal: session.signal })
    return () => { session.abort(); latest?.abort() }
  }, [cleanerId, isOnline, userId])

  if (!userId) return { phase: 'ready', rows: [], enabled: new Set() }
  if (!isOnline) return { phase: 'error' }
  return result?.userId === userId && result.cleanerId === cleanerId ? result.value : { phase: 'loading' }
}
