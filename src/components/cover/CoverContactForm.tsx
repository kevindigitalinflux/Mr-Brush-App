import { useAppUpdateWork } from '../../hooks/useAppUpdateWork'
import { useState, type FormEvent } from 'react'
import { loadCoverContacts, logCoverError, normalizeCoverPhone, saveCoverContact, type Contact, type ContactInput, type Station } from '../../lib/cover'
import { useTranslation } from '../../lib/useTranslation'
import { AvailabilityFields } from './AvailabilityFields'
import { CoverLocationFields } from './CoverLocationFields'
import { coverError, coverField, coverFields, coverHeading, coverInput, coverPanel, coverPrimary, coverSecondary } from './coverStyles'

function contactInput(contact: Contact | null, pool: boolean): ContactInput {
  const consentDate = contact?.consent_at && new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Europe/London', year: 'numeric', month: '2-digit', day: '2-digit',
  }).format(new Date(contact.consent_at))
  return {
    profile_id: contact?.profile_id ?? null, full_name: contact?.full_name ?? '',
    phone_input: null, active: contact?.active ?? true,
    nearest_station_id: contact?.nearest_station_id ?? null, english_level: contact?.english_level ?? null,
    area_label: contact?.area_label ?? null, area_latitude: contact?.area_latitude ?? null,
    area_longitude: contact?.area_longitude ?? null,
    manual_rating: contact?.manual_rating ?? null, consent_date: consentDate || null,
    consent_source: contact?.consent_source ?? null,
    preferred_sms_language: contact?.preferred_sms_language ?? (pool ? 'es' : 'en'),
    availability_days: contact?.availability_days ?? null, available_from: contact?.available_from ?? null,
    available_to: contact?.available_to ?? null, availability_note: contact?.availability_note ?? null,
    right_to_work_checked: !!contact?.right_to_work_checked_at,
  }
}

function ScaleField({ label, value, onChange }: { label: string; value: number | null; onChange: (value: number | null) => void }) {
  const t = useTranslation()
  return (
    <label className={coverField}>{label}
      <select className={coverInput} value={value ?? ''} onChange={(event) => onChange(event.target.value ? Number(event.target.value) : null)}>
        <option value="">{t('cover_not_recorded')}</option>
        {[1, 2, 3, 4, 5].map((level) => <option key={level} value={level}>{level}</option>)}
      </select>
    </label>
  )
}

/** Edits one pool contact or one existing cleaner's cover details. */
export function CoverContactForm({ contact, pool, workers, stations, onClose, onSaved }: {
  contact: Contact | null; pool: boolean; workers: Contact[]; stations: Station[];
  onClose: () => void; onSaved: () => void;
}) {
  const t = useTranslation()
  const [value, setValue] = useState(() => contactInput(contact, pool))
  const [saving, setSaving] = useState(false)
  const [initial] = useState(value)
  useAppUpdateWork(saving || value !== initial)
  const [error, setError] = useState<'phone' | 'save' | null>(null)
  const update = (fields: Partial<ContactInput>) => setValue((previous) => ({ ...previous, ...fields }))
  const linked = pool && value.profile_id !== null

  async function save(event: FormEvent) {
    event.preventDefault()
    const phone = normalizeCoverPhone(value.phone_input)
    if (phone === undefined) { setError('phone'); return }
    setSaving(true)
    setError(null)
    try {
      // The legacy RPC needs the current check flag even when changing unrelated cover details.
      // Re-read it before saving so an open form does not revert a manager's recent check.
      const current = contact ? (await loadCoverContacts(pool)).find(row => row.id === contact.id) : null
      if (contact && !current) throw new Error('Contact no longer available')
      await saveCoverContact(pool, contact?.id ?? null, {
        ...value, phone_input: phone, right_to_work_checked: !!current?.right_to_work_checked_at,
      })
      onSaved()
    } catch (err) {
      logCoverError('save cover contact', err)
      setError('save')
    } finally {
      setSaving(false)
    }
  }

  return (
    <form className={`${coverPanel} space-y-4`} onSubmit={save}>
      <h2 className={coverHeading}>{contact ? `${t('cover_edit')} · ${contact.full_name}` : t('cover_add_contact')}</h2>
      <fieldset className="space-y-4 disabled:opacity-70" disabled={saving}>
        {pool && !contact && <label className={coverField}>{t('cover_linked_worker')}
          <select className={coverInput} value={value.profile_id ?? ''} onChange={(event) => {
            const profile = workers.find((worker) => worker.id === event.target.value)
            update({ profile_id: profile?.id ?? null, full_name: profile?.full_name ?? value.full_name, phone_input: null })
          }}>
            <option value="">{t('cover_no_account')}</option>
            {workers.map((worker) => <option key={worker.id} value={worker.id}>{worker.full_name}</option>)}
          </select>
        </label>}
        <div className={coverFields}>
          {pool && <label className={coverField}>{t('cover_name')}
            <input className={coverInput} required maxLength={120} value={value.full_name} onChange={(event) => update({ full_name: event.target.value })} />
          </label>}
          {linked ? <p className="self-end text-sm">{t('cover_linked_phone')} {contact?.phone_masked ?? ''}</p> :
            <label className={coverField}>{t('cover_phone')}
              <input className={coverInput} type="tel" autoComplete="off" value={value.phone_input ?? ''}
                placeholder={contact?.phone_masked ?? undefined} aria-invalid={error === 'phone'}
                aria-describedby={error === 'phone' ? 'cover-phone-hint cover-phone-error' : 'cover-phone-hint'}
                onChange={(event) => {
                  update({ phone_input: event.target.value || null })
                  if (error === 'phone') setError(null)
                }} />
              <span id="cover-phone-hint" className="font-normal text-[#434B4D]">{t('cover_phone_hint')}</span>
              {error === 'phone' && <span id="cover-phone-error" role="alert" className={coverError}>{t('cover_phone_invalid')}</span>}
            </label>}
          <ScaleField label={t('cover_english')} value={value.english_level} onChange={(english_level) => update({ english_level })} />
          {pool && <>
            <ScaleField label={t('cover_manual_rating')} value={value.manual_rating} onChange={(manual_rating) => update({ manual_rating })} />
            <label className={coverField}>{t('cover_consent_date')}
              <input className={coverInput} type="date" required={!!value.consent_source} value={value.consent_date ?? ''}
                onChange={(event) => update({ consent_date: event.target.value || null })} />
            </label>
            <label className={coverField}>{t('cover_consent_source')}
              <input className={coverInput} required={!!value.consent_date} maxLength={120} value={value.consent_source ?? ''}
                onChange={(event) => update({ consent_source: event.target.value || null })} />
            </label>
          </>}
        </div>
        <CoverLocationFields value={value} stations={stations} onChange={update} />
        <AvailabilityFields value={value} onChange={update} />
        <label className="flex min-h-11 items-center gap-2 text-sm">
          <input type="checkbox" checked={value.active} className="h-4 w-4 accent-[#2F4A3D]"
            onChange={(event) => update({ active: event.target.checked })} />
          {t(pool ? 'cover_active' : 'cover_available_for_cover')}
        </label>
        {error === 'save' && <p role="alert" className={coverError}>{t('cover_contact_error')}</p>}
        <div className="flex flex-wrap gap-2">
          <button className={coverPrimary} type="submit">{t(saving ? 'cover_saving' : 'cover_save')}</button>
          <button className={coverSecondary} type="button" onClick={onClose}>{t('cover_cancel')}</button>
        </div>
      </fieldset>
    </form>
  )
}
