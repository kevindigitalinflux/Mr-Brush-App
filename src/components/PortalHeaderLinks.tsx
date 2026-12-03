import { Link } from 'react-router-dom'
import type { UserRole } from '../lib/auth'
import { useTranslation } from '../lib/useTranslation'

const buttonClass = 'flex h-10 w-10 shrink-0 items-center justify-center rounded-full border border-[#D0CFCA] bg-white text-[#1A1C19] transition-colors hover:bg-[#F4F4EE] focus-visible:ring-2 focus-visible:ring-[#2F4A3D]'

/** Opens the signed-in person's profile from their portal header. */
export function ProfileHeaderLink({ role }: { role: UserRole }) {
  const t = useTranslation()
  return (
    <Link to={`/${role}/profile`} className={buttonClass} aria-label={t('profile_title')}>
      <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
        <circle cx="12" cy="7" r="4" />
        <path d="M5 21v-1a7 7 0 0 1 14 0v1" strokeLinecap="round" />
      </svg>
    </Link>
  )
}

/** Keeps cleaner notifications accessible alongside the other header actions. */
export function CleanerNotificationsLink() {
  const t = useTranslation()
  return (
    <Link to="/cleaner/notifications" className={buttonClass} aria-label={t('nav_notifications')}>
      <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"
        strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9" />
        <path d="M13.73 21a2 2 0 0 1-3.46 0" />
      </svg>
    </Link>
  )
}
