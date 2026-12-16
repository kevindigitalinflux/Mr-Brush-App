import { smsText } from '../_shared/smsCopy.ts'
import { smsReportToken } from '../_shared/smsReportToken.ts'

export type SmsResult = { status: 'accepted'; messageId: string; segments: number }
  | { status: 'retry' | 'refused' | 'unknown' | 'unconfigured'; code?: string }

function definitelyBeforeSend(error: unknown) {
  const failure = error as { code?: string; cause?: { code?: string }; message?: string } | null
  const code = failure?.cause?.code ?? failure?.code
  return ['ENOTFOUND', 'EAI_AGAIN', 'ECONNREFUSED', 'ENETUNREACH'].some((value) => value === code)
    || /dns error|connection refused|network is unreachable/i.test(failure?.message ?? '')
}

/** Builds a short diagnostic code (HTTP status plus the provider's numeric errorCode); never stores the response body. */
async function refusalCode(response: Response) {
  let providerCode = ''
  try {
    const data: { errorCode?: unknown } | null = await response.json()
    if (typeof data?.errorCode === 'number' && Number.isInteger(data.errorCode)) providerCode = '_e' + data.errorCode
  } catch {
    // The body was not JSON; the HTTP status alone is still recorded.
  }
  return 'sms_refused_http' + response.status + providerCode
}

/** Submits one validated segment and distinguishes refusal from ambiguous delivery. */
export async function sendSmsWorks(input: { token?: string; notificationSecret: string; projectUrl: string;
  phone: string; queueId: string; content: string }, transport: typeof fetch = fetch): Promise<SmsResult> {
  const { token, notificationSecret, projectUrl, phone, queueId, content } = input
  if (!token) return { status: 'unconfigured' }
  const invalidText = smsText(content)
  if (invalidText) return { status: 'refused', code: invalidText }
  if (!/^\+44[1-9][0-9]{9}$/.test(phone)) return { status: 'refused', code: 'no_phone' }
  const tag = queueId.replaceAll('-', '')
  if (!/^[0-9a-f]{32}$/i.test(tag)) return { status: 'refused', code: 'invalid_queue_id' }
  const callback = new URL('/functions/v1/sms-delivery-report', projectUrl)
  callback.searchParams.set('k', smsReportToken(notificationSecret))
  const signal = AbortSignal.timeout(10_000)
  let response: Response
  try {
    response = await transport('https://api.thesmsworks.co.uk/v1/message/send', {
      method: 'POST', redirect: 'manual', signal,
      headers: { Authorization: token.startsWith('JWT ') ? token : 'JWT ' + token, 'Content-Type': 'application/json' },
      body: JSON.stringify({ sender: 'MrBrush', destination: phone.slice(1), content, tag, deliveryreporturl: callback.href }),
    })
  } catch (error) {
    // Fetch can also reject after a request was written, so retry only a known connection failure.
    return { status: !signal.aborted && definitelyBeforeSend(error) ? 'retry' : 'unknown' }
  }
  if (response.status >= 500) return { status: 'retry' }
  if (response.status >= 400) return { status: 'refused', code: await refusalCode(response) }
  if (!response.ok) return { status: 'unknown' }
  try {
    const data: { messageid?: unknown } | null = await response.json()
    if (typeof data?.messageid !== 'string' || !/^[A-Za-z0-9_-]{1,128}$/.test(data.messageid)) return { status: 'unknown' }
    return { status: 'accepted', messageId: data.messageid, segments: 1 }
  } catch {
    return { status: 'unknown' }
  }
}
