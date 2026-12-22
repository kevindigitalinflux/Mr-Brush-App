import { useState } from 'react'
import { useApp } from '../../context/AppContext'
import { useTranslation } from '../../lib/useTranslation'
import { parseDisplayId } from '../../lib/auth'
import { supabase } from '../../lib/supabase'
import { inviteCard, inviteField, inviteInput, invitePrimary } from './styles'
import { validPassword } from '../../../supabase/functions/staff-signup/validation'
import { useAppUpdateWork } from '../../hooks/useAppUpdateWork'

export function ChangePassword() {
  const { user } = useApp()
  const t = useTranslation()
  const [open, setOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')
  useAppUpdateWork(open)
  return <section className={inviteCard}>
    <button className="min-h-12 w-full text-left font-semibold" type="button" aria-expanded={open} onClick={() => setOpen(!open)}>{t('invite_change')}</button>
    {open && <form className="space-y-4" onSubmit={event => {
      event.preventDefault()
      const form = event.currentTarget
      const data = new FormData(form)
      const password = String(data.get('password') ?? '')
      const current = String(data.get('current') ?? '')
      const parsed = parseDisplayId(user?.display_id ?? '')
      if (!parsed || !validPassword(password, user?.name) || password !== data.get('confirm')) { setMessage('invite_password_rule'); return }
      setBusy(true); setMessage('')
      void (async () => {
        const verified = await supabase.auth.signInWithPassword({ email: parsed.email, password: current })
        if (verified.error || verified.data.user?.id !== user?.id) throw new Error('password_check_failed')
        const changed = await supabase.auth.updateUser({ password })
        if (changed.error) throw new Error('password_change_failed')
        form.reset(); setMessage('invite_changed'); setOpen(false)
      })().catch(() => setMessage('invite_error')).finally(() => setBusy(false))
    }}>
      <label className={inviteField}>{t('invite_current')}<input className={inviteInput} name="current" type="password" autoComplete="current-password" required /></label>
      <label className={inviteField}>{t('invite_password')}<input className={inviteInput} name="password" type="password" autoComplete="new-password" minLength={10} maxLength={72} required /></label>
      <label className={inviteField}>{t('invite_confirm')}<input className={inviteInput} name="confirm" type="password" autoComplete="new-password" required /></label>
      <button className={invitePrimary} disabled={busy}>{t('invite_change')}</button>
    </form>}
    {message && <p role="status">{t(message)}</p>}
  </section>
}
