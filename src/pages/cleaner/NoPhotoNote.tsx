import { useRef, useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { useApp } from '../../context/AppContext'
import { useTranslation } from '../../lib/useTranslation'
import { gsap, useGSAP } from '../../lib/gsap'
import { DesktopSidebar } from '../../components/DesktopSidebar'
import { useIsDesktop } from '../../hooks/useIsDesktop'
import { useAppUpdateWork } from '../../hooks/useAppUpdateWork'
import { holdAppUpdate } from '../../lib/appUpdateWork'
import { retryQueuedPhotosOnRecovery, useCleanerJob, useQueuedZones } from '../../hooks/useCleanerWork'
import { SavedWorkNotice } from '../../components/cleaner/SavedWorkNotice'
import { enqueueOfflineSubmission } from '../../lib/offlineQueue'
import { noPhotoPayload } from '../../lib/noPhotoPayload'
import { postNoPhotoReport } from '../../lib/postNoPhotoReport'

const MIN_CHARS = 20

// ─── Icons ───────────────────────────────────────────────────────────────────

function BackIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path d="M19 12H5M5 12l7-7M5 12l7 7" stroke="#1A1C19" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  )
}

function WarningIcon() {
  return (
    <svg width="22" height="22" viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z" stroke="#6F613A" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M12 9v4M12 17h.01" stroke="#6F613A" strokeWidth="2" strokeLinecap="round" />
    </svg>
  )
}

function InfoHintIcon() {
  return (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <circle cx="12" cy="12" r="10" stroke="#434844" strokeWidth="1.5" />
      <path d="M12 8v4M12 16h.01" stroke="#434844" strokeWidth="2" strokeLinecap="round" />
    </svg>
  )
}

function SendIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path d="M22 2L11 13M22 2l-7 20-4-9-9-4 20-7z" stroke="#F8F8F2" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  )
}

// ─── Shared logic ─────────────────────────────────────────────────────────────

function useNoPhotoState(jobId: string | undefined, zoneId: string | undefined) {
  const navigate = useNavigate()
  const { user, isOnline, completedZones, markZoneComplete, retryOfflineQueue } = useApp()
  const { job, source } = useCleanerJob(jobId)
  const queued = useQueuedZones(jobId)
  const zone = job?.zones.find((entry) => entry.id === zoneId)
  const [reason, setReason] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [submitError, setSubmitError] = useState(false)
  useAppUpdateWork(reason.length > 0, submitting)
  const inFlight = useRef(false)

  const charCount = reason.trim().length
  const isValid = charCount >= MIN_CHARS
  const isQueued = !!zoneId && queued?.has(zoneId)
  const isDone = !!zone && (['completed', 'flagged_no_photo'].includes(zone.status) || completedZones.has(zone.id))
  const canReport = !!(user && zone && queued && !isQueued && !isDone)

  async function handleSubmit() {
    if (!isValid || !canReport || !user || !jobId || !zoneId || inFlight.current) return
    inFlight.current = true
    setSubmitting(true)
    setSubmitError(false)
    const payload = noPhotoPayload({
      cleaner_id: user.id, company_id: user.company_id, job_id: jobId, zone_id: zoneId,
      note: reason, timestamp: new Date().toISOString(),
    })
    const releaseUpdate = holdAppUpdate(true)
    try {
      if (!isOnline || !navigator.onLine || source === 'saved') {
        const weakSignal = isOnline && navigator.onLine
        await enqueueOfflineSubmission({
          id: `${Date.now()}-${Math.random().toString(36).slice(2)}`,
          cleanerId: user.id, companyId: user.company_id, jobId, zoneId,
          photos: [], note: payload.note, timestamp: payload.timestamp,
        })
        if (weakSignal) retryQueuedPhotosOnRecovery(user.id)
        const params = new URLSearchParams({ jobId, zoneId, noPhoto: '1' })
        if (weakSignal) params.set('waitForConnection', '1')
        navigate(`/cleaner/offline-queued?${params}`, { replace: true })
        if (!weakSignal && navigator.onLine) retryOfflineQueue()
        return
      }
      await postNoPhotoReport(payload)
      markZoneComplete(zoneId, true)
      navigate(`/cleaner/job/${jobId}/zone/${zoneId}/success?noPhoto=1`, { replace: true })
    } catch (error) {
      console.error('No-photo report failed:', error)
      setSubmitError(true)
      setSubmitting(false)
      inFlight.current = false
    } finally {
      releaseUpdate()
    }
  }

  return { navigate, reason, setReason, submitting, submitError, zone, source, canReport,
    isQueued, isDone, loading: source === 'loading' || (!!zone && !queued), charCount, isValid, handleSubmit }
}

// ─── Shared form ──────────────────────────────────────────────────────────────

function NoPhotoForm({ state, idSuffix }: { state: ReturnType<typeof useNoPhotoState>; idSuffix: string }) {
  const { reason, setReason, submitting, submitError, charCount, isValid, handleSubmit } = state
  const t = useTranslation()
  return (
    <>
      <div className="flex flex-col gap-2 pt-4">
        <label htmlFor={`noPhotoReason-${idSuffix}`}
          className="font-['Poppins',sans-serif] font-semibold text-2xl text-[#1A1C19]">
          {t('reason_for_no_photo')}
        </label>
        <textarea
          data-update-quiet-input
          id={`noPhotoReason-${idSuffix}`}
          value={reason}
          disabled={submitting}
          onChange={(e) => setReason(e.target.value)}
          rows={5}
          placeholder={t('explain_no_photo')}
          className="w-full border border-[#737874] rounded-[6px] px-4 py-4 font-['Lato',sans-serif] text-base text-[#434844] placeholder:text-[#9E9E9E] outline-none focus:border-[#B8A77A] shadow-sm resize-none transition-colors"
        />
        <div className="flex items-center justify-between pl-1 pt-1">
          <div className="flex items-center gap-1 opacity-80">
            <InfoHintIcon />
            <span className="font-['Lato',sans-serif] font-bold text-[14px] tracking-[0.7px] text-[#434844]">
              {t('no_photo_reason')} ({MIN_CHARS})
            </span>
          </div>
          <span className={['font-["Lato",sans-serif] text-[14px] font-bold', isValid ? 'text-[#2F4A3D]' : 'text-[#9E9E9E]'].join(' ')}>
            {charCount}/{MIN_CHARS}
          </span>
        </div>
      </div>

      {submitError && (
        <p role="alert" className="rounded-[10px] border border-[#BA1A1A]/20 bg-[#FDECEA] px-4 py-3 text-sm font-bold text-[#BA1A1A]">
          {t('no_photo_send_failed')}
        </p>
      )}
      <button
        type="button"
        onClick={handleSubmit}
        disabled={!isValid || submitting}
        className={[
          'w-full py-4 rounded-[12px] font-["Poppins",sans-serif] font-semibold text-base text-[#F8F8F2] flex items-center justify-center gap-2 shadow-sm transition-colors',
          isValid && !submitting ? 'bg-[#B8A77A] cursor-pointer hover:bg-[#a8976a]' : 'bg-[#B8A77A] opacity-50 cursor-not-allowed',
        ].join(' ')}
      >
        {submitting ? t('submitting') : submitError ? t('retry') : t('submit_without_photo')}
        {!submitting && <SendIcon />}
      </button>
    </>
  )
}

// ─── Desktop layout ───────────────────────────────────────────────────────────

function DesktopNoPhotoNote({ state }: { state: ReturnType<typeof useNoPhotoState> }) {
  const { navigate, zone } = state
  const t = useTranslation()
  const containerRef = useRef<HTMLDivElement>(null)

  useGSAP(() => {
    gsap.timeline({ defaults: { ease: 'power2.out' } })
      .from('.dnpn-header',  { opacity: 0, x: -16, duration: 0.35 })
      .from('.dnpn-warning', { opacity: 0, y: 14, duration: 0.4 }, '-=0.15')
      .from('.dnpn-image',   { opacity: 0, y: 12, duration: 0.35 }, '-=0.2')
      .from('.dnpn-form',    { opacity: 0, y: 12, duration: 0.35 }, '-=0.2')
  }, { scope: containerRef })

  return (
    <div className="min-h-screen bg-[#FAFAF4]">
      <DesktopSidebar active="jobs" />
      <main className="pl-60">
        <div ref={containerRef} className="max-w-2xl mx-auto px-8 py-8 flex flex-col gap-6 pb-12">

          <div className="dnpn-header flex items-center gap-4">
            <button onClick={() => navigate(-1)} aria-label="Go back"
              className="p-2 rounded-full hover:bg-[#E3E3DD] transition-colors cursor-pointer shrink-0">
              <BackIcon />
            </button>
            <h1 className="font-['Poppins',sans-serif] font-semibold text-[32px] tracking-[-0.5px] text-[#1A1C19]">
              {zone?.name} — {t('no_photo_label')}
            </h1>
          </div>

          <div className="dnpn-warning bg-[#F1DEAD] border border-[#D7C596]/30 rounded-[8px] shadow-sm p-[17px] flex items-start gap-2">
            <div className="shrink-0 mt-0.5"><WarningIcon /></div>
            <p className="font-['Lato',sans-serif] text-base text-[#6F613A] leading-[1.6]">
              {t('no_photo_warning_body')}
            </p>
          </div>

          <div className="dnpn-image bg-[#F4F4EE] border border-[#C3C8C2] rounded-[12px] overflow-hidden shadow-sm relative h-[181px] flex items-end">
            <div className="absolute inset-0 bg-gradient-to-t from-black/60 to-transparent" />
            <div className="relative z-10 flex items-center gap-2 p-4">
              <svg width="21" height="21" viewBox="0 0 24 24" fill="none" aria-hidden="true">
                <rect x="3" y="3" width="18" height="18" rx="2" stroke="white" strokeWidth="1.5" />
                <circle cx="8.5" cy="8.5" r="1.5" stroke="white" strokeWidth="1.5" />
                <path d="m21 15-5-5L5 21" stroke="white" strokeWidth="1.5" strokeLinecap="round" />
              </svg>
              <span className="font-['Lato',sans-serif] font-bold text-[14px] tracking-[0.7px] text-white">
                {t('visual_doc_required')}
              </span>
            </div>
          </div>

          <div className="dnpn-form flex flex-col gap-5">
            <SavedWorkNotice source={state.source} />
            <NoPhotoForm state={state} idSuffix="d" />
          </div>

        </div>
      </main>
    </div>
  )
}

// ─── Mobile layout ────────────────────────────────────────────────────────────

function MobileNoPhotoNote({ state }: { state: ReturnType<typeof useNoPhotoState> }) {
  const { navigate, zone } = state
  const t = useTranslation()
  const containerRef = useRef<HTMLDivElement>(null)

  useGSAP(() => {
    gsap.timeline({ defaults: { ease: 'power2.out' } })
      .from('.npn-header',  { opacity: 0, y: -8, duration: 0.35 })
      .from('.npn-warning', { opacity: 0, y: 14, duration: 0.4 }, '-=0.15')
      .from('.npn-image',   { opacity: 0, y: 12, duration: 0.35 }, '-=0.2')
      .from('.npn-form',    { opacity: 0, y: 12, duration: 0.35 }, '-=0.2')
      .from('.npn-submit',  { opacity: 0, y: 16, duration: 0.4 }, '-=0.15')
  }, { scope: containerRef })

  return (
    <div className="fixed inset-0 bg-[#FAFAF4] overflow-y-auto">
      <div ref={containerRef} className="w-full max-w-[480px] mx-auto flex flex-col">

        <div className="npn-header sticky top-0 bg-[#FAFAF4] z-10 flex items-center min-h-16 px-8 py-2">
          <button onClick={() => navigate(-1)} aria-label="Go back"
            className="p-2 rounded-full hover:bg-[#E3E3DD] transition-colors cursor-pointer mr-4 shrink-0">
            <BackIcon />
          </button>
          <h1 className="min-w-0 break-words font-['Poppins',sans-serif] font-semibold text-2xl tracking-[-0.6px] text-[#1A1C19]">
            {zone?.name} — {t('no_photo_label')}
          </h1>
        </div>

        <div className="flex flex-col gap-8 px-8 py-4">
          <div className="npn-warning bg-[#F1DEAD] border border-[#D7C596]/30 rounded-[8px] shadow-sm p-[17px] flex items-start gap-2">
            <div className="shrink-0 mt-0.5"><WarningIcon /></div>
            <p className="font-['Lato',sans-serif] text-base text-[#6F613A] leading-[1.6]">
              {t('no_photo_warning_body')}
            </p>
          </div>

          <div className="npn-image bg-[#F4F4EE] border border-[#C3C8C2] rounded-[12px] overflow-hidden shadow-sm relative h-[181px] flex items-end">
            <div className="absolute inset-0 bg-gradient-to-t from-black/60 to-transparent" />
            <div className="relative z-10 flex items-center gap-2 p-4">
              <svg width="21" height="21" viewBox="0 0 24 24" fill="none" aria-hidden="true">
                <rect x="3" y="3" width="18" height="18" rx="2" stroke="white" strokeWidth="1.5" />
                <circle cx="8.5" cy="8.5" r="1.5" stroke="white" strokeWidth="1.5" />
                <path d="m21 15-5-5L5 21" stroke="white" strokeWidth="1.5" strokeLinecap="round" />
              </svg>
              <span className="font-['Lato',sans-serif] font-bold text-[14px] tracking-[0.7px] text-white">
                {t('visual_doc_required')}
              </span>
            </div>
          </div>

          <div className="npn-form flex flex-col gap-5">
            <SavedWorkNotice source={state.source} />
            <NoPhotoForm state={state} idSuffix="m" />
          </div>
        </div>

      </div>
    </div>
  )
}

// ─── Entry point ──────────────────────────────────────────────────────────────

/** No-photo exemption form — requires a written reason to proceed. */
export function NoPhotoNote() {
  const { jobId, zoneId } = useParams()
  return <NoPhotoNoteForZone key={`${jobId}/${zoneId}`} jobId={jobId} zoneId={zoneId} />
}

function NoPhotoNoteForZone({ jobId, zoneId }: { jobId?: string; zoneId?: string }) {
  const isDesktop = useIsDesktop()
  const state = useNoPhotoState(jobId, zoneId)
  const t = useTranslation()
  if (!state.canReport && !state.submitting) {
    return (
      <main className="mx-auto max-w-[480px] space-y-5 px-6 py-8">
        <button type="button" onClick={() => state.navigate(`/cleaner/job/${jobId}`)}
          className="inline-flex min-h-10 items-center gap-2 rounded-full px-3 hover:bg-[#E3E3DD]">
          <BackIcon />{t('guide_back')}
        </button>
        <SavedWorkNotice source={state.source} />
        {state.source !== 'unavailable' && <p role="status">{t(state.isQueued ? 'offline_zone_queued'
          : state.isDone ? 'completed' : state.loading ? 'loading' : 'offline_work_missing')}</p>}
      </main>
    )
  }
  return isDesktop ? <DesktopNoPhotoNote state={state} /> : <MobileNoPhotoNote state={state} />
}
