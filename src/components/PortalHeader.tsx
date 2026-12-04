import { useState } from 'react'
import { useApp } from '../context/AppContext'
import type { UserRole } from '../lib/auth'
import { useTranslation } from '../lib/useTranslation'
import { HeaderBell } from './HeaderBell'
import { HeaderGlobe, HeaderIconButton } from './HeaderIconButton'
import { LanguageDropdown } from './LanguageDropdown'
import { ProfileHeaderLink } from './PortalHeaderLinks'
import { SignOutConfirmButton } from './SignOutConfirmButton'
import { LanguageSheet } from './supervisor/LanguageSheet'

/** Shows the common title and actions on each portal landing page. */
export function PortalHeader({ role, desktop = false, unread, className }: {
  role: UserRole; desktop?: boolean; unread: number; className: string
}) {
  const { user, language } = useApp()
  const t = useTranslation()
  const [showLanguageSheet, setShowLanguageSheet] = useState(false)
  const now = new Date()
  const hour = now.getHours()
  const greeting = t(hour < 12 ? 'good_morning' : hour < 17 ? 'good_afternoon' : 'good_evening')
  const name = user?.name.trim().split(/\s+/, 1)[0] || t(`profile_role_${role}`)
  const date = now.toLocaleDateString(language === 'en' ? 'en-GB' : language, {
    weekday: 'long', day: 'numeric', month: 'long', year: desktop ? 'numeric' : undefined,
  })
  const useSheet = role === 'supervisor' && !desktop

  return (
    <>
      <header className={`flex items-start justify-between gap-2 ${className}`}>
        <div className="min-w-0">
          <p className={`break-words font-['Lato',sans-serif] text-[#737874] ${desktop ? 'text-lg' : 'text-sm'}`}>{greeting},</p>
          <h1 className={`break-words font-['Poppins',sans-serif] leading-[1.1] font-bold text-[#1A1C19] ${desktop ? 'text-[44px] tracking-[-1px]' : 'text-[28px] tracking-[-0.4px]'}`}>{name}</h1>
          {!desktop && role !== 'supervisor' && (
            <p className="mt-1 break-words font-['Lato',sans-serif] text-[12px] text-[#9A9A94] uppercase">{date}</p>
          )}
        </div>
        <div className={`flex shrink-0 items-center ${desktop ? 'mt-2 gap-3' : 'gap-1.5 min-[360px]:gap-2'}`}>
          {desktop && <span className="font-['Lato',sans-serif] text-[12px] font-bold tracking-[1.4px] text-[#737874] uppercase">{date}</span>}
          {useSheet ? (
            <HeaderIconButton aria-label={t('sv_language_label')} aria-expanded={showLanguageSheet}
              onClick={() => setShowLanguageSheet(true)}>
              <HeaderGlobe />
            </HeaderIconButton>
          ) : <LanguageDropdown desktop={desktop} />}
          <HeaderBell role={role} unread={unread} />
          <ProfileHeaderLink role={role} />
          {!desktop && (
            <SignOutConfirmButton header>
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"
                strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4" />
                <path d="M16 17l5-5-5-5M21 12H9" />
              </svg>
            </SignOutConfirmButton>
          )}
        </div>
      </header>
      {showLanguageSheet && <LanguageSheet onClose={() => setShowLanguageSheet(false)} />}
    </>
  )
}
