import { useEffect, useEffectEvent, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { useApp } from '../../context/AppContext'
import { useTranslation } from '../../lib/useTranslation'
import { getRouteForRole } from '../../lib/auth'
import { staffAction, signInStaff, type InviteCheck } from '../../lib/staffInvites'
import { JoinForm } from '../../components/invites/JoinForm'
import { inviteCard, invitePrimary } from '../../components/invites/styles'
import { StaffPhotoEditor } from '../../components/StaffPhotoEditor'
import { InviteLanguagePicker } from '../../components/invites/InviteLanguagePicker'
import logo from '../../assets/logo/logo.png'

export function Join() {
  const { token = '' } = useParams()
  const { setLanguage, language, setUser, user } = useApp()
  const t = useTranslation()
  const navigate = useNavigate()
  const [invite, setInvite] = useState<InviteCheck | null>()
  const [created, setCreated] = useState<{ id: string; route: string; pending?: boolean }>()
  const [copied, setCopied] = useState(false)
  const chooseLanguage = useEffectEvent((value: InviteCheck) => setLanguage(value.language))
  useEffect(() => {
    let active = true
    void staffAction<InviteCheck>({ action: 'check', token }).then(value => {
      if (active) { setInvite(value); chooseLanguage(value) }
    }).catch(() => { if (active) setInvite(null) })
    return () => { active = false }
  }, [token])

  async function success(id: string, password: string, pending: boolean) {
    if (pending) { setCreated({ id, route: "/login", pending }); return }
    let route = '/login'
    try {
      const profile = await signInStaff(id, password, language)
      setUser(profile)
      route = getRouteForRole(profile.role)
    } catch {
      // The server has already consumed the invite. Keep the ID visible for manual sign-in.
    }
    if (invite?.kind === 'reset' && route !== '/login') navigate(route, { replace: true })
    else setCreated({ id, route })
  }

  return <main className="min-h-screen bg-[#F4F4EE] px-4 py-8 text-[#1A1C19]">
    <section className={'mx-auto max-w-md ' + inviteCard}>
      <img src={logo} alt="Mr Brush & Co" className="mx-auto size-20 object-contain" />
      <InviteLanguagePicker language={language} onChange={setLanguage} />
      {created ? <>
        <h1 className="text-xl font-semibold">{t('invite_new_id')}</h1>
        <p className="text-center text-4xl font-bold">{created.id}</p>
        <button className={invitePrimary} onClick={() => void navigator.clipboard.writeText(created.id).then(() => setCopied(true)).catch(() => setCopied(false))}>{t(copied ? 'invite_copied' : 'invite_copy')}</button>
        <p>{t('invite_screenshot')}</p>
        {created.pending && <p role="status">{t('invite_pending_done')}</p>}
        {user && created.route !== '/login' && invite?.kind !== 'reset' && <StaffPhotoEditor companyId={user.company_id} profileId={user.id} name={user.name} />}
        {!created.pending && <Link className="block text-center font-bold underline" to={created.route} replace>{t(created.route === '/login' ? 'invite_signin' : 'invite_continue')}</Link>}
      </> : invite === undefined ? <p role="status">{t('invite_loading')}</p> : invite === null ? <p role="alert">{t('invite_invalid')}</p> : <>
        <h1 className="text-2xl font-semibold">{t(invite.kind === 'reset' ? 'invite_reset_title' : 'invite_join')}</h1>
        <JoinForm key={token} token={token} invite={invite} onSuccess={success} />
      </>}
    </section>
  </main>
}
