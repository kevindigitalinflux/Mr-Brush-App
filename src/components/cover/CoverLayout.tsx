import type { ReactNode } from 'react'
import { Navigate, Outlet, useNavigate } from 'react-router-dom'
import { useApp } from '../../context/AppContext'
import { useIsDesktop } from '../../hooks/useIsDesktop'
import { SupervisorDesktopSidebar } from '../supervisor/SupervisorDesktopSidebar'
import { SupervisorNav } from '../supervisor/SupervisorNav'

/** Limits the stage 1 supervisor pages to the supervisor portal. */
export function RequireCoverSupervisor() {
  const { user } = useApp()
  if (user?.role === 'supervisor') return <Outlet />
  return <Navigate to={user?.role === 'client' ? '/client/overview' : '/cleaner/home'} replace />
}

/** Uses the same navigation and layout as the existing supervisor Absence page. */
export function CoverLayout({ title, back, actions, children }: {
  title: string; back: string; actions?: ReactNode; children: ReactNode
}) {
  const desktop = useIsDesktop()
  const navigate = useNavigate()
  return (
    <div className={desktop ? 'min-h-screen bg-[#F4F4EE]' : 'fixed inset-0 overflow-y-auto bg-[#F4F4EE]'}>
      {desktop && <SupervisorDesktopSidebar active="workers" />}
      <main className={desktop ? 'pl-60' : 'pb-20'}>
        <div className="mx-auto max-w-[480px] space-y-5 px-6 py-8 md:max-w-4xl md:space-y-6 md:px-10 md:py-10">
          <header className="flex flex-wrap items-center justify-between gap-3 md:gap-4">
            <div className="flex min-w-0 items-center gap-3 md:gap-4">
              <button type="button" aria-label={back} onClick={() => navigate('/supervisor/absence')}
                className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-[#1A1C19] transition-colors hover:bg-[#E3E3DD]">
                <svg width="20" height="20" viewBox="0 0 24 24" fill="none" aria-hidden="true">
                  <path d="M19 12H5M12 19l-7-7 7-7" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
                </svg>
              </button>
              <h1 className="font-['Poppins',sans-serif] text-[22px] font-bold leading-[1.1] tracking-[-0.3px] text-[#1A1C19] md:text-[32px]">{title}</h1>
            </div>
            {actions}
          </header>
          {children}
        </div>
      </main>
      {!desktop && <SupervisorNav active="workers" />}
    </div>
  )
}
