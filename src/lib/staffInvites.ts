import { supabase } from './supabase'
import { parseDisplayId, type UserRole } from './auth'
import type { Language } from './i18n'

export type InviteCheck = { ok: true; kind: 'personal' | 'shared' | 'reset'; language: Language; staff_type?: string; display_id?: string }
export type InviteLink = { id: string; token: string; expires_at: string; display_id?: string; full_name?: string; language?: Language }

export async function staffAction<T>(body: Record<string, unknown>): Promise<T> {
  const { data, error } = await supabase.functions.invoke('staff-signup', { body })
  if (error || !data || data.ok === false) throw new Error('staff_request_failed')
  return data as T
}

export async function inviteRpc<T>(name: string, args: Record<string, unknown> = {}): Promise<T> {
  const { data, error } = await supabase.rpc(name, args)
  if (error) throw new Error('staff_request_failed', { cause: error.code })
  return data as T
}

export async function signInStaff(displayId: string, password: string, language: Language) {
  const parsed = parseDisplayId(displayId)
  if (!parsed) throw new Error('staff_signin_failed')
  const { data, error } = await supabase.auth.signInWithPassword({ email: parsed.email, password })
  if (error || !data.user) throw new Error('staff_signin_failed')
  const { data: profile, error: profileError } = await supabase.from('profiles')
    .select('display_id, role, full_name, company_id').eq('id', data.user.id).single()
  if (profileError || !profile) throw new Error('staff_signin_failed')
  return { id: data.user.id, display_id: profile.display_id, role: profile.role as UserRole,
    name: profile.full_name ?? profile.display_id, company_id: profile.company_id ?? '', language }
}
