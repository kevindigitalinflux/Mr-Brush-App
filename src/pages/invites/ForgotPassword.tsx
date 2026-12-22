import { useState } from 'react'
import { Link } from 'react-router-dom'
import { useTranslation } from '../../lib/useTranslation'
import { staffAction } from '../../lib/staffInvites'
import { inviteCard, inviteField, inviteInput, invitePrimary } from '../../components/invites/styles'

export function ForgotPassword() {
  const t = useTranslation()
  const [done, setDone] = useState(false)
  const [busy, setBusy] = useState(false)
  return <main className="min-h-screen bg-[#F4F4EE] px-5 py-10"><section className={'mx-auto max-w-md ' + inviteCard}>
    <h1 className="text-2xl font-semibold">{t('invite_forgot')}</h1>
    {done ? <p role="status">{t('invite_forgot_done')}</p> : <form className="space-y-4" onSubmit={event => {
      event.preventDefault()
      const data = new FormData(event.currentTarget)
      setBusy(true)
      void staffAction({ action: 'forgot', display_id: data.get('display_id'), website: data.get('website') })
        .catch(() => undefined).finally(() => { setDone(true); setBusy(false) })
    }}>
      <label className={inviteField}>{t('user_id_label')}<input className={inviteInput} name="display_id" autoComplete="username" required maxLength={12} /></label>
      <div className="sr-only" aria-hidden="true"><input name="website" tabIndex={-1} autoComplete="off" /></div>
      <button className={invitePrimary} disabled={busy}>{t('invite_forgot_submit')}</button>
    </form>}
    <Link to="/login" className="underline">{t('sign_in')}</Link>
  </section></main>
}
