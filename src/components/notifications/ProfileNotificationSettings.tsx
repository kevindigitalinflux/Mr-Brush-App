import { useEffect, useState } from 'react'
import { useApp } from '../../context/AppContext'
import { readMyContact, type MyContact } from '../../lib/contactSettings'
import { useTranslation } from '../../lib/useTranslation'
import { ContactForm } from './ContactForm'
import { DeviceNotifications } from './DeviceNotifications'
import { InstallHelp } from './InstallHelp'
import { NotificationQueueHealth } from './NotificationQueueHealth'
import { setupButton, setupCard, setupTitle } from './styles'

export function ProfileNotificationSettings({ id }: { id: string }) {
  const { isOnline, user } = useApp()
  const t = useTranslation()
  const [contact, setContact] = useState<MyContact | null>()
  const [retry, setRetry] = useState(0)

  useEffect(() => {
    if (!isOnline) return
    const controller = new AbortController()
    void readMyContact(controller.signal).then((record) => {
      if (!controller.signal.aborted) setContact(record)
    }).catch(() => {
      if (!controller.signal.aborted) {
        setContact(null)
        console.warn('Could not load staff contact settings.')
      }
    })
    return () => controller.abort()
  }, [id, isOnline, retry])

  return (
    <>
      <section className={setupCard}>
        <h2 className={setupTitle}>{t('setup_contact')}</h2>
        {!isOnline ? <p className="text-sm">{t('setup_contact_online')}</p> : contact ? <ContactForm contact={contact} />
          : contact === undefined ? <p role="status">{t('loading')}</p> : <>
            <p role="alert">{t('setup_contact_load_error')}</p>
            <button type="button" className={setupButton} onClick={() => { setContact(undefined); setRetry(retry + 1) }}>{t('retry')}</button>
          </>}
      </section>
      <section className={setupCard}>
        <h2 className={setupTitle}>{t('setup_push')}</h2>
        <DeviceNotifications id={id} />
      </section>
      {user?.role === 'supervisor' && <NotificationQueueHealth key={id} id={id} />}
      <section className={setupCard}>
        <h2 className={setupTitle}>{t('setup_install')}</h2>
        <InstallHelp />
      </section>
    </>
  )
}
