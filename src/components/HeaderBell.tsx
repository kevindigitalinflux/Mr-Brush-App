import { useNavigate } from 'react-router-dom'
import type { UserRole } from '../lib/auth'
import { useTranslation } from '../lib/useTranslation'
import { HeaderIconButton } from './HeaderIconButton'

/** Opens portal notifications and shows the current unread count. */
export function HeaderBell({ role, unread }: { role: UserRole; unread: number }) {
  const navigate = useNavigate()
  const t = useTranslation()
  return (
    <HeaderIconButton onClick={() => navigate(`/${role}/notifications`)}
      aria-label={unread > 0 ? t('header_unread_notifications').replace('{count}', String(unread)) : t('nav_notifications')}>
      <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"
        strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9" />
        <path d="M13.73 21a2 2 0 0 1-3.46 0" />
      </svg>
      {unread > 0 && (
        <span aria-hidden="true" className="absolute -top-1 -right-1 flex h-[18px] min-w-[18px] items-center justify-center rounded-full bg-[#BA1A1A] px-1 font-['Lato',sans-serif] text-[10px] leading-none font-bold text-white">
          {unread > 9 ? '9+' : unread}
        </span>
      )}
    </HeaderIconButton>
  )
}
