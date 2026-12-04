import { Link } from 'react-router-dom'
import { useApp } from '../../context/AppContext'
import { useGuideReadiness, type ReadinessResult } from '../../hooks/useGuideReadiness'
import { formatCalendarDate, londonTodayString } from '../../lib/dateRange'
import { canSaveGuide } from '../../lib/guidePolicy'
import type { GuideReadiness } from '../../lib/guideReadiness'
import { useTranslation } from '../../lib/useTranslation'

const cardStyle = 'rounded-[12px] border border-[#D0CFCA] bg-white p-4 sm:p-5'

function localeFor(language: string) {
  return language === 'en' ? 'en-GB' : language
}

function Status({ row, today, enabled }: { row: GuideReadiness; today: string; enabled: boolean }) {
  const t = useTranslation()
  const { language } = useApp()
  if (!enabled) return <p className="text-sm text-[#434B4D]">{t('sv_guide_readiness_disabled')}</p>
  const saved = row.guide_saved_at
  const ready = !!saved && row.up_to_date
  const urgent = row.is_starting && !saved && row.next_shift_date === today
  let message = t(saved ? 'sv_guide_readiness_stale' : 'sv_guide_readiness_missing')
  if (ready) {
    const date = new Date(saved)
    const locale = localeFor(language)
    const day = new Intl.DateTimeFormat(locale, {
      timeZone: 'Europe/London', day: 'numeric', month: 'short',
    }).format(date)
    const time = new Intl.DateTimeFormat(locale, {
      timeZone: 'Europe/London', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
    }).format(date)
    message = t('sv_guide_readiness_saved').replace('{date}', day).replace('{time}', time)
  }
  const colour = ready ? 'bg-[#2F4A3D]' : urgent ? 'bg-[#BA1A1A]' : 'bg-[#B8A77A]'
  const text = ready ? 'text-[#2F4A3D]' : urgent ? 'text-[#BA1A1A]' : 'text-[#6F613A]'
  return (
    <p className={`flex items-start gap-2 text-sm font-semibold ${text}`}>
      <span aria-hidden="true" className={`mt-[6px] size-2 shrink-0 rounded-full ${colour}`} />
      {saved && ready ? <time dateTime={saved}>{message}</time> : message}
    </p>
  )
}

function ReadinessMessage({ phase }: { phase: Exclude<ReadinessResult['phase'], 'ready'> }) {
  const t = useTranslation()
  return (
    <p role="status" className="text-sm text-[#434B4D]">
      {t(phase === 'loading' ? 'loading' : 'sv_guide_readiness_error')}
    </p>
  )
}

/** Shows the supervisor the guide readiness of upcoming starters at their sites. */
export function UpcomingGuideStarts({ className = '' }: { className?: string }) {
  const t = useTranslation()
  const { language } = useApp()
  const result = useGuideReadiness()
  const today = londonTodayString()
  const starts = result.phase === 'ready' ? [...result.rows].sort((a, b) =>
    Number(result.enabled.has(b.profile_id)) - Number(result.enabled.has(a.profile_id))) : []
  const label = t('sv_guide_readiness_dashboard')
  return (
    <section aria-label={label} className={`${cardStyle} space-y-3 ${className}`}>
      <h2 className="font-['Poppins',sans-serif] text-lg font-semibold text-[#1A1C19]">{label}</h2>
      {result.phase !== 'ready' ? <ReadinessMessage phase={result.phase} /> : starts.length === 0 ? (
        <p className="text-sm text-[#434B4D]">{t('sv_guide_readiness_no_starts')}</p>
      ) : (
        <ul className="divide-y divide-[#E3E3DD]">
          {starts.map((row) => (
            <li key={`${row.profile_id}/${row.facility_id}`} className="grid gap-1 py-3 sm:grid-cols-2 sm:gap-4">
              <div className="min-w-0">
                <Link to={`/supervisor/workers/${row.profile_id}`}
                  className="inline-flex min-h-9 items-center break-words font-semibold text-[#1A1C19] underline decoration-[#B8A77A] underline-offset-4 hover:text-[#2F4A3D] focus-visible:ring-2 focus-visible:ring-[#2F4A3D]">
                  {row.full_name || t('profile_role_cleaner')}
                </Link>
                <p className="text-sm text-[#434B4D]">
                  {row.facility_name} · <time dateTime={row.next_shift_date ?? undefined}>
                    {t('sv_guide_readiness_starts').replace('{date}', formatCalendarDate(row.next_shift_date ?? today, localeFor(language), { weekday: 'short', day: 'numeric', month: 'short' }))}
                  </time>
                </p>
              </div>
              <div className="sm:self-center"><Status row={row} today={today} enabled={result.enabled.has(row.profile_id)} /></div>
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}

/** Shows a cleaner's saved guide status at each of the supervisor's assigned sites. */
export function CleanerGuideReadiness({ cleaner }: { cleaner: { id: string; display_id: string; role: string } }) {
  const t = useTranslation()
  const result = useGuideReadiness(cleaner.id)
  const enabled = canSaveGuide(cleaner)
  const today = londonTodayString()
  const label = t('sv_guide_readiness_profile')
  const rows = result.phase === 'ready'
    ? [...result.rows].sort((a, b) => a.facility_name.localeCompare(b.facility_name))
    : []

  return (
    <section aria-label={label} className={`profile-section ${cardStyle} space-y-3`}>
      <h2 className="font-['Poppins',sans-serif] text-base font-semibold text-[#1A1C19]">{label}</h2>
      {result.phase !== 'ready' ? <ReadinessMessage phase={result.phase} /> : rows.length === 0 ? (
        <p className="text-sm text-[#434B4D]">{t('sv_guide_readiness_empty')}</p>
      ) : (
        <ul className="space-y-2">
          {rows.map((row) => (
            <li key={row.facility_id} className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
              <span className="text-sm font-semibold text-[#1A1C19]">{row.facility_name}</span>
              <Status row={row} today={today} enabled={enabled} />
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}
