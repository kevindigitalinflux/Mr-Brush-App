import { validSmsReportToken } from '../_shared/smsReportToken.ts'

type Report = { p_message_id: string; p_status: string; p_failure_code: number | null }
type ReportStore = { secret(): Promise<string | null>; record(report: Report): Promise<void> }

const statuses: Record<string, string> = {
  SCHEDULED: 'submitted', SENT: 'submitted', DELIVERED: 'delivered',
  UNDELIVERABLE: 'failed', UNDELIVERED: 'failed', EXPIRED: 'failed', REJECTED: 'rejected',
}

/** Accepts authenticated delivery reports and passes only the safe fields to storage. */
export async function handleSmsDeliveryReport(request: Request, store: ReportStore) {
  if (request.method !== 'POST') return new Response(null, { status: 405 })
  const token = new URL(request.url).searchParams.get('k')
  if (!token || !/^[0-9a-f]{64}$/.test(token)) return new Response(null, { status: 401 })
  const secret = await store.secret()
  if (!secret || !validSmsReportToken(token, secret)) return new Response(null, { status: 401 })

  let payload: { messageid?: unknown; status?: unknown; failurereason?: { code?: unknown } } | null
  try {
    payload = await request.json()
  } catch {
    return new Response(null, { status: 400 })
  }
  if (typeof payload?.messageid === 'string' && /^[A-Za-z0-9_-]{1,128}$/.test(payload.messageid)) {
    const state = typeof payload.status === 'string' ? payload.status.trim().toUpperCase() : ''
    const failure = payload.failurereason?.code
    try {
      await store.record({ p_message_id: payload.messageid,
        p_status: Object.hasOwn(statuses, state) ? statuses[state] : 'unknown_status',
        p_failure_code: typeof failure === 'number' && Number.isInteger(failure) && failure >= 0 && failure <= 2147483647 ? failure : null })
    } catch {
      console.warn('Could not record an SMS delivery status.')
    }
  }
  return new Response(null, { status: 200 })
}
