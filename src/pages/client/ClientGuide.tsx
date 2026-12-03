import { Navigate, useNavigate } from 'react-router-dom'
import { ClientNav } from '../../components/client/ClientNav'
import { ClientSidebar } from '../../components/client/ClientSidebar'
import { GuideView } from '../../components/guide/GuideView'
import { useApp } from '../../context/AppContext'
import { getRouteForRole } from '../../lib/auth'
import { useTranslation } from '../../lib/useTranslation'

/** Shows the site guide within the client portal. */
export function ClientGuide() {
  const { user } = useApp()
  const navigate = useNavigate()
  const t = useTranslation()

  if (user?.role !== 'client') {
    return <Navigate to={user ? getRouteForRole(user.role) : '/login'} replace />
  }

  return (
    <div className="min-h-screen bg-[#F5F4EF]">
      <div className="hidden md:block"><ClientSidebar active="overview" /></div>
      <main className="md:pl-60">
        <div className="mx-auto max-w-[480px] px-6 pt-10 pb-[100px] md:max-w-[640px] md:pb-10">
          <header className="mb-7 flex items-center gap-3">
            <button type="button" onClick={() => navigate('/client/overview')} aria-label={t('guide_back_overview')}
              className="flex h-9 w-9 shrink-0 cursor-pointer items-center justify-center rounded-full transition-colors hover:bg-[#E3E3DD]">
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none" aria-hidden="true">
                <path d="M19 12H5M12 19l-7-7 7-7" stroke="#3D3B3A" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
            </button>
            <h1 className="font-['Poppins',sans-serif] text-[26px] font-bold leading-tight text-[#3D3B3A]">
              {t('guide_title')}
            </h1>
          </header>
          <GuideView />
        </div>
      </main>
      <div className="md:hidden"><ClientNav active="overview" /></div>
    </div>
  )
}
