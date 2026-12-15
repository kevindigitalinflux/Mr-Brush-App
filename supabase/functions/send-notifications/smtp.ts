// @ts-types="npm:@types/nodemailer@8.0.2"
import nodemailer from 'npm:nodemailer@9.1.1'
import type { MailResult } from './sender.ts'

const from = 'mrbrushandco@gmail.com'

export async function sendNotificationEmail(
  password: string | undefined, to: string, subject: string, body: string, id: string, cleanerCopy = false,
): Promise<MailResult> {
  if (!password) return 'unconfigured'
  const transport = nodemailer.createTransport({
    host: 'smtp.gmail.com', port: 465, secure: true,
    auth: { user: from, pass: password },
    connectionTimeout: 8000, greetingTimeout: 8000, socketTimeout: 12000,
  })
  try {
    const result = await transport.sendMail({
      from: { name: 'Mr Brush & Co', address: from }, to, subject, text: body + '\n\nhttps://app.mrbrushandco.co.uk/' + (cleanerCopy ? '' : 'supervisor/issues'),
      messageId: '<' + id + '@mrbrushandco.co.uk>',
      disableFileAccess: true, disableUrlAccess: true,
    })
    return result.accepted.length ? 'accepted' : 'refused'
  } catch (error) {
    const response = typeof error === 'object' && error && 'responseCode' in error ? Number(error.responseCode) : 0
    if (response >= 400 && response < 500) return 'retry'
    if (response >= 500) return 'refused'
    // A lost reply to DATA may hide an accepted message. Do not retry ambiguous network failures.
    return 'unknown'
  } finally {
    transport.close()
  }
}
