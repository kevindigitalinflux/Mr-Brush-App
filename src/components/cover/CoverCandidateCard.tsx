import { type Candidate } from '../../lib/cover'
import { useTranslation } from '../../lib/useTranslation'
import { coverError, coverPanel } from './coverStyles'

/** Shows the inputs to the score and the candidate's saved inclusion choice. */
export function CoverCandidateCard({ candidate, saving, disabled, failed, onChange }: {
  candidate: Candidate; saving: boolean; disabled: boolean; failed: boolean; onChange: (included: boolean) => void
}) {
  const t = useTranslation()
  const days = candidate.availability_days
  const schedule = days === null ? t('cover_not_recorded') : days.length
    ? days.map((day) => t(`cover_day_${day}`)).join(', ')
    : t('cover_no_days')
  const from = candidate.available_from?.slice(0, 5)
  const to = candidate.available_to?.slice(0, 5)
  const overnight = from && to && to < from
  const parts = [
    { key: 'rating', measure: `${candidate.rating_used}/5 · ${t(`cover_rating_${candidate.rating_source}`)}` },
    { key: 'distance', measure: candidate.distance_km === null ? t('cover_not_recorded') : `${candidate.distance_km} km` },
    { key: 'english', measure: candidate.english_level === null ? t('cover_not_recorded') : `${candidate.english_level}/5` },
  ] as const

  return (
    <li className={`${coverPanel} space-y-4`}>
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h3 className="break-words text-lg font-bold">{candidate.display_name}</h3>
          <p className="text-sm text-[#434B4D]">{t(`cover_kind_${candidate.candidate_kind}`)}</p>
          {(candidate.location_label || candidate.location_source === 'area') &&
            <p className="break-words text-sm text-[#434B4D]">
              {candidate.location_label ?? t('cover_approximate_area')}
            </p>}
        </div>
        <p className="shrink-0 rounded-[8px] bg-[#F4F4EE] px-3 py-2 text-right text-sm font-bold text-[#2F4A3D]">
          <span className="block text-xs font-normal">{t('cover_score')}</span>{candidate.score}/100
        </p>
      </div>
      <dl className="grid gap-2 sm:grid-cols-3">
        {parts.map(({ key, measure }) => (
          <div key={key} className="min-w-0 space-y-1">
            <dt className="text-sm font-semibold">{t(`cover_part_${key}`)}</dt>
            <dd className="text-sm text-[#434B4D]">
              {measure}
              <meter className="block w-full accent-[#2F4A3D]" min={0} max={1} value={candidate.score_parts[key]}
                aria-label={t(`cover_part_${key}`)} />
            </dd>
          </div>
        ))}
      </dl>
      <div className="space-y-1 text-sm">
        <p><strong>{t('cover_availability')}</strong> · {schedule}</p>
        {from && to && <p>{from} – {to}{overnight && ` · ${t('cover_overnight')}`}</p>}
        {candidate.availability_note && <p className="break-words text-[#434B4D]">{candidate.availability_note}</p>}
      </div>
      {candidate.flags.length > 0 && <ul className="flex flex-wrap gap-2">
        {candidate.flags.map((flag) => (
          <li key={flag} className="rounded-full bg-[#F4F4EE] px-2.5 py-1 text-xs font-semibold text-[#434B4D]">
            {t(`cover_flag_${flag}`)}
            {flag === 'already_on_site' && ` · ${candidate.on_site_dates.join(', ')}`}
          </li>
        ))}
      </ul>}
      <label className="flex min-h-11 items-center gap-2 border-t border-[#D5D5CF] text-sm font-semibold">
        <input type="checkbox" className="h-4 w-4 accent-[#2F4A3D]" checked={candidate.included} disabled={saving || disabled}
          aria-label={`${t('cover_include')} · ${candidate.display_name}`} onChange={(event) => onChange(event.target.checked)} />
        {t(saving ? 'cover_saving' : 'cover_include')}
      </label>
      {failed && <p role="alert" className={coverError}>{t('cover_choice_error')}</p>}
    </li>
  )
}
