import { useId } from 'react'
import { useApp } from '../../context/AppContext'
import type { useClientTeam } from '../../hooks/useClientTeam'
import { useTranslation } from '../../lib/useTranslation'
import { StaffAvatar } from '../StaffAvatar'

/** Lists the workers shared with this client and highlights upcoming cover. */
export function AssignedStaff({ team }: { team: ReturnType<typeof useClientTeam> }) {
  const t = useTranslation()
  const { language } = useApp()
  const titleId = useId()
  const formatter = new Intl.DateTimeFormat(language === 'en' ? 'en-GB' : language, {
    weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC',
  })

  return (
    <section aria-labelledby={titleId} className="space-y-3 rounded-[12px] border border-[#D0CFCA] bg-white p-4 md:p-6">
      <h2 id={titleId} className="font-['Poppins',sans-serif] text-base font-semibold text-[#3D3B3A] md:text-[20px]">
        {t('staff_assigned_title')}
      </h2>
      {team.status === 'loading' ? (
        <div role="status" aria-label={t('loading')} className="space-y-2">
          {[1, 2].map((i) => <div key={i} className="h-14 animate-pulse rounded-[8px] bg-[#F5F4EF]" />)}
        </div>
      ) : team.status === 'error' ? (
        <p role="alert" className="text-sm text-[#BA1A1A]">{t('staff_assigned_error')}</p>
      ) : team.members.length === 0 ? (
        <p className="text-sm text-[#434B4D]">{t('staff_assigned_empty')}</p>
      ) : (
        <ul className="grid gap-2 lg:grid-cols-2">
          {team.members.map((member) => {
            const name = member.full_name || t('staff_name_unavailable')
            const starts = member.on_site_today ? t('staff_today') : member.next_shift_date
              ? t('staff_starts').replace('{date}', formatter.format(new Date(member.next_shift_date)).replace(/,/g, ''))
              : null
            return (
              <li key={member.profile_id} className="flex min-w-0 items-center gap-3 rounded-[8px] bg-[#F5F4EF] px-3 py-2">
                <StaffAvatar name={name} url={team.photos[member.profile_id]} />
                <div className="min-w-0">
                  <p className="break-words font-semibold text-[#1A1C19]">{name}</p>
                  {member.is_cover && (
                    <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-[#434B4D]">
                      <span className="rounded-full bg-[#F1DEAD] px-2 py-0.5 font-semibold text-[#5E4F23]">{t('staff_cover')}</span>
                      {starts && <span>{starts}</span>}
                    </div>
                  )}
                </div>
              </li>
            )
          })}
        </ul>
      )}
    </section>
  )
}
