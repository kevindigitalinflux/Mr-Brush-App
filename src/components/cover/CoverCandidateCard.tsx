import { type Candidate } from '../../lib/cover'
import { useTranslation } from '../../lib/useTranslation'
import { CoverPersonRow } from './CoverPersonRow'

/** Shows the inputs to the score and the candidate's saved inclusion choice. */
export function CoverCandidateCard({ candidate, facilityHasStation, disabled, onChange }: {
  candidate: Candidate; facilityHasStation: boolean; disabled: boolean; onChange: (included: boolean) => void
}) {
  const t = useTranslation()
  const flags = candidate.flags.filter(flag => flag !== 'right_to_work_unchecked')
  const days = candidate.availability_days
  const schedule = days === null ? t('cover_not_recorded') : days.length
    ? days.map((day) => t(`cover_day_${day}`)).join(', ')
    : t('cover_no_days')
  const from = candidate.available_from?.slice(0, 5)
  const to = candidate.available_to?.slice(0, 5)
  const overnight = from && to && to < from
  const commuteMinutes = candidate.commute_minutes ?? null
  const hasDistance = facilityHasStation && candidate.distance_km !== null
  const travel = commuteMinutes !== null
    ? t('cover_commute_value').replace('{minutes}', String(commuteMinutes))
    : hasDistance ? t('cover_distance_value').replace('{distance}', String(candidate.distance_km))
      : t(facilityHasStation ? 'cover_flag_location_missing' : 'cover_facility_station_needed')
  const parts = [
    { key: 'rating', label: t('cover_part_rating'), known: candidate.rating_source !== 'neutral', measure: candidate.rating_source === 'neutral'
      ? t('cover_not_recorded') : `${candidate.rating_used}/5 · ${t(`cover_rating_${candidate.rating_source}`)}` },
    { key: 'distance', label: t(commuteMinutes !== null ? 'cover_part_commute' : 'cover_part_distance'),
      known: commuteMinutes !== null || hasDistance, measure: travel },
    { key: 'english', label: t('cover_part_english'), known: candidate.english_level !== null, measure: candidate.english_level === null
      ? t('cover_not_recorded') : `${candidate.english_level}/5` },
  ] as const

  return (
    <CoverPersonRow name={candidate.display_name} kind={t(`cover_kind_${candidate.candidate_kind}`)} summary={travel}
      leading={<label className="flex min-h-14 w-11 shrink-0 cursor-pointer items-center justify-center">
        <input type="checkbox" className="h-4 w-4 accent-[#2F4A3D]" checked={candidate.included} disabled={disabled}
          aria-label={`${t('cover_include')} · ${candidate.display_name}`} onChange={(event) => onChange(event.target.checked)} />
      </label>}
      score={<span className="shrink-0 rounded-[8px] bg-[#F4F4EE] px-2 py-1 text-right text-sm font-bold text-[#2F4A3D]">
        <span className="block text-xs font-normal">{t('cover_score')}</span>{candidate.score}/100
      </span>}>
      {(candidate.location_label || candidate.location_source === 'area') &&
        <p className="break-words text-sm text-[#434B4D]">{candidate.location_label ?? t('cover_approximate_area')}</p>}
      <dl className="grid gap-2 sm:grid-cols-3">
        {parts.map(({ key, label, known, measure }) => (
          <div key={key} className="min-w-0 space-y-1">
            <dt className="text-sm font-semibold">{label}</dt>
            <dd className="text-sm text-[#434B4D]">
              {measure}
              {known && <meter className="block w-full accent-[#2F4A3D]" min={0} max={1} value={candidate.score_parts[key]}
                aria-label={label} />}
            </dd>
          </div>
        ))}
      </dl>
      <div className="space-y-1 text-sm">
        <p><strong>{t('cover_availability')}</strong> · {schedule}</p>
        {from && to && <p>{from} – {to}{overnight && ` · ${t('cover_overnight')}`}</p>}
        {candidate.availability_note && <p className="break-words text-[#434B4D]">{candidate.availability_note}</p>}
      </div>
      {flags.length > 0 && <ul className="flex flex-wrap gap-2">
        {flags.map((flag) => (
          <li key={flag} className="rounded-full bg-[#F4F4EE] px-2.5 py-1 text-xs font-semibold text-[#434B4D]">
            {t(`cover_flag_${flag}`)}
            {flag === 'already_on_site' && ` · ${candidate.on_site_dates.join(', ')}`}
          </li>
        ))}
      </ul>}
    </CoverPersonRow>
  )
}
