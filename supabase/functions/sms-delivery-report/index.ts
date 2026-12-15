import { createClient } from 'npm:@supabase/supabase-js@2.105.4'
import { handleSmsDeliveryReport } from './handler.ts'

Deno.serve((request) => {
  const url = Deno.env.get('SUPABASE_URL')
  const key = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')
  if (!url || !key) return new Response(null, { status: request.method === 'POST' ? 401 : 405 })
  const db = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } })
  return handleSmsDeliveryReport(request, {
    async secret() {
      try {
        const { data, error } = await db.rpc('notification_secret')
        return !error && typeof data === 'string' ? data : null
      } catch {
        return null
      }
    },
    async record(report) {
      const { error } = await db.rpc('record_sms_report', report)
      if (error) throw new Error('sms_report_write_failed')
    },
  })
})
