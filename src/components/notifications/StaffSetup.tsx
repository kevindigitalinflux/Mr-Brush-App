import { useEffect, useState, type ReactNode } from 'react'
import { useLocation } from 'react-router-dom'
import { useApp } from '../../context/AppContext'
import { getAppUpdateWork, subscribeAppUpdateWork } from '../../lib/appUpdateWork'
import { readMyContact, type MyContact } from '../../lib/contactSettings'
import { isInstalledApp } from '../../lib/installApp'
import { londonTodayString } from '../../lib/dateRange'
import { setupPolicy } from '../../lib/notificationSetup'
import { setNotificationPromptDeferral } from '../../lib/notificationPromptStorage'
import { useTranslation } from '../../lib/useTranslation'
import { StaffPhotoEditor } from '../StaffPhotoEditor'
import { ContactForm } from './ContactForm'
import { DeviceNotifications } from './DeviceNotifications'
import { InstallHelp } from './InstallHelp'
import { NotificationHomePrompt } from './NotificationHomePrompt'
import { TestEmailButton } from './TestEmailButton'
import { setupButton, setupCard, setupTitle } from './styles'

const deferKey = (id: string) => 'mr-brush-setup-later:' + id
function deferred(id: string, today: string) {
  try {
    return localStorage.getItem(deferKey(id)) === today
  } catch {
    return false
  }
}

export function StaffSetup({ shiftToday = false, children }: { shiftToday?: boolean; children?: ReactNode }) {
  const { user } = useApp()
  return <SetupForUser key={user?.id} shiftToday={shiftToday}>{children}</SetupForUser>
}

function SetupForUser({ shiftToday, children }: { shiftToday: boolean; children?: ReactNode }) {
  const { user, isOnline } = useApp()
  const { pathname, search } = useLocation()
  const t = useTranslation()
  const [contact, setContact] = useState<MyContact | null>()
  const [hasSavedEmail, setHasSavedEmail] = useState(false)
  const [step, setStep] = useState(1)
  const [finished, setFinished] = useState(false)
  const id = user?.id
  const role = user?.role
  const home = !search && (role === 'cleaner' ? pathname === '/cleaner/home' : pathname === '/supervisor/dashboard')
  const today = londonTodayString()
  const paused = !!id && deferred(id, today)
  const eligible = !!id && home && isOnline && !paused && (role === 'cleaner' || role === 'supervisor')

  useEffect(() => {
    if (!eligible || contact !== undefined) return
    const controller = new AbortController()
    let stopWaiting: (() => void) | undefined
    void readMyContact(controller.signal).then((record) => {
      if (controller.signal.aborted) return
      const showWhenIdle = () => {
        if (getAppUpdateWork()) return
        stopWaiting?.()
        setContact(record)
      }
      stopWaiting = subscribeAppUpdateWork(showWhenIdle)
      showWhenIdle()
    }).catch(() => {
      if (!controller.signal.aborted) {
        setContact(null)
        console.warn('Could not check staff setup.')
      }
    })
    return () => { controller.abort(); stopWaiting?.() }
  }, [contact, eligible, id])

  if (eligible && !finished && contact === undefined) return null
  const policy = setupPolicy({
    role, home, online: isOnline || !!contact, checked: !!contact, complete: contact?.setup_complete ?? false,
    deferred: paused, task: false, shiftToday,
  })
  if (!user || !contact || finished || policy === 'hidden') {
    return <NotificationHomePrompt setupReady={finished || paused || contact?.setup_complete === true}>
      {children}
    </NotificationHomePrompt>
  }

  function postpone() {
    try {
      if (id) localStorage.setItem(deferKey(id), today)
    } catch {
      console.warn('Could not remember setup deferral.')
    }
    setFinished(true)
  }

  return (<>
    {!isOnline && children}
    <section hidden={!isOnline} className={setupCard} aria-labelledby="staff-setup-heading">
      <p className="text-xs font-bold text-[#434B4D]">{t('setup_step').replace('{step}', String(step))}</p>
      <h2 id="staff-setup-heading" className={setupTitle}>{t(step === 1 ? 'setup_heading' : [
        '', '', 'setup_photo', 'setup_install', 'setup_push', 'setup_test_heading',
      ][step])}</h2>
      {step === 1 && <>
        <p className="text-sm text-[#434B4D]">{t(user.role === 'cleaner' ? 'setup_cleaner_contact_explainer' : 'setup_contact_explainer')}</p>
        <ContactForm contact={contact} onSaved={(hasEmail) => { setHasSavedEmail(hasEmail); setStep(2) }} onLater={policy === 'deferrable' ? postpone : undefined} />
      </>}
      {step === 2 && <StaffPhotoEditor companyId={user.company_id} profileId={user.id} name={user.name} onSaved={() => setStep(3)} />}
      {step === 3 && <InstallHelp onInstalled={() => setStep(4)} />}
      {step >= 4 && <DeviceNotifications id={user.id} section={step === 4 ? 'permission' : 'test'} onEnabled={() => setStep(5)} />}
      {step > 1 && step < 5 && <button type="button" className={setupButton} onClick={() => {
        if (step === 4) setNotificationPromptDeferral(user.id, 'daily', Date.now())
        setStep(step + 1)
      }}>
        {t((step === 2 && contact.has_photo) || (step === 3 && isInstalledApp()) ? 'setup_continue' : 'setup_skip')}
      </button>}
      {step > 1 && hasSavedEmail && <TestEmailButton />}
      {step === 5 && <button type="button" className={setupButton} onClick={() => setFinished(true)}>{t('setup_done')}</button>}
    </section>
  </>)
}
