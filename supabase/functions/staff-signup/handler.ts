import { isIP } from 'node:net'
import { signupFields, text, validPassword } from './validation.ts'

type Row = Record<string, unknown>
export interface StaffAdmin {
  rpc(name: string, args: Row): Promise<unknown>
  create(email: string, password: string): Promise<string>
  delete(id: string): Promise<void>
  reset(id: string, password: string): Promise<void>
  verifyChallenge(token: string): Promise<boolean>
  failedTokenCount(ipHash: string): Promise<number>
  trustedIpHeader?: string
  salt: string
  log(stage: string): void
}

const invalid = { ok: false, error: 'invalid_request' }
const done = { ok: true }
const object = (value: unknown): Row => value && typeof value === 'object' ? value as Row : {}
async function hash(value: string) {
  return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value))))
    .map(byte => byte.toString(16).padStart(2, '0')).join('')
}

async function attempt(admin: StaffAdmin, ip: string, action: string, limit: number, subject?: string, subjectLimit?: number) {
  return await admin.rpc('staff_attempt', { p_ip_hash: ip, p_action: action, p_limit: limit,
    p_subject_hash: subject ?? null, p_subject_limit: subjectLimit ?? null }) === true
}

async function create(admin: StaffAdmin, body: Row, hashValue: string, invite: Row) {
  const fields = signupFields(body, invite.staff_type)
  if (!fields || !['personal', 'shared'].includes(text(invite.kind))) return invalid
  if (invite.kind === 'shared' && !await admin.verifyChallenge(text(body.turnstile_token))) return invalid
  const reservation = object(await admin.rpc('staff_signup_reserve', { p_token_hash: hashValue }))
  if (reservation.ok !== true) return invalid
  let userId: string | undefined
  const signupId = text(reservation.signup_id)
  try {
    const displayId = text(reservation.display_id)
    userId = await admin.create(displayId.toLowerCase() + '@internal.mrbrush.app', String(body.password))
    const saved = object(await admin.rpc('staff_signup_complete', { ...fields, p_signup_id: signupId, p_user_id: userId }))
    if (saved.ok !== true) throw new Error('incomplete')
    return { display_id: displayId, pending: saved.pending === true }
  } catch {
    admin.log('signup_failed')
    if (userId) {
      try { await admin.delete(userId) } catch { admin.log('signup_delete_failed') }
    }
    try { await admin.rpc('staff_signup_release', { p_signup_id: signupId }) }
    catch { admin.log('signup_release_failed') }
    return invalid
  }
}

async function reset(admin: StaffAdmin, body: Row, hashValue: string, invite: Row) {
  if (invite.kind !== 'reset' || !validPassword(body.password)) return invalid
  const reservation = object(await admin.rpc('staff_reset_begin', { p_token_hash: hashValue }))
  if (reservation.ok !== true) return invalid
  try {
    await admin.reset(text(reservation.profile_id), String(body.password))
    return done
  } catch {
    admin.log('reset_failed')
    try { await admin.rpc('staff_reset_fail', { p_invite_id: reservation.invite_id }) }
    catch { admin.log('reset_release_failed') }
    return invalid
  }
}

export async function staffAction(admin: StaffAdmin, body: Row, address: string) {
  const action = text(body.action)
  const ip = await hash(admin.salt + ':ip:' + address)
  if (!await attempt(admin, ip, 'all', 60) || text(body.website)) return invalid
  if (action === 'forgot') {
    const displayId = text(body.display_id).toUpperCase()
    const subject = await hash(admin.salt + ':id:' + displayId)
    if (await attempt(admin, ip, 'forgot', 5, subject, 1)) {
      if (/^(C\d{4}|R\d{3}|S\d{4}|CL\d{4})$/.test(displayId)) await admin.rpc('staff_forgot_password', { p_display_id: displayId })
    }
    return done
  }
  if (!['check', 'create', 'reset'].includes(action)) return invalid
  if (await admin.failedTokenCount(ip) >= 5) return invalid
  const token = text(body.token)
  if (!/^[A-Za-z0-9]{22}$/.test(token)) return invalid
  const tokenHash = await hash(token)
  const invite = object(await admin.rpc('staff_invite_peek', { p_token_hash: tokenHash }))
  if (invite.ok !== true) {
    await attempt(admin, ip, 'token_failed', 5)
    return invalid
  }
  if (action === 'check') return { ok: true, kind: invite.kind, language: invite.language,
    ...(invite.kind === 'reset' ? { display_id: invite.display_id } : { staff_type: invite.staff_type }) }
  return action === 'create' ? create(admin, body, tokenHash, invite) : reset(admin, body, tokenHash, invite)
}

const origin = 'https://app.mrbrushandco.co.uk'
export async function handleStaffRequest(request: Request, admin: StaffAdmin) {
  const cors = { 'Access-Control-Allow-Origin': origin, 'Access-Control-Allow-Headers': 'authorization, apikey, content-type, x-client-info',
    'Access-Control-Allow-Methods': 'POST, OPTIONS', 'Cache-Control': 'no-store', 'Vary': 'Origin' }
  const reply = (data: Row, status = 200) => Response.json(data, { status, headers: cors })
  if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors })
  if (request.method !== 'POST') return reply(invalid, 400)
  const started = Date.now()
  let forgot = false
  try {
    const raw = await request.text()
    if (raw.length > 8192) return reply(invalid, 400)
    const body = object(JSON.parse(raw))
    forgot = body.action === 'forgot'
    const candidates = ['cf-connecting-ip', 'x-real-ip', 'x-forwarded-for']
    if (!admin.trustedIpHeader) {
      for (const name of candidates) admin.log('ip header present: ' + (request.headers.has(name) ? 'yes' : 'no') + ' ' + name)
    }
    const ip = candidates.includes(admin.trustedIpHeader ?? '')
      ? request.headers.get(admin.trustedIpHeader!)?.trim() : undefined
    if (!ip || !isIP(ip)) {
      admin.log('client_ip_unavailable')
      if (forgot) throw new Error('client_ip_unavailable')
      return reply(invalid, 400)
    }
    const result = await staffAction(admin, body, ip)
    if (forgot) {
      await new Promise(resolve => setTimeout(resolve, Math.max(0, 800 - (Date.now() - started))))
      return reply(done)
    }
    return reply(result, object(result).ok === false ? 400 : 200)
  } catch {
    admin.log('request_failed')
    if (forgot) {
      await new Promise(resolve => setTimeout(resolve, Math.max(0, 800 - (Date.now() - started))))
      return reply(done)
    }
    return reply(invalid, 400)
  }
}
