import { createClient } from 'npm:@supabase/supabase-js@2.105.4'
import { handleStaffRequest, type StaffAdmin } from './handler.ts'

const url = Deno.env.get('SUPABASE_URL') ?? ''
const key = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? ''
const db = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } })

const admin: StaffAdmin = {
  salt: key,
  trustedIpHeader: Deno.env.get('STAFF_IP_HEADER'),
  async failedTokenCount(ipHash) {
    const since = new Date(Date.now() - 3600000).toISOString()
    const { count, error } = await db.from('staff_signup_attempts').select('at', { count: 'exact', head: true })
      .eq('ip_hash', ipHash).eq('action', 'token_failed').gt('at', since)
    if (error || count === null) throw new Error('staff_attempt_count_failed')
    return count
  },
  log(stage) { console.error('Staff signup:', stage) },
  async rpc(name, args) {
    const { data, error } = await db.rpc(name, args)
    if (error) throw new Error('staff_rpc_failed')
    return data
  },
  async create(email, password) {
    const { data, error } = await db.auth.admin.createUser({ email, password, email_confirm: true })
    if (error || !data.user) throw new Error('staff_create_failed')
    return data.user.id
  },
  async delete(id) {
    const { error } = await db.auth.admin.deleteUser(id)
    if (error) throw new Error('staff_delete_failed')
  },
  async reset(id, password) {
    // Auth's admin password update revokes all existing sessions in the same transaction.
    const { error } = await db.auth.admin.updateUserById(id, { password })
    if (error) throw new Error('staff_reset_failed')
  },
  async verifyChallenge(token) {
    const secret = Deno.env.get('TURNSTILE_SECRET')
    if (!secret || !token || token.length > 2048) return false
    const response = await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', {
      method: 'POST', body: new URLSearchParams({ secret, response: token }),
    })
    const data = await response.json()
    return response.ok && data.success === true && data.hostname === 'app.mrbrushandco.co.uk'
  },
}
Deno.serve(request => handleStaffRequest(request, admin))
