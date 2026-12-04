import { Link, Navigate, Outlet, useLocation } from 'react-router-dom'
import { useApp } from '../context/AppContext'
import { useTranslation } from '../lib/useTranslation'

/**
 * Layout route guard — blocks unauthenticated access to all portal routes.
 * Renders nothing while the session is still being rehydrated on page load
 * (prevents a flash-redirect before Supabase confirms the stored session).
 */
export function RequireAuth() {
  const { user, sessionChecked, isOnline } = useApp()
  const { pathname } = useLocation()
  const t = useTranslation()

  if (!sessionChecked) return null
  if (!user && !isOnline && pathname.startsWith('/cleaner/')) {
    return (
      <main className="mx-auto max-w-[480px] space-y-4 px-6 pt-24">
        <p role="status">{t('offline_no_saved_work')}</p>
        <Link to="/login" className="inline-block rounded-lg bg-[#2F4A3D] px-4 py-2 text-white">{t('sign_in')}</Link>
      </main>
    )
  }
  if (!user) return <Navigate to="/login" replace />
  return <Outlet />
}
