import { useId, type ReactNode } from 'react'
import { useTranslation } from '../../lib/useTranslation'
import { StaffAvatar } from '../StaffAvatar'

const avatarSize = 'size-7 text-xs'

/** Shows a cleaner's zone count and progress even when their list is closed. */
export function CleanerZoneBlock({ name, photoUrl, unassigned, done, total, expanded, onToggle, children }: {
  name: string
  photoUrl?: string
  unassigned: boolean
  done: number
  total: number
  expanded: boolean
  onToggle: () => void
  children: ReactNode
}) {
  const t = useTranslation()
  const panelId = useId()
  return (
    <section className="rounded-xl border border-[#D0CFCA] bg-white">
      <button type="button" aria-expanded={expanded} aria-controls={panelId} onClick={onToggle}
        className="flex min-h-12 w-full items-center gap-2 rounded-xl sm:gap-3 px-3 py-2.5 text-left hover:bg-[#F4F4EE] focus-visible:ring-2 focus-visible:ring-[#2F4A3D] sm:px-4">
        {unassigned
          ? <span aria-hidden="true" className={`${avatarSize} grid shrink-0 place-items-center rounded-full bg-[#E3E3DD] font-semibold text-[#434B4D]`}>−</span>
          : <StaffAvatar name={name} url={photoUrl} size={avatarSize} />}
        <span className="min-w-0 flex-1 break-words font-['Poppins',sans-serif] text-sm font-semibold text-[#1A1C19]">{name}</span>
        <span className="shrink-0 font-['Lato',sans-serif] text-xs text-[#434B4D]">
          {t('sv_zone_group_progress').replace('{done}', String(done)).replace('{total}', String(total))}
        </span>
        <svg viewBox="0 0 24 24" width="16" height="16" fill="none" aria-hidden="true"
          className={`shrink-0 text-[#434B4D] ${expanded ? 'rotate-180' : ''}`}>
          <path d="m6 9 6 6 6-6" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      </button>
      <div id={panelId} hidden={!expanded} className="border-t border-[#D0CFCA] p-3 sm:p-4">{children}</div>
    </section>
  )
}
