import { useEffect, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { CoverCandidateCard } from '../../components/cover/CoverCandidateCard'
import { CoverLayout } from '../../components/cover/CoverLayout'
import { coverError, coverPanel, coverSecondary } from '../../components/cover/coverStyles'
import { candidateKey, loadCoverRequest, logCoverError, saveCandidateChoice, type Candidate, type CoverRequestDetail } from '../../lib/cover'
import { useTranslation } from '../../lib/useTranslation'

function RequestSummary({ detail }: { detail: CoverRequestDetail }) {
  const t = useTranslation()
  const { request, facility_name, facility_station, absent_name, jobs, zones } = detail
  const jobDates = new Map(jobs.map((job) => [job.id, job.scheduled_date]))
  const dates = new Map<string, (typeof zones)[number][]>()
  for (const zone of zones) {
    const date = jobDates.get(zone.job_id)
    if (!date) continue
    const grouped = dates.get(date) ?? []
    grouped.push(zone)
    dates.set(date, grouped)
  }

  return (
    <div className="grid items-start gap-4 lg:grid-cols-2">
      <section className={`${coverPanel} space-y-2`}>
        <h2 className="break-words text-xl font-bold">{absent_name} · {facility_name}</h2>
        <p>{request.start_date}{request.end_date !== request.start_date && ` – ${request.end_date}`}</p>
        <p className="text-sm text-[#434B4D]">{t(`cover_status_${request.status}`)} · {t(`cover_reason_${request.reason_code}`)}</p>
        {request.reason_note && <p className="whitespace-pre-wrap break-words text-sm">{request.reason_note}</p>}
        <dl className="grid grid-cols-2 gap-x-3 gap-y-1 text-sm">
          <dt className="font-semibold">{t('cover_facility_station')}</dt><dd>{facility_station ?? t('cover_not_recorded')}</dd>
          <dt className="font-semibold">{t('cover_paid_hours')}</dt><dd>{request.paid_hours ?? t('cover_not_recorded')}</dd>
          <dt className="font-semibold">{t('cover_hourly_rate')}</dt><dd>{request.hourly_rate === null
            ? t('cover_not_recorded') : `£${request.hourly_rate.toFixed(2)}`}</dd>
        </dl>
      </section>
      <section className={`${coverPanel} space-y-2`}>
        <h2 className="text-lg font-bold">{t('cover_zones')}</h2>
        {dates.size === 0 ? <p className="text-sm">{t('cover_zones_empty')}</p> :
          [...dates].sort(([a], [b]) => a.localeCompare(b)).map(([date, group]) => (
            <div key={date} className="border-t border-[#D5D5CF] pt-2">
              <h3 className="text-sm font-semibold">{date}</h3>
              <ul className="list-disc space-y-1 pl-5 text-sm">
                {group.map((zone) => <li className="break-words" key={zone.id}>{zone.zone_name}</li>)}
              </ul>
            </div>
          ))}
      </section>
    </div>
  )
}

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
  const [pending, setPending] = useState<Record<string, 'saving' | 'failed'>>({})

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

  async function choose(candidate: Candidate, included: boolean) {
    const key = candidateKey(candidate)
    setPending((previous) => ({ ...previous, [key]: 'saving' }))
    try {
      await saveCandidateChoice(id, candidate, included)
      setData((current) => current && ({
        ...current, candidates: current.candidates.map((row) => candidateKey(row) === key ? { ...row, included } : row),
      }))
      setPending(({ [key]: completed, ...previous }) => {
        void completed
        return previous
      })
    } catch (err) {
      logCoverError('save cover candidate choice', err)
      setPending((previous) => ({ ...previous, [key]: 'failed' }))
    }
  }

  return (
    <CoverLayout title={t('cover_request')} back={t('cover_back')}>
      {error ? <div className={`${coverPanel} space-y-3`}>
        <p className={coverError} role="alert">{t('cover_request_error')}</p>
        <button className={coverSecondary} type="button" onClick={() => { setError(false); setRetry((value) => value + 1) }}>{t('cover_retry')}</button>
      </div> : !data ? <p role="status">{t('cover_loading')}</p> : <>
        <RequestSummary detail={data.detail} />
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
          {data.candidates.length === 0 ? <p className={coverPanel}>{t('cover_candidates_empty')}</p> :
            <ol className="grid items-start gap-3 xl:grid-cols-2">
              {data.candidates.map((candidate) => {
                const key = candidateKey(candidate)
                return <CoverCandidateCard key={key} candidate={candidate} saving={pending[key] === 'saving'}
                  failed={pending[key] === 'failed'} onChange={(included) => void choose(candidate, included)} />
              })}
            </ol>}
        </section>
      </>}
    </CoverLayout>
  )
}
