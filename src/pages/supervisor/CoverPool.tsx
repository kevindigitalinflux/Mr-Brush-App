import { useEffect, useRef, useState } from 'react'
import { CoverContactForm } from '../../components/cover/CoverContactForm'
import { CoverLayout } from '../../components/cover/CoverLayout'
import { CoverPersonRow } from '../../components/cover/CoverPersonRow'
import { coverError, coverPanel, coverPrimary, coverSecondary } from '../../components/cover/coverStyles'
import { loadCoverContacts, loadCoverStations, logCoverError, type Contact, type Station } from '../../lib/cover'
import { useTranslation } from '../../lib/useTranslation'

type PoolData = { pool: Contact[]; workers: Contact[]; stations: Station[] }
type Editing = { contact: Contact | null; pool: boolean }

/** Lists company cover contacts and existing cleaners, with access to supervisor editing. */
export function CoverPool() {
  const t = useTranslation()
  const [data, setData] = useState<PoolData | null>(null)
  const [error, setError] = useState(false)
  const [revision, setRevision] = useState(0)
  const [pool, setPool] = useState(true)
  const [editor, setEditor] = useState<Editing | null>(null)
  const editorRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    let active = true
    Promise.all([loadCoverContacts(true), loadCoverContacts(false), loadCoverStations()]).then(([pool, workers, stations]) => {
      if (active) setData({ pool, workers, stations })
    }).catch((err: unknown) => {
      logCoverError('load cover contacts', err)
      if (active) setError(true)
    })
    return () => { active = false }
  }, [revision])

  useEffect(() => {
    if (editor) editorRef.current?.focus()
  }, [editor])

  function reload() {
    setError(false)
    setData(null)
    setRevision((previous) => previous + 1)
  }

  const contacts = data ? (pool ? data.pool : data.workers) : []
  const stations = new Map(data?.stations.map((station) => [station.id, station.name]))

  return (
    <CoverLayout title={t('cover_pool')} back={t('cover_back')}>
      <div className="flex flex-wrap gap-2">
        <button type="button" aria-pressed={pool} className={coverSecondary}
          onClick={() => { setPool(true); setEditor(null) }}>{t('cover_pool_contacts')}</button>
        <button type="button" aria-pressed={!pool} className={coverSecondary}
          onClick={() => { setPool(false); setEditor(null) }}>{t('cover_existing_cleaners')}</button>
        {pool && data && <button className={`${coverPrimary} sm:ml-auto`} type="button"
          onClick={() => setEditor({ contact: null, pool: true })}>{t('cover_add_contact')}</button>}
      </div>
      {error ? <div className={`${coverPanel} space-y-3`}>
        <p role="alert" className={coverError}>{t('cover_pool_error')}</p>
        <button className={coverSecondary} type="button" onClick={reload}>{t('cover_retry')}</button>
      </div> : !data ? <p role="status">{t('cover_loading')}</p> : <>
        {editor && <div ref={editorRef} tabIndex={-1}>
          <CoverContactForm key={editor.contact?.id ?? 'new'} {...editor} workers={data.workers} stations={data.stations}
            onClose={() => setEditor(null)} onSaved={() => { setEditor(null); reload() }} />
        </div>}
        {contacts.length === 0 ? <p className={coverPanel}>{t(pool ? 'cover_pool_empty' : 'cover_workers_empty')}</p> :
          <ul className="space-y-2">
            {contacts.map((contact) => (
              <CoverPersonRow key={contact.id} name={contact.full_name} kind={t(pool ? 'cover_kind_pool' : 'cover_kind_cleaner')}
                summary={stations.get(contact.nearest_station_id ?? '') ?? contact.area_label
                  ?? t(contact.area_latitude === null ? 'cover_flag_location_missing' : 'cover_approximate_area')}>
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <p className="text-sm text-[#434B4D]">{contact.phone_masked ?? t('cover_no_phone')}</p>
                    {!contact.active && <p className="text-sm font-semibold">{t('cover_inactive')}</p>}
                  </div>
                  <button className={coverSecondary} type="button" aria-label={`${t('cover_edit')} ${contact.full_name}`}
                    onClick={() => setEditor({ contact, pool })}>{t('cover_edit')}</button>
                </div>
              </CoverPersonRow>
            ))}
          </ul>}
      </>}
    </CoverLayout>
  )
}
