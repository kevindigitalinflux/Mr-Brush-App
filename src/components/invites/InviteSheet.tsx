import { useEffect, useState } from 'react'
import { useTranslation } from '../../lib/useTranslation'
import { inviteRpc, type InviteLink } from '../../lib/staffInvites'
import type { Language } from '../../lib/i18n'
import { loadCoverContacts } from '../../lib/cover'
import { InviteConfirmation } from './InviteConfirmation'
import { InviteHelp } from './InviteHelp'
import { inviteCard, inviteField, inviteInput, invitePrimary } from './styles'
const sharedInviteConfigured = Boolean(import.meta.env.VITE_TURNSTILE_SITE_KEY)
import { useAppUpdateWork } from '../../hooks/useAppUpdateWork'

export function InviteSheet({ shared, close, onCreated }: { shared: boolean; close(): void; onCreated(): void }) {
  const t = useTranslation()
  const [kind, setKind] = useState<'personal' | 'shared'>('personal')
  const [staffType, setStaffType] = useState('permanent')
  const [language, setLanguage] = useState<Language>('en')
  const [contacts, setContacts] = useState<Awaited<ReturnType<typeof loadCoverContacts>>>([])
  const [contactsLoading, setContactsLoading] = useState(true)
  const [link, setLink] = useState<InviteLink>()
  const [label, setLabel] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(false)
  useAppUpdateWork(true)
  useEffect(() => {
    let active = true
    void loadCoverContacts(true).then(rows => { if (active) setContacts(rows) }).catch(() => { if (active) setError(true) }).finally(() => { if (active) setContactsLoading(false) })
    return () => { active = false }
  }, [])
  return <section className={inviteCard} aria-label={t('invite_title')}>
    <div className="flex items-center justify-between gap-3"><h2 className="text-xl font-bold">{t('invite_title')}</h2>
      <button type="button" className="min-h-12 rounded-xl border border-[#D0CFCA] px-3 font-semibold" onClick={close}>{t('invite_close')}</button></div>
    {link ? <InviteConfirmation link={link} language={language} label={label || t(kind === 'shared' ? 'invite_shared' : 'invite_personal')} /> :
      <form className="space-y-4" onSubmit={event => {
        event.preventDefault()
        const values = new FormData(event.currentTarget)
        const who = String(values.get('label') ?? '').trim()
        setLabel(who); setBusy(true); setError(false)
        void inviteRpc<InviteLink>('supervisor_create_staff_invite', {
          p_kind: kind, p_staff_type: staffType, p_language: language, p_label: who || null,
          p_pool_id: kind === 'personal' && staffType !== 'supervisor' ? values.get('pool_id') || null : null,
          p_expires_hours: kind === 'shared' ? Number(values.get('hours')) : staffType === 'supervisor' ? 24 : 168,
          p_max_uses: kind === 'shared' ? Number(values.get('uses')) : 1,
        }).then(result => { setLink(result); onCreated() }).catch(() => setError(true)).finally(() => setBusy(false))
      }}>
        <label className={inviteField}>{t('invite_title')}<select className={inviteInput} value={kind}
          onChange={event => setKind(event.target.value === 'shared' ? 'shared' : 'personal')}>
          <option value="personal">{t('invite_personal')}</option>
          {shared && staffType !== 'supervisor' && <option value="shared" disabled={!sharedInviteConfigured}>{t('invite_shared')}</option>}
        </select></label>
        <InviteHelp key={kind} kind={kind} />
        {shared && !sharedInviteConfigured && <p className="text-sm">{t('invite_no_shared')}</p>}
        <label className={inviteField}>{t('invite_staff_type')}<select name="staff_type" className={inviteInput} value={staffType} onChange={event => { setStaffType(event.target.value); if (event.target.value === "supervisor") setKind("personal") }}>
          <option value="permanent">{t('invite_permanent')}</option><option value="replacement">{t('invite_replacement')}</option>{shared && <option value="supervisor">{t('invite_supervisor')}</option>}</select></label>
        {staffType === 'supervisor' && <p>{t('invite_pending_note')}</p>}
        <label className={inviteField}>{t('invite_language')}<select value={language} className={inviteInput}
          onChange={event => setLanguage(event.target.value as Language)}>
          <option value="en">English</option><option value="es">Español</option><option value="pt">Português</option>
        </select></label>
        <label className={inviteField}>{t('invite_label')}<input name="label" maxLength={60} className={inviteInput} /></label>
        {kind === 'personal' && staffType !== 'supervisor' && <label className={inviteField}>{t('invite_pool')}<select name="pool_id" className={inviteInput} disabled={contactsLoading}>
          <option value="">—</option>{contacts.filter(contact => !contact.profile_id).map(contact =>
            <option key={contact.id} value={contact.id!}>{contact.full_name}</option>)}
        </select>{contactsLoading ? <span role="status">{t('invite_loading')}</span> : !contacts.some(contact => !contact.profile_id) && <span className="font-normal">{t('invite_pool_empty')}</span>}</label>}
        {kind === 'shared' && <>
          <label className={inviteField}>{t('invite_expires')}<input className={inviteInput} name="hours" type="number" min={1} max={168} defaultValue={24} required /></label>
          <label className={inviteField}>{t('invite_uses')}<input className={inviteInput} name="uses" type="number" min={1} max={10} defaultValue={10} required /></label>
        </>}
        <button className={invitePrimary} disabled={busy || (kind === 'shared' && !sharedInviteConfigured)}>{t('invite_create')}</button>
      </form>}
    {error && <p role="alert" className="text-[#BA1A1A]">{t('invite_error')}</p>}
  </section>
}
