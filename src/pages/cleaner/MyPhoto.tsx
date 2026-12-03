import { Link, Navigate } from 'react-router-dom'
import { BottomNav } from '../../components/BottomNav'
import { DesktopSidebar } from '../../components/DesktopSidebar'
import { StaffPhotoEditor } from '../../components/StaffPhotoEditor'
import { useApp } from '../../context/AppContext'
import { useIsDesktop } from '../../hooks/useIsDesktop'
import { getRouteForRole } from '../../lib/auth'
import { useTranslation } from '../../lib/useTranslation'

/** Lets the signed-in cleaner choose, preview and share their photo. */
export function MyPhoto() {
  const { user } = useApp()
  const desktop = useIsDesktop()
  const t = useTranslation()
  if (user?.role !== 'cleaner') return <Navigate to={user ? getRouteForRole(user.role) : '/login'} replace />

  return (
    <div className={desktop ? 'min-h-screen bg-[#F4F4EE]' : 'fixed inset-0 overflow-y-auto bg-[#F4F4EE]'}>
      {desktop && <DesktopSidebar active="jobs" />}
      <main className={desktop ? 'pl-60' : 'pb-24'}>
        <div className="mx-auto max-w-[480px] space-y-5 px-6 py-8 md:max-w-2xl md:px-10 md:py-10">
          <header className="flex items-center gap-3">
            <Link to="/cleaner/home" aria-label={t('guide_back')}
              className="flex h-9 w-9 items-center justify-center rounded-full hover:bg-[#E3E3DD]">
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none" aria-hidden="true">
                <path d="M19 12H5M12 19l-7-7 7-7" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
            </Link>
            <h1 className="font-['Poppins',sans-serif] text-[26px] font-bold text-[#1A1C19]">{t('staff_my_photo')}</h1>
          </header>
          <StaffPhotoEditor key={user.id} companyId={user.company_id} profileId={user.id} name={user.name} />
        </div>
      </main>
      {!desktop && <BottomNav active="jobs" />}
    </div>
  )
}
