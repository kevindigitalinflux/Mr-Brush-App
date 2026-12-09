import { useEffect, useState } from 'react'
import { useApp } from '../../context/AppContext'
import { readTeamSetup, type TeamSetup } from '../../lib/contactSettings'
import { useTranslation } from '../../lib/useTranslation'
import { setupCard, setupTitle } from './styles'

export function TeamContactCard({ cleanerId }: { cleanerId: string }) {
  const { user, isOnline } = useApp()
  const t = useTranslation()
  const [result, setResult] = useState<{ owner: string; entry: TeamSetup | null }>()
  const owner = user?.role === 'supervisor' ? user.id : undefined
  useEffect(() => {
    if (!owner || !isOnline) return
    const controller = new AbortController()
    void readTeamSetup(controller.signal).then((team) => {
      if (!controller.signal.aborted) setResult({ owner, entry: team.find((person) => person.id === cleanerId) ?? null })
    }).catch(() => {
      if (!controller.signal.aborted) console.warn('Could not read staff setup status.')
    })
    return () => controller.abort()
  }, [cleanerId, owner, isOnline])

  const staff = owner && result?.owner === owner ? result.entry : null
  if (!staff || staff.id !== cleanerId || !isOnline) return null

  return (
    <section className={setupCard}>
      <h2 className={setupTitle}>{t('setup_contact')}</h2>
      <dl className="space-y-1 break-words text-sm">
        <div><dt className="inline font-bold">{t('setup_phone')} </dt><dd className="inline">{staff.phone ?? t('setup_not_recorded')}</dd></div>
        <div><dt className="inline font-bold">{t('setup_email')} </dt><dd className="inline">{staff.contact_email ?? t('setup_not_recorded')}</dd></div>
      </dl>
      <div className="flex flex-wrap gap-2 text-xs font-bold text-[#6F613A]">
        {!staff.setup_complete && <span className="rounded-full bg-[#F1DEAD] px-3 py-1">{t('setup_incomplete')}</span>}
        {!staff.push_verified && <span className="rounded-full bg-[#F1DEAD] px-3 py-1">{t('setup_push_off')}</span>}
      </div>
    </section>
  )
}
