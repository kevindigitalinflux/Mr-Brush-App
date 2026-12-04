import { useState } from 'react'
import { Link } from 'react-router-dom'
import { useProfilePhoto } from '../context/profilePhoto'
import type { UserRole } from '../lib/auth'
import { useTranslation } from '../lib/useTranslation'
import { headerIconClass } from './HeaderIconButton'

/** Opens the signed-in person's profile from their portal header. */
export function ProfileHeaderLink({ role }: { role: UserRole }) {
  const t = useTranslation()
  const { url } = useProfilePhoto()
  const [brokenUrl, setBrokenUrl] = useState<string | null>(null)
  return (
    <Link to={`/${role}/profile`} className={headerIconClass} aria-label={t('profile_title')}>
      {url && url !== brokenUrl ? (
        <img src={url} alt="" className="size-full rounded-full object-cover" onError={() => setBrokenUrl(url)} />
      ) : (
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
          <circle cx="12" cy="7" r="4" />
          <path d="M5 21v-1a7 7 0 0 1 14 0v1" strokeLinecap="round" />
        </svg>
      )}
    </Link>
  )
}
