import { BrowserRouter, Navigate, Routes, Route, useLocation } from 'react-router-dom'
import { AppProvider } from './context/AppContext'
import { useApp } from './context/AppContext'
import { ProfilePhotoProvider } from './context/ProfilePhotoProvider'
import { canSaveGuide } from './lib/guidePolicy'
import { OfflineBanner } from './components/OfflineBanner'
import { RequireAuth } from './components/RequireAuth'
import { isInstalledApp } from './lib/installApp'
import { getRouteForRole } from './lib/auth'
import { AppUpdate } from './components/AppUpdate'
import { NotificationOpenedTracker } from './components/NotificationOpenedTracker'
import { SplashScreen } from './pages/cleaner/SplashScreen'
import { LanguageSelect } from './pages/cleaner/LanguageSelect'
import { Login } from './pages/cleaner/Login'
import { Join } from './pages/invites/Join'
import { Privacy } from './pages/invites/Privacy'
import { ForgotPassword } from './pages/invites/ForgotPassword'
import { Install } from './pages/install/Install'
import { Home } from './pages/cleaner/Home'
import { ZoneList } from './pages/cleaner/ZoneList'
import { ZoneSubmission } from './pages/cleaner/ZoneSubmission'
import { ZoneSubmissionSuccess } from './pages/cleaner/ZoneSubmissionSuccess'
import { NoPhotoNote } from './pages/cleaner/NoPhotoNote'
import { ShiftCompleted } from './pages/cleaner/ShiftCompleted'
import { ShiftHistory } from './pages/cleaner/ShiftHistory'
import { ShiftDetail } from './pages/cleaner/ShiftDetail'
import { Notifications } from './pages/cleaner/Notifications'
import { Guide } from './pages/cleaner/Guide'
import { Profile } from './pages/Profile'
import { SupervisorGuide } from './pages/supervisor/Guide'
import { NotificationDetail } from './pages/cleaner/NotificationDetail'
import { CleanerPay } from './pages/cleaner/CleanerPay'
import { ZoneOfflineQueued } from './pages/cleaner/ZoneOfflineQueued'
import { Dashboard } from './pages/supervisor/Dashboard'
import { Jobs } from './pages/supervisor/Jobs'
import { Workers } from './pages/supervisor/Workers'
import { History } from './pages/supervisor/History'
import { Evidence } from './pages/supervisor/Evidence'
import { SupervisorNotifications } from './pages/supervisor/SupervisorNotifications'
import { Issues } from './pages/supervisor/Issues'
import { CleanerProfile } from './pages/supervisor/CleanerProfile'
import { Rates } from './pages/supervisor/Rates'
import { PayRecords } from './pages/supervisor/PayRecords'
import { Payslips } from './pages/supervisor/Payslips'
import { Absence } from './pages/supervisor/Absence'
import { CoverPool } from './pages/supervisor/CoverPool'
import { CoverRequest } from './pages/supervisor/CoverRequest'
import { RequireCoverSupervisor } from './components/cover/CoverLayout'
import { Overview } from './pages/client/Overview'
import { ClientGuide } from './pages/client/ClientGuide'
import { EvidenceFeed } from './pages/client/EvidenceFeed'
import { Complaints } from './pages/client/Complaints'
import { ClientHistory } from './pages/client/ClientHistory'
import { ClientNotifications } from './pages/client/ClientNotifications'
import { WeeklyReport } from './pages/client/WeeklyReport'

export default function App() {
  return (
    <AppProvider>
      <ProfilePhotoProvider>
        <BrowserRouter>
          <GlobalOfflineBanner />
          <AppUpdate />
          <NotificationOpenedTracker />
          <Routes>
            {/* Public */}
            <Route path="/" element={<AppLaunch />} />
            <Route path="/language" element={<LanguageSelect />} />
            <Route path="/login" element={<Login />} />
            <Route path="/join/:token" element={<Join />} />
            <Route path="/privacy" element={<Privacy />} />
            <Route path="/forgot-password" element={<ForgotPassword />} />
            <Route path="/install" element={<Install />} />

            {/* Protected — all portal routes require authentication */}
            <Route element={<RequireAuth />}>
              {/* Cleaner */}
              <Route path="/cleaner/home" element={<Home />} />
              <Route path="/cleaner/job/:jobId" element={<ZoneList />} />
              <Route path="/cleaner/job/:jobId/zone/:zoneId" element={<ZoneSubmission />} />
              <Route path="/cleaner/job/:jobId/zone/:zoneId/success" element={<ZoneSubmissionSuccess />} />
              <Route path="/cleaner/job/:jobId/zone/:zoneId/note" element={<NoPhotoNote />} />
              <Route path="/cleaner/job/:jobId/complete" element={<ShiftCompleted />} />
              <Route path="/cleaner/history" element={<ShiftHistory />} />
              <Route path="/cleaner/history/:shiftId" element={<ShiftDetail />} />
              <Route path="/cleaner/notifications" element={<Notifications />} />
              <Route path="/cleaner/notifications/:id" element={<NotificationDetail />} />
              <Route path="/cleaner/pay" element={<CleanerPay />} />
              <Route path="/cleaner/guide" element={<Guide />} />
              <Route path="/cleaner/profile" element={<Profile role="cleaner" />} />
              <Route path="/cleaner/offline-queued" element={<ZoneOfflineQueued />} />
              {/* Supervisor */}
              <Route path="/supervisor/dashboard" element={<Dashboard />} />
              <Route path="/supervisor/profile" element={<Profile role="supervisor" />} />
              <Route path="/supervisor/jobs" element={<Jobs />} />
              <Route path="/supervisor/workers" element={<Workers />} />
              <Route path="/supervisor/history" element={<History />} />
              <Route path="/supervisor/evidence" element={<Evidence />} />
              <Route path="/supervisor/evidence/:jobId" element={<Evidence />} />
              <Route path="/supervisor/notifications" element={<SupervisorNotifications />} />
              <Route path="/supervisor/issues" element={<Issues />} />
              <Route path="/supervisor/workers/:cleanerId" element={<CleanerProfile />} />
              <Route path="/supervisor/rates" element={<Rates />} />
              <Route path="/supervisor/pay-records" element={<PayRecords />} />
              <Route path="/supervisor/payslips" element={<Payslips />} />
              <Route path="/supervisor/absence" element={<Absence />} />
              <Route element={<RequireCoverSupervisor />}>
                <Route path="/supervisor/cover-pool" element={<CoverPool />} />
                <Route path="/supervisor/absence/:requestId" element={<CoverRequest />} />
              </Route>
              <Route path="/supervisor/guide" element={<SupervisorGuide />} />
              {/* Client */}
              <Route path="/client/overview"          element={<Overview />}            />
              <Route path="/client/profile"          element={<Profile role="client" />} />
              <Route path="/client/guide"             element={<ClientGuide />}         />
              <Route path="/client/evidence"          element={<EvidenceFeed />}        />
              <Route path="/client/complaints"        element={<Complaints />}          />
              <Route path="/client/history"           element={<ClientHistory />}       />
              <Route path="/client/notifications"     element={<ClientNotifications />} />
              <Route path="/client/home"              element={<Overview />}            />
              <Route path="/client/reports/:reportId" element={<WeeklyReport />}        />
            </Route>
          </Routes>
        </BrowserRouter>
      </ProfilePhotoProvider>
    </AppProvider>
  )
}

function GlobalOfflineBanner() {
  const { isOnline, user } = useApp()
  const { pathname } = useLocation()
  const workScreen = /^\/cleaner\/(?:home|job\/[^/]+(?:\/zone\/[^/]+)?)\/?$/.test(pathname)
  const guideScreen = /^\/cleaner\/guide\/?$/.test(pathname) && canSaveGuide(user)
  if (isOnline || guideScreen || (user?.role === 'cleaner' && workScreen)) return null
  return (
    <div className="fixed top-0 left-0 right-0 z-[200]">
      <OfflineBanner />
    </div>
  )
}

function AppLaunch() {
  const { isOnline, sessionChecked, user } = useApp()
  if (isInstalledApp() || !isOnline) {
    if (!sessionChecked) return null
    // Signed-in staff go straight to work, and offline launches never wait for the animation.
    if (user || !isOnline) return <Navigate to={user ? getRouteForRole(user.role) : '/login'} replace />
  }
  return <SplashScreen />
}
