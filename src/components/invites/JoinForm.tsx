import { useState, type FormEvent } from 'react'
import { Link } from 'react-router-dom'
import { StationPicker } from '../cover/StationPicker'
import { inviteStations } from '../../lib/inviteStations'
import { useApp } from '../../context/AppContext'
import { useTranslation } from '../../lib/useTranslation'
import { staffAction, type InviteCheck } from '../../lib/staffInvites'
import { useAppUpdateWork } from '../../hooks/useAppUpdateWork'
import { inviteField, inviteInput, invitePrimary } from './styles'
import { TurnstileCheck } from './TurnstileCheck'

export function JoinForm({ token, invite, onSuccess }: {
  token: string; invite: InviteCheck; onSuccess(id: string, password: string): Promise<void>
}) {
  const t = useTranslation()
  const { language } = useApp()
  const [station, setStation] = useState<string | null>(null)
  const [challenge, setChallenge] = useState('')
  const [widgetKey, setWidgetKey] = useState(0)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [dirty, setDirty] = useState(false)
  useAppUpdateWork(busy || dirty)
  const reset = invite.kind === 'reset'
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const values = Object.fromEntries(new FormData(event.currentTarget))
    const password = String(values.password ?? '')
    if (password !== values.confirm) { setError('invite_mismatch'); return }
    setBusy(true); setError('')
    try {
      const result = await staffAction<{ display_id?: string }>({
        action: reset ? 'reset' : 'create', token, password, website: values.website, language,
        full_name: values.full_name, phone: values.phone, contact_email: values.contact_email,
        area: values.area, station_id: station, english_level: Number(values.english_level),
        consent: values.consent === 'on', turnstile_token: challenge,
      })
      setDirty(false)
      await onSuccess(result.display_id ?? invite.display_id ?? '', password)
    } catch {
      setError('invite_invalid')
      setChallenge(''); setWidgetKey(key => key + 1)
    } finally { setBusy(false) }
  }
  return <form className="space-y-4" onSubmit={submit} onChange={() => setDirty(true)}>
    {!reset && <>
      <p className="text-sm text-[#434B4D]">{t('invite_info')}</p>
      <label className={inviteField}>{t('invite_name')}<input className={inviteInput} name="full_name" autoComplete="name" minLength={2} maxLength={80} required /></label>
      <label className={inviteField}>{t('invite_phone')}<input className={inviteInput} name="phone" type="tel" autoComplete="tel" required /></label>
      <label className={inviteField}>{t('invite_email')}<input className={inviteInput} name="contact_email" type="email" autoComplete="email" maxLength={254} /></label>
      <label className={inviteField}>{t('invite_area')}<input className={inviteInput} name="area" maxLength={80} /></label>
      <StationPicker label={t('cover_station_search')} stations={inviteStations} value={station} onChange={setStation} />
      <label className={inviteField}>{t('invite_english')}<select name="english_level" className={inviteInput}>
        {[1,2,3,4,5].map(level => <option key={level} value={level}>{t('invite_english_' + level)}</option>)}
      </select></label>
    </>}
    <label className={inviteField}>{t('invite_password')}<input className={inviteInput} name="password" type="password" autoComplete="new-password" minLength={10} maxLength={72} required /></label>
    <p className="text-sm">{t('invite_password_rule')}</p>
    <label className={inviteField}>{t('invite_confirm')}<input className={inviteInput} name="confirm" type="password" autoComplete="new-password" required /></label>
    <div className="sr-only" aria-hidden="true"><input name="website" tabIndex={-1} autoComplete="off" /></div>
    {!reset && <label className="flex items-start gap-3 text-sm"><input className="mt-1 size-5 shrink-0" name="consent" type="checkbox" required />{t('invite_consent')}</label>}
    <Link to="/privacy" target="_blank" rel="noreferrer" className="text-[#2F4A3D] underline">{t('invite_privacy')}</Link>
    {invite.kind === 'shared' && <TurnstileCheck key={widgetKey} onToken={setChallenge} />}
    {error && <p role="alert" className="text-sm text-[#BA1A1A]">{t(error)}</p>}
    <button className={invitePrimary} disabled={busy || (invite.kind === 'shared' && !challenge)}>{t(reset ? 'invite_reset_title' : 'invite_submit')}</button>
  </form>
}
