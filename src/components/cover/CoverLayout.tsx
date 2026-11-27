import type { ReactNode } from 'react'
import { Link, Navigate, Outlet } from 'react-router-dom'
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
export function CoverLayout({ title, back, children }: { title: string; back: string; children: ReactNode }) {
  const desktop = useIsDesktop()
  return (
    <div className={desktop ? 'min-h-screen bg-[#F4F4EE]' : 'fixed inset-0 overflow-y-auto bg-[#F4F4EE]'}>
      {desktop && <SupervisorDesktopSidebar active="workers" />}
      <main className={desktop ? 'pl-60' : 'pb-20'}>
        <div className="mx-auto max-w-5xl space-y-6 px-6 py-8 md:px-10 md:py-10">
          <Link className="inline-block text-sm font-bold text-[#2F4A3D] underline" to="/supervisor/absence">{back}</Link>
          <h1 className="font-['Poppins',sans-serif] text-[28px] font-bold leading-tight text-[#1A1C19] md:text-[36px]">{title}</h1>
          {children}
        </div>
      </main>
      {!desktop && <SupervisorNav active="workers" />}
    </div>
  )
}
