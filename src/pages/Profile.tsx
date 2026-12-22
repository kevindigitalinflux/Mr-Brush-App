import { ChangePassword } from '../components/invites/ChangePassword'
import { Link, Navigate } from 'react-router-dom'
import { BottomNav } from '../components/BottomNav'
import { ClientNav } from '../components/client/ClientNav'
import { ClientSidebar } from '../components/client/ClientSidebar'
import { DesktopSidebar } from '../components/DesktopSidebar'
import { GuidePhoneStatus } from '../components/guide/GuidePhoneStatus'
import { canSaveGuide } from '../lib/guidePolicy'
import { ProfileNotificationSettings } from '../components/notifications/ProfileNotificationSettings'
import { StaffPhotoEditor } from '../components/StaffPhotoEditor'
import { SupervisorDesktopSidebar } from '../components/supervisor/SupervisorDesktopSidebar'
import { SupervisorNav } from '../components/supervisor/SupervisorNav'
import { useApp } from '../context/AppContext'
import { useIsDesktop } from '../hooks/useIsDesktop'
import { getRouteForRole, type UserRole } from '../lib/auth'
import { useTranslation } from '../lib/useTranslation'

const portal = {
  cleaner: {
    home: '/cleaner/home',
    Sidebar: () => <DesktopSidebar active="jobs" />,
    Nav: () => <BottomNav active="jobs" />,
  },
  supervisor: {
    home: '/supervisor/dashboard',
    Sidebar: () => <SupervisorDesktopSidebar active="dashboard" />,
    Nav: () => <SupervisorNav active="dashboard" />,
  },
  client: {
    home: '/client/overview',
    Sidebar: () => <ClientSidebar active="overview" />,
    Nav: () => <ClientNav active="overview" />,
  },
}

/** Shows the signed-in person's identity and photo editor within their portal. */
export function Profile({ role }: { role: UserRole }) {
  const { user } = useApp()
  const desktop = useIsDesktop()
  const t = useTranslation()

  if (user?.role !== role) {
    return <Navigate to={user ? getRouteForRole(user.role) : '/login'} replace />
  }

  const { home, Sidebar, Nav } = portal[role]
  const background = role === 'client' ? 'bg-[#F5F4EF]' : 'bg-[#F4F4EE]'
  const name = user.name === user.display_id ? '' : user.name.trim()

  return (
    <div className={`min-h-screen ${background}`}>
      {role === 'client' ? <div className="hidden md:block"><Sidebar /></div> : desktop && <Sidebar />}
      <main className={role === 'client' ? 'md:pl-60' : 'lg:pl-60'}>
        <div className={`mx-auto max-w-[480px] space-y-5 px-6 pt-8 pb-24 md:pt-10 ${role === 'client' ? 'md:max-w-[640px]' : 'lg:max-w-[640px]'}`}>
          <header className="flex items-center gap-3">
            <Link to={home} aria-label={t('guide_back')}
              className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-[#1A1C19] hover:bg-[#E3E3DD] focus-visible:ring-2 focus-visible:ring-[#2F4A3D]">
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none" aria-hidden="true">
                <path d="M19 12H5M12 19l-7-7 7-7" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
            </Link>
            <h1 className="font-['Poppins',sans-serif] text-[26px] font-bold text-[#1A1C19]">{t('profile_title')}</h1>
          </header>
          <StaffPhotoEditor key={user.id} companyId={user.company_id} profileId={user.id}
            name={name} roleLabel={t(`profile_role_${role}`)} />
          {canSaveGuide(user) && <GuidePhoneStatus key={user.id} userId={user.id} />}
          <ChangePassword key={user.id} />
          {role !== 'client' && <ProfileNotificationSettings key={`settings/${user.id}`} id={user.id} />}
        </div>
      </main>
      {role === 'client' ? <div className="md:hidden"><Nav /></div> : !desktop && <Nav />}
    </div>
  )
}
