import { useState } from 'react'
import { useApp } from '../../context/AppContext'
import { withNetworkTimeout } from '../../lib/cleanerCache'
import { supabase } from '../../lib/supabase'
import { useTranslation } from '../../lib/useTranslation'
import { setupButton } from './styles'

/** Sends a test to the signed-in staff member's saved email. */
export function TestEmailButton({ disabled = false }: { disabled?: boolean }) {
  const { isOnline } = useApp()
  const t = useTranslation()
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState<string>()

  async function send() {
    if (busy || !isOnline || disabled) return
    setBusy(true)
    setMessage(undefined)
    try {
      const { data, error } = await withNetworkTimeout((signal) =>
        supabase.functions.invoke<{ code: string }>('send-test-notification', { body: { channel: 'email' }, signal }), 30_000)
      const status = (error as { context?: { status?: number } } | null)?.context?.status
      setMessage(!error && data?.code === 'accepted' ? 'setup_test_email_sent'
        : status === 429 ? 'setup_test_email_limit' : 'setup_test_email_failed')
    } catch {
      console.warn('Could not send a staff test email.')
      setMessage('setup_test_email_failed')
    } finally {
      setBusy(false)
    }
  }

  return <div className="space-y-2 border-t border-[#D0CFCA] pt-3">
    <button type="button" className={setupButton} disabled={disabled || busy || !isOnline} onClick={() => void send()}>
      {t(busy ? 'submitting' : 'setup_test_email')}
    </button>
    <p className="text-sm text-[#434B4D]">{t('setup_test_email_tip')}</p>
    {message && <p role="status" className="text-sm">{t(message)}</p>}
  </div>
}
