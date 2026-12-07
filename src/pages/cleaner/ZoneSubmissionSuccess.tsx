import { useEffect, useRef, useState } from 'react'
import { useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { gsap, useGSAP } from '../../lib/gsap'
import { supabase } from '../../lib/supabase'
import { useTranslation } from '../../lib/useTranslation'

const AUTO_REDIRECT_MS = 3000

function CheckIcon() {
  return (
    <svg width="40" height="40" viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path d="M22 11.08V12a10 10 0 1 1-5.93-9.14" stroke="#2F4A3D" strokeWidth="2" strokeLinecap="round" />
      <path d="M22 4L12 14.01l-3-3" stroke="#2F4A3D" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  )
}

function VerifiedIcon() {
  return (
    <svg width="13" height="13" viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path d="M22 11.08V12a10 10 0 1 1-5.93-9.14" stroke="white" strokeWidth="2" strokeLinecap="round" />
      <path d="M22 4L12 14.01l-3-3" stroke="white" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  )
}

export function ZoneSubmissionSuccess() {
  const { jobId, zoneId } = useParams<{ jobId: string; zoneId: string }>()
  const navigate = useNavigate()
  const [params] = useSearchParams()
  const noPhoto = params.has('noPhoto')
  const t = useTranslation()
  const [zoneName, setZoneName] = useState('Zone')
  const containerRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!zoneId) return
    void supabase
      .from('job_zones')
      .select('zone_name')
      .eq('id', zoneId)
      .single()
      .then(({ data }) => {
        if (data) setZoneName((data as { zone_name: string }).zone_name)
      })
  }, [zoneId])

  const [progress, setProgress] = useState(0)

  // Modal spring entrance
  useGSAP(() => {
    gsap.timeline({ defaults: { ease: 'power2.out' } })
      .from('.zss-overlay', { opacity: 0, duration: 0.3 })
      .from('.zss-card',    { scale: 0.88, opacity: 0, y: 20, duration: 0.45, ease: 'back.out(1.4)' }, '-=0.15')
      .from('.zss-icon',    { scale: 0, opacity: 0, duration: 0.35, ease: 'back.out(1.6)' }, '-=0.2')
      .from('.zss-heading', { opacity: 0, y: 10, duration: 0.3 }, '-=0.1')
      .from('.zss-preview', { opacity: 0, y: 8, duration: 0.3 }, '-=0.15')
      .from('.zss-footer',  { opacity: 0, y: 8, duration: 0.3 }, '-=0.15')
  }, { scope: containerRef })

  useEffect(() => {
    const start = Date.now()
    const interval = setInterval(() => {
      const elapsed = Date.now() - start
      const pct = Math.min((elapsed / AUTO_REDIRECT_MS) * 100, 100)
      setProgress(pct)
      if (pct >= 100) {
        clearInterval(interval)
        navigate(`/cleaner/job/${jobId}`)
      }
    }, 50)
    return () => clearInterval(interval)
  }, [jobId, navigate])

  function handleContinueNow() {
    navigate(`/cleaner/job/${jobId}`)
  }

  return (
    <div ref={containerRef} className="fixed inset-0 flex items-center justify-center p-5 z-50">
      {/* Blurred background */}
      <div className="zss-overlay absolute inset-0 bg-[#1B1C19]/20 backdrop-blur-sm" />

      {/* Success modal */}
      <div className="zss-card relative z-10 bg-white border-2 border-[#30312E] rounded-[12px] w-full max-w-[448px] shadow-2xl overflow-hidden flex flex-col items-center pt-8 pb-8 px-8 gap-6">

        {/* Check icon */}
        <div className="zss-icon w-24 h-24 rounded-full bg-[#CBEAD8] flex items-center justify-center">
          <CheckIcon />
        </div>

        {/* Zone name + status */}
        <div className="zss-heading flex flex-col items-center gap-1">
          <h2 className="font-['Poppins',sans-serif] font-bold text-[32px] tracking-[-0.8px] text-[#496456] text-center leading-10">
            {zoneName}<br />{t(noPhoto ? 'no_photo_submitted' : 'completed')}
          </h2>
          <p className="font-['Lato',sans-serif] text-lg text-[#605E5D] text-center">
            {t('zone_submitted_success')}
          </p>
        </div>

        {/* Photo preview placeholder */}
        {!noPhoto && <div className="zss-preview w-full border border-[#CDC6B7] rounded-[8px] h-48 overflow-hidden relative bg-[#F4F4EE] flex items-center justify-center">
          <div className="absolute inset-0 bg-gradient-to-t from-black/40 to-transparent" />
          <div className="absolute bottom-2 left-2 z-10">
            <div className="bg-[#2F4A3D] flex items-center gap-1 px-2 py-1 rounded-full">
              <VerifiedIcon />
              <span className="font-['Lato',sans-serif] font-bold text-xs text-white">
                {t('zone_verified_clean')}
              </span>
            </div>
          </div>
          <svg width="48" height="48" viewBox="0 0 24 24" fill="none" className="opacity-20">
            <rect x="3" y="3" width="18" height="18" rx="2" stroke="#3D3B3A" strokeWidth="1.5" />
            <circle cx="8.5" cy="8.5" r="1.5" stroke="#3D3B3A" strokeWidth="1.5" />
            <path d="m21 15-5-5L5 21" stroke="#3D3B3A" strokeWidth="1.5" strokeLinecap="round" />
          </svg>
        </div>}

        {/* Auto-redirect progress + button */}
        <div className="zss-footer w-full flex flex-col gap-4">
          <div className="flex flex-col gap-1.5">
            <div className="w-full h-1 bg-[#E3E3DE] rounded-full overflow-hidden">
              <div
                className="h-full bg-[#B8A77A] rounded-full transition-none"
                style={{ width: `${progress}%` }}
              />
            </div>
            <p className="font-['Lato',sans-serif] font-bold text-[12px] text-[#7C766A] text-center">
              {t('redirecting')}
            </p>
          </div>

          <button
            onClick={handleContinueNow}
            className="w-full h-14 bg-[#B8A77A] rounded-[4px] font-['Lato',sans-serif] font-bold text-[14px] tracking-[0.7px] text-[#F8F8F2] text-center cursor-pointer hover:bg-[#a8976a] transition-colors"
          >
            {t('continue_now')}
          </button>
        </div>

      </div>
    </div>
  )
}
