import { withNetworkTimeout } from './cleanerCache'
import { supabase } from './supabase'

export type MyContact = {
  phone: string | null
  contact_email: string | null
  has_photo: boolean
  setup_complete: boolean
}
export type TeamSetup = MyContact & { id: string; full_name: string; push_verified: boolean }

export async function readMyContact(signal: AbortSignal) {
  return withNetworkTimeout(async (request) => {
    const { data, error } = await supabase.rpc('get_my_contact').abortSignal(request).maybeSingle()
    if (error) throw new Error('Contact check failed')
    return data as MyContact | null
  }, 3000, signal)
}

export async function saveMyContact(phone: string, email: string | null) {
  const { error } = await withNetworkTimeout(async (signal) => supabase.rpc('save_my_contact', {
    p_phone: phone, p_email: email,
  }).abortSignal(signal))
  return error ? error.code || 'failed' : undefined
}

export async function readTeamSetup(signal: AbortSignal) {
  const { data, error } = await withNetworkTimeout(async (request) =>
    supabase.rpc('supervisor_team_setup').abortSignal(request), 4000, signal)
  if (error) throw new Error('Team setup read failed')
  return (data ?? []) as TeamSetup[]
}
