import { createHmac, timingSafeEqual } from 'node:crypto'

/** Derives a purpose-specific webhook token from the notification secret. */
export function smsReportToken(secret: string) {
  return createHmac('sha256', secret).update('sms-delivery-report').digest('hex')
}

/** Compares the fixed-width token without exposing the expected value. */
export function validSmsReportToken(token: string | null, secret: string) {
  if (!token || !/^[0-9a-f]{64}$/.test(token)) return false
  const encoder = new TextEncoder()
  return timingSafeEqual(encoder.encode(token), encoder.encode(smsReportToken(secret)))
}
