import { isAuthRetryableFetchError } from '@supabase/supabase-js'
import type { UserRole } from './auth'
import { withNetworkTimeout } from './cleanerCache'
import { cleanerCache } from './cleanerWork'
import { authStorageKey, supabase } from './supabase'

/** Reads only the owner of the existing SDK session, without duplicating its tokens. */
export function storedSessionUserId(): string | null {
  try {
    const stored = JSON.parse(localStorage.getItem(authStorageKey) ?? 'null') as {
      access_token?: string; refresh_token?: string; user?: { id?: string }
    } | null
    return stored?.access_token && stored.refresh_token ? stored.user?.id ?? null : null
  } catch {
    return null
  }
}

/** Clears the local Auth session even when the cleaner signs out offline. */
export async function signOutCleaner(scope: 'global' | 'local' = 'global') {
  if (navigator.onLine) {
    try {
      const result = await withNetworkTimeout(() => supabase.auth.signOut({ scope }))
      if (!result.error) return
    } catch {
      console.warn('Could not confirm cleaner sign-out online.')
    }
  }
  localStorage.removeItem(authStorageKey)
  await supabase.auth.signOut({ scope: 'local' })
}

async function loadLiveProfile(signal: AbortSignal) {
  const { data: { session }, error: authError } = await supabase.auth.getSession()
  if (authError && isAuthRetryableFetchError(authError)) throw authError
  if (!session?.user || authError) return null
  signal.throwIfAborted()
  const { data: profile, error, status } = await supabase.from('profiles')
    .select('display_id, role, full_name, company_id')
    .eq('id', session.user.id).abortSignal(signal).single()
  if (error && (status === 0 || status >= 500)) throw error
  if (!profile) return null
  return {
    id: session.user.id, display_id: profile.display_id as string,
    role: profile.role as UserRole, name: (profile.full_name ?? profile.display_id) as string,
    company_id: (profile.company_id ?? '') as string,
  }
}

/** Resolves the live profile, or the same cleaner's saved identity on network failure. */
export async function loadSessionProfile(signal: AbortSignal) {
  const storedId = storedSessionUserId()
  const identity = storedId ? await cleanerCache.identity(storedId).catch(() => null) : null
  if (!identity) return loadLiveProfile(signal)
  if (navigator.onLine) {
    try {
      return await withNetworkTimeout(loadLiveProfile, 4000, signal)
    } catch {
      signal.throwIfAborted()
    }
  }
  return storedSessionUserId() === identity.id ? { ...identity, role: 'cleaner' as const } : null
}
