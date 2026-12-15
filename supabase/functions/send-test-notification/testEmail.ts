import type { SupabaseClient } from 'npm:@supabase/supabase-js@2.105.4'
import { renderTestEmail } from '../send-notifications/copy.ts'
import { sendNotificationEmail } from '../send-notifications/smtp.ts'

type Claim = { code: 'claimed'; email: string; language: string | null; first_name: string | null }
  | { code: 'staff_only' | 'no_contact_email' | 'please_wait' }

/** Claims one self-test allowance and sends only to the database-provided address. */
export async function deliverTestEmail(db: Pick<SupabaseClient, 'rpc'>, userId: string, password: string | undefined,
  send = sendNotificationEmail) {
  if (!password) return { status: 503, code: 'not_configured' }
  const { data, error } = await db.rpc('claim_test_email', { p_profile_id: userId })
  if (error || !data) return { status: 500, code: 'test_failed' }
  const claim = data as Claim
  if (claim.code === 'staff_only') return { status: 403, code: claim.code }
  if (claim.code === 'no_contact_email') return { status: 400, code: claim.code }
  if (claim.code === 'please_wait') return { status: 429, code: claim.code }
  if (claim.code !== 'claimed') return { status: 500, code: 'test_failed' }
  const { title, body } = renderTestEmail(claim.language, claim.first_name)
  const outcome = await send(password, claim.email, title, body, crypto.randomUUID(), true)
  return outcome === 'accepted' ? { status: 200, code: 'accepted' } : { status: 502, code: 'test_failed' }
}
