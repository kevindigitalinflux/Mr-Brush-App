import { useEffect, useState } from 'react'
import { Link, useLocation } from 'react-router-dom'
import { useApp } from '../../context/AppContext'
import { loadCoverOptions, loadCoverRequests, logCoverError, type RequestListItem } from '../../lib/cover'
import { useTranslation } from '../../lib/useTranslation'
import { CoverRequestForm } from './CoverRequestForm'
import { coverCard, coverError, coverPanel, coverPrimary, coverSecondary } from './coverStyles'

type Options = Awaited<ReturnType<typeof loadCoverOptions>>
type Mode = 'new' | 'list'

/** Adds stage 1 actions without changing the legacy absence report modal. */
export function CoverActions() {
  const t = useTranslation()
  const { user } = useApp()
  const { state: locationState } = useLocation()
  const userId = user?.role === 'supervisor' ? user.id : undefined
  const companyId = user?.company_id
  const [mode, setMode] = useState<Mode | null>(locationState?.showCoverRequests === true ? 'list' : null)
  const [state, setState] = useState<{ mode: Mode; options: Options; requests: RequestListItem[] } | null>(null)
  const [error, setError] = useState(false)
  const [retry, setRetry] = useState(0)

  useEffect(() => {
    if (!mode || !userId || !companyId) return
    let active = true
    const requests = mode === 'list' ? loadCoverRequests(companyId) : Promise.resolve([])
    Promise.all([loadCoverOptions(userId, companyId), requests]).then(([options, rows]) => {
      if (active) setState({ mode, options, requests: rows })
    }).catch((err: unknown) => {
      logCoverError('load cover request options', err)
      if (active) setError(true)
    })
    return () => { active = false }
  }, [mode, userId, companyId, retry])

  if (!userId || !companyId) return null

  function show(next: Mode | null) {
    setMode(next === mode ? null : next)
    setState(null)
    setError(false)
  }

  return (
    <section className="mb-6 space-y-3" aria-label={t('cover_requests')}>
      <div className="flex flex-wrap gap-2">
        <button type="button" className={coverPrimary} aria-expanded={mode === 'new'} onClick={() => show('new')}>{t('cover_new_request')}</button>
        <button type="button" className={coverSecondary} aria-expanded={mode === 'list'} onClick={() => show('list')}>{t('cover_requests')}</button>
        <Link className={coverSecondary} to="/supervisor/cover-pool">{t('cover_pool')}</Link>
      </div>
      {mode && (error ? <div className={`${coverPanel} space-y-3`}>
        <p role="alert" className={coverError}>{t('cover_options_error')}</p>
        <button className={coverSecondary} type="button" onClick={() => { setError(false); setRetry((value) => value + 1) }}>{t('cover_retry')}</button>
      </div> : state?.mode !== mode ? <p role="status">{t('cover_loading')}</p> : mode === 'new' ?
        <CoverRequestForm {...state.options} onClose={() => show(null)} /> :
        <RequestLinks requests={state.requests} options={state.options} />)}
    </section>
  )
}

function RequestLinks({ requests, options }: { requests: RequestListItem[]; options: Options }) {
  const t = useTranslation()
  const names = new Map(options.cleaners.map((item) => [item.id, item.full_name ?? item.display_id]))
  const facilities = new Map(options.facilities.map((item) => [item.id, item.name]))
  if (!requests.length) return <p className={coverPanel}>{t('cover_requests_empty')}</p>
  return (
    <ul className="space-y-2">
      {requests.map((item) => (
        <li key={item.id} className={coverCard}>
          <Link className="flex min-h-14 items-center gap-3 rounded-[12px] px-4 py-3 text-sm hover:bg-[#F4F4EE]"
            to={`/supervisor/absence/${item.id}`}>
            <span className="min-w-0 flex-1 break-words">
              <span className="block font-semibold">{names.get(item.absent_profile_id) ?? t('cover_absent_cleaner')} · {facilities.get(item.facility_id) ?? t('cover_facility')}</span>
              <span className="block text-[#434B4D]">{item.start_date}{item.end_date !== item.start_date && ` – ${item.end_date}`} · {t(`cover_status_${item.status}`)}</span>
            </span>
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" aria-hidden="true" className="shrink-0 text-[#434B4D]">
              <path d="m9 6 6 6-6 6" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
          </Link>
        </li>
      ))}
    </ul>
  )
}
