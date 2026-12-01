import { useEffect, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { CoverCandidateCard } from '../../components/cover/CoverCandidateCard'
import { CoverLayout } from '../../components/cover/CoverLayout'
import { CoverRequestSummary } from '../../components/cover/CoverRequestSummary'
import { coverError, coverPanel, coverSecondary } from '../../components/cover/coverStyles'
import { candidateKey, loadCoverRequest, logCoverError, saveCandidateChoice, saveFacilityStation, type Candidate, type ExcludedPoolContact } from '../../lib/cover'
import { useTranslation } from '../../lib/useTranslation'

/** Loads the cover request by route ID so navigation resets its pending choices. */
export function CoverRequest() {
  const { requestId = '' } = useParams()
  return <RequestContent key={requestId} id={requestId} />
}

function RequestContent({ id }: { id: string }) {
  const t = useTranslation()
  const [data, setData] = useState<Awaited<ReturnType<typeof loadCoverRequest>> | null>(null)
  const [error, setError] = useState(false)
  const [retry, setRetry] = useState(0)
  const [savingSelection, setSavingSelection] = useState<{ key: string | null } | null>(null)
  const [selectionFailed, setSelectionFailed] = useState(false)
  const [savingStation, setSavingStation] = useState(false)
  const selectionBusy = savingSelection !== null
  const selectionDisabled = selectionBusy || savingStation

  useEffect(() => {
    let active = true
    loadCoverRequest(id).then((result) => {
      if (active) setData(result)
    }).catch((err: unknown) => {
      logCoverError('load cover request', err)
      if (active) setError(true)
    })
    return () => { active = false }
  }, [id, retry])

  async function choose(candidates: Candidate[], included: boolean) {
    const [first] = candidates
    if (!first || selectionDisabled) return
    setSavingSelection({ key: candidates.length === 1 ? candidateKey(first) : null })
    setSelectionFailed(false)
    try {
      for (const candidate of candidates) {
        await saveCandidateChoice(id, candidate, included)
      }
      const savedKeys = new Set(candidates.map(candidateKey))
      setData((current) => current && ({
        ...current, candidates: current.candidates.map((row) => savedKeys.has(candidateKey(row)) ? { ...row, included } : row),
      }))
    } catch (err) {
      logCoverError('save cover candidate choices', err)
      setSelectionFailed(true)
      reload()
    } finally {
      setSavingSelection(null)
    }
  }

  function reload() {
    setData(null)
    setError(false)
    setRetry((value) => value + 1)
  }

  async function changeStation(facilityId: string, stationId: string | null) {
    setSavingStation(true)
    try {
      await saveFacilityStation(facilityId, stationId)
      reload()
    } finally {
      setSavingStation(false)
    }
  }

  return (
    <CoverLayout title={t('cover_request')} back={t('cover_back')}>
      {selectionFailed && <p className={`${coverPanel} ${coverError}`} role="alert">{t('cover_choice_error')}</p>}
      {error ? <div className={`${coverPanel} space-y-3`}>
        <p className={coverError} role="alert">{t('cover_request_error')}</p>
        <button className={coverSecondary} type="button" onClick={reload}>{t('cover_retry')}</button>
      </div> : !data ? <p role="status">{t('cover_loading')}</p> : <>
        <CoverRequestSummary detail={data.detail} stations={data.stations} savingStation={savingStation}
          selectionBusy={selectionBusy} onSaveStation={changeStation} />
        <section className="space-y-4">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div className="space-y-1">
              <h2 className="text-xl font-bold">{t('cover_ranking')}</h2>
              <p className="max-w-xl text-sm text-[#434B4D]">{t('cover_ranking_help')}</p>
              <p className="text-sm font-semibold" aria-live="polite">
                {t('cover_included')} · {data.candidates.filter((candidate) => candidate.included).length}/{data.candidates.length}
              </p>
            </div>
            <Link className={coverSecondary} to="/supervisor/cover-pool">{t('cover_pool')}</Link>
          </div>
          {data.candidates.length === 0 ? <p className={coverPanel}>{t('cover_candidates_empty')}</p> : <>
            <div className="flex flex-wrap items-center gap-2">
              <button type="button" className={`${coverSecondary} disabled:opacity-50`} disabled={selectionDisabled}
                onClick={() => void choose(data.candidates, true)}>{t('cover_tick_all')}</button>
              <button type="button" className={`${coverSecondary} disabled:opacity-50`} disabled={selectionDisabled}
                onClick={() => void choose(data.candidates, false)}>{t('cover_untick_all')}</button>
              {selectionBusy && <p role="status" className="text-sm text-[#434B4D]">{t('cover_saving')}</p>}
            </div>
            <ol className="grid items-start gap-3 xl:grid-cols-2">
              {data.candidates.map((candidate) => {
                const key = candidateKey(candidate)
                return <CoverCandidateCard key={key} candidate={candidate} saving={savingSelection?.key === key}
                  disabled={selectionDisabled} onChange={(included) => void choose([candidate], included)} />
              })}
            </ol>
          </>}
        </section>
        {data.detail.excluded_pool.length > 0 && <ExcludedPool contacts={data.detail.excluded_pool} />}
      </>}
    </CoverLayout>
  )
}

function ExcludedPool({ contacts }: { contacts: ExcludedPoolContact[] }) {
  const t = useTranslation()
  return (
    <section className="space-y-3" aria-labelledby="cover-excluded">
      <h2 id="cover-excluded" className="text-xl font-bold">{t('cover_not_in_list')}</h2>
      <ul className="grid gap-3 lg:grid-cols-2">
        {contacts.map((contact) => (
          <li key={contact.pool_id} className={`${coverPanel} space-y-2`}>
            <h3 className="break-words font-semibold">{contact.display_name}</h3>
            <ul className="flex flex-wrap gap-2">
              {contact.reasons.map((reason) => (
                <li key={reason} className="rounded-full bg-[#F4F4EE] px-2.5 py-1 text-xs font-semibold text-[#434B4D]">
                  {t(`cover_excluded_${reason}`)}
                </li>
              ))}
            </ul>
          </li>
        ))}
      </ul>
    </section>
  )
}
