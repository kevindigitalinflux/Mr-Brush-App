import { useState, type FormEvent } from 'react'
import { useApp } from '../../context/AppContext'
import { useAppUpdateWork } from '../../hooks/useAppUpdateWork'
import { saveMyContact, type MyContact } from '../../lib/contactSettings'
import { normalizeContactEmail, normalizeContactPhone } from '../../lib/notificationSetup'
import { useTranslation } from '../../lib/useTranslation'
import { TestEmailButton } from './TestEmailButton'
import { setupButton, setupPrimary } from './styles'

const field = 'mt-1 min-h-[52px] w-full rounded-lg border border-[#D0CFCA] px-3 text-base text-[#1A1C19] focus-visible:outline-[#2F4A3D]'

export function ContactForm({ contact, onSaved, onLater }: {
  contact: MyContact; onSaved?: (hasEmail: boolean) => void; onLater?: () => void
}) {
  const t = useTranslation()
  const optionalEmail = useApp().user?.role === 'cleaner'
  const [phone, setPhone] = useState(contact.phone ?? '')
  const [email, setEmail] = useState(contact.contact_email ?? '')
  const [baseline, setBaseline] = useState({ phone, email })
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState<string>()
  const [saved, setSaved] = useState(false)
  useAppUpdateWork(busy || phone !== baseline.phone || email !== baseline.email)

  async function submit(event: FormEvent) {
    event.preventDefault()
    if (busy) return
    const number = normalizeContactPhone(phone)
    const address = normalizeContactEmail(email)
    setSaved(false)
    if (!number || (!address && (!optionalEmail || email.trim() !== ''))) {
      setMessage(number ? 'setup_email_error' : 'setup_phone_error')
      return
    }
    setBusy(true)
    setMessage(undefined)
    try {
      const code = await saveMyContact(number, address)
      if (code) {
        setMessage(code === 'MB001' ? 'setup_phone_error' : code === 'MB002' ? 'setup_email_error' : 'setup_save_error')
        console.warn('Could not save staff contact settings.')
        return
      }
      setPhone(number)
      setEmail(address ?? '')
      setBaseline({ phone: number, email: address ?? '' })
      setSaved(true)
      onSaved?.(!!address)
    } catch {
      setMessage('setup_save_error')
      console.warn('Could not save staff contact settings.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <form className="space-y-3" onSubmit={(event) => void submit(event)} noValidate>
      <label className="block text-sm font-bold">{t('setup_phone')}
        <input className={field} type="tel" autoComplete="tel" value={phone} maxLength={48} required
          disabled={busy} onChange={(event) => { setPhone(event.target.value); setSaved(false) }} />
      </label>
      <label className="block text-sm font-bold">{t('setup_email')}
        <input className={field} type="email" autoComplete="email" value={email} maxLength={254} required={!optionalEmail} aria-describedby={optionalEmail ? 'contact-email-hint' : undefined}
          disabled={busy} onChange={(event) => { setEmail(event.target.value); setSaved(false) }} />
      </label>
      {optionalEmail && <p id="contact-email-hint" className="text-sm text-[#434B4D]">{t('setup_cleaner_email_optional')}</p>}
      {message && <p role="alert" className="text-sm text-[#BA1A1A]">{t(message)}</p>}
      {saved && <p role="status" className="text-sm text-[#2F4A3D]">{t('setup_saved')}</p>}
      <div className="flex flex-wrap gap-2">
        <button type="submit" className={setupPrimary} disabled={busy}>
          {t(busy ? 'submitting' : onSaved ? 'setup_continue' : 'setup_save')}
        </button>
        {onLater && <button type="button" className={setupButton} disabled={busy} onClick={onLater}>{t('setup_later')}</button>}
      </div>
      {baseline.email && <TestEmailButton key={baseline.email} disabled={busy} />}
    </form>
  )
}
