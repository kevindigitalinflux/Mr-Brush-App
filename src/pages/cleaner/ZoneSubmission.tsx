import { useEffect, useRef, useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { useApp } from '../../context/AppContext'
import { useTranslation } from '../../lib/useTranslation'
import { gsap, useGSAP } from '../../lib/gsap'
import { supabase } from '../../lib/supabase'
import { postZoneSubmission } from '../../lib/webhooks'
import { enqueueOfflineSubmission } from '../../lib/offlineQueue'
import { shrinkImage } from '../../lib/shrinkImage'
import { DesktopSidebar } from '../../components/DesktopSidebar'
import { VideoRecorder } from '../../components/VideoRecorder'
import { PhotoCamera } from '../../components/PhotoCamera'
import { useIsDesktop } from '../../hooks/useIsDesktop'
import { useAppUpdateWork } from '../../hooks/useAppUpdateWork'
import { holdAppUpdate } from '../../lib/appUpdateWork'
import { retryQueuedPhotosOnRecovery, useCleanerJob, useQueuedZones, type WorkSource } from '../../hooks/useCleanerWork'
import { SavedWorkNotice } from '../../components/cleaner/SavedWorkNotice'
import type { WorkZone } from '../../lib/cleanerCache'

// ─── Icons ───────────────────────────────────────────────────────────────────

function BackIcon() {
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path d="M19 12H5M5 12l7-7M5 12l7 7" stroke="#1A1C19" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  )
}

function CameraIcon() {
  return (
    <svg width="28" height="24" viewBox="0 0 24 20" fill="none" aria-hidden="true">
      <path d="M23 17a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h4l2-3h6l2 3h4a2 2 0 0 1 2 2z" stroke="#6B5D36" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
      <circle cx="12" cy="11" r="3" stroke="#6B5D36" strokeWidth="1.5" />
    </svg>
  )
}

function ImagePlaceholderIcon() {
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <rect x="3" y="3" width="18" height="18" rx="2" stroke="#C3C8C2" strokeWidth="1.5" />
      <circle cx="8.5" cy="8.5" r="1.5" stroke="#C3C8C2" strokeWidth="1.5" />
      <path d="m21 15-5-5L5 21" stroke="#C3C8C2" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  )
}

function SendIcon() {
  return (
    <svg width="17" height="17" viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path d="M22 2L11 13M22 2l-7 20-4-9-9-4 20-7z" stroke="#F8F8F2" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  )
}

function InfoIcon() {
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <circle cx="12" cy="12" r="10" stroke="#2F4A3D" strokeWidth="1.5" />
      <path d="M12 8v4M12 16h.01" stroke="#2F4A3D" strokeWidth="2" strokeLinecap="round" />
    </svg>
  )
}

function XIcon() {
  return (
    <svg width="12" height="12" viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path d="M18 6L6 18M6 6l12 12" stroke="white" strokeWidth="2.5" strokeLinecap="round" />
    </svg>
  )
}

function VideoCameraIcon() {
  return (
    <svg width="26" height="20" viewBox="0 0 24 18" fill="none" aria-hidden="true">
      <rect x="1" y="2" width="15" height="14" rx="2" stroke="#6B5D36" strokeWidth="1.5" />
      <path d="M16 7.5l6-3.5v10l-6-3.5" stroke="#6B5D36" strokeWidth="1.5" strokeLinejoin="round" />
    </svg>
  )
}

function PlayIcon() {
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" fill="white" aria-hidden="true">
      <path d="M8 5v14l11-7z" />
    </svg>
  )
}

// ─── Types ────────────────────────────────────────────────────────────────────

interface PhotoEntry { preview: string; file: File }
interface VideoEntry { preview: string; file: File }

const MAX_PHOTOS = 5

// ─── Shared state hook ────────────────────────────────────────────────────────

function useZoneSubmissionState(source: WorkSource) {
  const { jobId, zoneId } = useParams<{ jobId: string; zoneId: string }>()
  const navigate = useNavigate()
  const { user, markZoneComplete, retryOfflineQueue, isOnline: connected } = useApp()
  const [photos, setPhotos] = useState<PhotoEntry[]>([])
  const [video, setVideo] = useState<VideoEntry | null>(null)
  const [showRecorder, setShowRecorder] = useState(false)
  const [showPhotoCamera, setShowPhotoCamera] = useState(false)
  const isOnline = connected && source === 'live'
  const [note, setNote] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [submitError, setSubmitError] = useState(false)
  useAppUpdateWork(note.length > 0, photos.length > 0 || !!video || showPhotoCamera || showRecorder || submitting)

  const canSubmit = isOnline ? photos.length > 0 || video !== null : photos.length > 0 && video === null

  function handleAddPhoto() { setShowPhotoCamera(true) }
  function handleCancelPhotoCamera() { setShowPhotoCamera(false) }

  function handleOpenRecorder() { if (isOnline) setShowRecorder(true) }
  function handleCancelRecorder() { setShowRecorder(false) }
  function handleVideoCaptured(file: File) {
    if (video) URL.revokeObjectURL(video.preview)
    setVideo({ preview: URL.createObjectURL(file), file })
    setShowRecorder(false)
  }
  function handleRemoveVideo() {
    if (video) URL.revokeObjectURL(video.preview)
    setVideo(null)
  }

  function handlePhotoCaptured(file: File) {
    setShowPhotoCamera(false)
    setPhotos((prev) => (prev.length >= MAX_PHOTOS ? prev : [...prev, { preview: URL.createObjectURL(file), file }]))
  }

  function handleRemovePhoto(idx: number) {
    setPhotos((prev) => {
      URL.revokeObjectURL(prev[idx].preview)
      return prev.filter((_, i) => i !== idx)
    })
  }

  async function handleSubmit() {
    if (!canSubmit || !user || !jobId || !zoneId) return
    setSubmitting(true)
    setSubmitError(false)
    const releaseUpdate = holdAppUpdate(true)

    try {
      // Offline: save photos locally and queue for upload on reconnect.
      if (!isOnline || !navigator.onLine) {
        if (video) { setSubmitting(false); return }
        const weakSignal = connected && navigator.onLine
        await enqueueOfflineSubmission({
          id: `${Date.now()}-${Math.random().toString(36).slice(2)}`,
          cleanerId: user.id,
          companyId: user.company_id,
          jobId,
          zoneId,
          photos: photos.map(({ file }) => file),
          note: note.trim() || null,
          timestamp: new Date().toISOString(),
        })
        if (weakSignal) retryQueuedPhotosOnRecovery(user.id)
        navigate(`/cleaner/offline-queued?jobId=${jobId}&zoneId=${zoneId}${weakSignal ? '&waitForConnection=1' : ''}`)
        if (!weakSignal && navigator.onLine) retryOfflineQueue()
        return
      }

      // Decode one image at a time to limit peak memory on phones.
      const prepared: { source: File; photo: Blob }[] = []
      for (const { file } of photos) prepared.push({ source: file, photo: await shrinkImage(file) })

      // Upload all photos in parallel to Supabase Storage
      const imageUrls = await Promise.all(
        prepared.map(async ({ source, photo }) => {
          const sourceExt = source.name.split('.').pop() ?? 'jpg'
          const ext = photo !== source && !/^jpe?g$/i.test(sourceExt) ? 'jpg' : sourceExt
          const path = `${user.company_id}/${jobId}/${zoneId}/${Date.now()}_${Math.random().toString(36).slice(2)}.${ext}`
          const { error: uploadErr } = await supabase.storage
            .from('evidence-photos')
            .upload(path, photo, { contentType: photo.type })
          if (uploadErr) throw uploadErr
          return supabase.storage.from('evidence-photos').getPublicUrl(path).data.publicUrl
        })
      )

      // Upload video, if recorded, to its own bucket
      let videoUrl: string | null = null
      if (video) {
        const ext = video.file.name.split('.').pop() ?? 'webm'
        const path = `${user.company_id}/${jobId}/${zoneId}/${Date.now()}_${Math.random().toString(36).slice(2)}.${ext}`
        const { error: uploadErr } = await supabase.storage
          .from('evidence-videos')
          .upload(path, video.file, { contentType: video.file.type })
        if (uploadErr) throw uploadErr
        videoUrl = supabase.storage.from('evidence-videos').getPublicUrl(path).data.publicUrl
      }

      // Fire n8n webhook — n8n handles DB writes and notifications
      await postZoneSubmission({
        cleaner_id: user.id,
        job_id: jobId,
        zone_id: zoneId,
        company_id: user.company_id,
        image_urls: imageUrls,
        video_url: videoUrl,
        note: note.trim() || null,
        timestamp: new Date().toISOString(),
      })

      markZoneComplete(zoneId) // optimistic update — reflects immediately in ZoneList
      navigate(`/cleaner/job/${jobId}/zone/${zoneId}/success`)
    } catch (err) {
      console.error('Zone submission failed:', err)
      setSubmitError(true)
      setSubmitting(false)
    } finally {
      releaseUpdate()
    }
  }

  return {
    jobId, zoneId, navigate, photos, note, setNote, submitting, submitError, canSubmit,
    handleAddPhoto, handlePhotoCaptured, handleCancelPhotoCamera, showPhotoCamera, handleRemovePhoto, handleSubmit,
    video, showRecorder, isOnline, handleOpenRecorder, handleCancelRecorder, handleVideoCaptured, handleRemoveVideo,
  }
}

// ─── Photo slot ───────────────────────────────────────────────────────────────

interface PhotoSlotProps {
  index: number; preview: string | null; active: boolean
  onAdd: () => void; onRemove: () => void
}

function PhotoSlot({ index, preview, active, onAdd, onRemove }: PhotoSlotProps) {
  const t = useTranslation()
  if (preview) {
    return (
      <div data-slot={index} className="relative aspect-square rounded-[12px] overflow-hidden">
        <img src={preview} alt={t('zone_photo')} className="w-full h-full object-cover" />
        <button onClick={onRemove} aria-label="Remove photo"
          className="absolute top-1.5 right-1.5 w-5 h-5 bg-black/60 rounded-full flex items-center justify-center cursor-pointer">
          <XIcon />
        </button>
      </div>
    )
  }
  if (active) {
    return (
      <button data-slot={index} onClick={onAdd}
        className="aspect-square rounded-[12px] border-2 border-dashed border-[#6B5D36] flex flex-col items-center justify-center gap-2 cursor-pointer hover:bg-[#F1DEAD]/20 transition-colors">
        <CameraIcon />
        <span className="font-['Lato',sans-serif] font-bold text-[14px] tracking-[0.7px] text-[#6B5D36]">{t('add_photo')}</span>
      </button>
    )
  }
  return (
    <div data-slot={index} className="aspect-square rounded-[12px] border-2 border-dashed border-[#C3C8C2] flex items-center justify-center opacity-50">
      <ImagePlaceholderIcon />
    </div>
  )
}

// ─── Video slot ───────────────────────────────────────────────────────────────

interface VideoSlotProps {
  preview: string | null; isOnline: boolean
  onRecord: () => void; onRemove: () => void
}

function VideoSlot({ preview, isOnline, onRecord, onRemove }: VideoSlotProps) {
  const t = useTranslation()
  if (preview) {
    return (
      <div data-slot="video" className="relative aspect-square rounded-[12px] overflow-hidden bg-black">
        <video src={preview} muted playsInline className="w-full h-full object-cover" />
        <div className="absolute inset-0 flex items-center justify-center pointer-events-none">
          <PlayIcon />
        </div>
        <button onClick={onRemove} aria-label={t('remove_video')}
          className="absolute top-1.5 right-1.5 w-5 h-5 bg-black/60 rounded-full flex items-center justify-center cursor-pointer">
          <XIcon />
        </button>
      </div>
    )
  }
  if (!isOnline) {
    return (
      <div data-slot="video" className="aspect-square rounded-[12px] border-2 border-dashed border-[#C3C8C2] flex flex-col items-center justify-center gap-1.5 opacity-50 px-2 text-center">
        <VideoCameraIcon />
        <span className="font-['Lato',sans-serif] font-bold text-[11px] tracking-[0.5px] text-[#6B5D36]">{t('video_needs_signal')}</span>
      </div>
    )
  }
  return (
    <button data-slot="video" onClick={onRecord}
      className="aspect-square rounded-[12px] border-2 border-dashed border-[#6B5D36] flex flex-col items-center justify-center gap-2 cursor-pointer hover:bg-[#F1DEAD]/20 transition-colors">
      <VideoCameraIcon />
      <span className="font-['Lato',sans-serif] font-bold text-[14px] tracking-[0.7px] text-[#6B5D36]">{t('record_video')}</span>
    </button>
  )
}

// ─── Error banner ─────────────────────────────────────────────────────────────

function SubmitError() {
  const t = useTranslation()
  return (
    <div className="rounded-[10px] bg-[#FDECEA] border border-[#BA1A1A]/20 px-4 py-3">
      <p className="font-['Lato',sans-serif] font-bold text-[13px] text-[#BA1A1A]">
        {t('upload_failed')}
      </p>
    </div>
  )
}

// ─── Desktop layout ───────────────────────────────────────────────────────────

function DesktopZoneSubmission({ source, zone }: ZoneScreenProps) {
  const state = useZoneSubmissionState(source)
  const {
    jobId, zoneId, navigate, photos, note, setNote, submitting, submitError, canSubmit,
    handleAddPhoto, handlePhotoCaptured, handleCancelPhotoCamera, showPhotoCamera, handleRemovePhoto, handleSubmit,
    video, showRecorder, isOnline, handleOpenRecorder, handleCancelRecorder, handleVideoCaptured, handleRemoveVideo,
  } = state
  const t = useTranslation()
  const containerRef = useRef<HTMLDivElement>(null)
  const prevPhotoCount = useRef(0)

  useGSAP(() => {
    gsap.timeline({ defaults: { ease: 'power2.out' } })
      .from('.dzs-header', { opacity: 0, y: 12, duration: 0.4 })
      .from('.dzs-info',   { opacity: 0, y: 14, duration: 0.4 }, '-=0.2')
      .from('.dzs-grid',   { opacity: 0, y: 12, duration: 0.35 }, '-=0.2')
      .from('.dzs-note',   { opacity: 0, y: 10, duration: 0.35 }, '-=0.15')
      .from('.dzs-footer', { opacity: 0, y: 16, duration: 0.4 }, '-=0.1')
  }, { scope: containerRef })

  useEffect(() => {
    const newCount = photos.length
    if (newCount > prevPhotoCount.current) {
      const newSlot = containerRef.current?.querySelector(`[data-slot="${newCount - 1}"]`)
      if (newSlot) gsap.fromTo(newSlot, { scale: 0.75, opacity: 0 }, { scale: 1, opacity: 1, duration: 0.35, ease: 'back.out(1.5)' })
    }
    prevPhotoCount.current = newCount
  }, [photos])

  return (
    <div className="min-h-screen bg-[#FAFAF4]">
      <DesktopSidebar active="jobs" />
      <main className="pl-60">
        <div ref={containerRef} className="max-w-2xl mx-auto px-8 py-8 pb-24 flex flex-col gap-8">

          <div className="dzs-header flex items-center gap-4">
            <button onClick={() => navigate(-1)} aria-label="Go back"
              className="p-2 rounded-full hover:bg-[#E3E3DD] transition-colors cursor-pointer shrink-0">
              <BackIcon />
            </button>
            <h1 className="font-['Poppins',sans-serif] font-semibold text-[32px] tracking-[-0.3px] text-[#1A1C19]">
              {zone.name}
            </h1>
          </div>

          <SavedWorkNotice source={source} />


          {zone.notes && <p className="text-sm text-[#434844]">{zone.notes}</p>}


          {video && !isOnline && <p role="status">{t('offline_remove_video')}</p>}


          <div className="dzs-info bg-white border border-[#C3C8C2] rounded-[12px] shadow-sm p-[25px] flex gap-4 items-start">
            <div className="w-9 h-9 rounded-full bg-[#D0E8D7] flex items-center justify-center shrink-0">
              <InfoIcon />
            </div>
            <div className="flex flex-col gap-1">
              <p className="font-['Lato',sans-serif] font-bold text-base text-[#1A1C19] leading-[1.5]">{t('take_photo_instruction')}</p>
              <p className="font-['Lato',sans-serif] text-base text-[#434844] leading-[1.5]">{t('photo_requirements')}</p>
            </div>
          </div>

          <div className="dzs-grid grid grid-cols-3 gap-5">
            {Array.from({ length: MAX_PHOTOS }).map((_, i) => (
              <PhotoSlot key={i} index={i}
                preview={photos[i]?.preview ?? null}
                active={i === photos.length && photos.length < MAX_PHOTOS}
                onAdd={handleAddPhoto}
                onRemove={() => handleRemovePhoto(i)}
              />
            ))}
            <VideoSlot preview={video?.preview ?? null} isOnline={isOnline}
              onRecord={handleOpenRecorder} onRemove={handleRemoveVideo} />
          </div>

          {showPhotoCamera && <PhotoCamera onCapture={handlePhotoCaptured} onCancel={handleCancelPhotoCamera} />}

          {showRecorder && <VideoRecorder onCapture={handleVideoCaptured} onCancel={handleCancelRecorder} />}

          <div className="dzs-note flex flex-col gap-2">
            <label htmlFor="dZoneNote" className="font-['Lato',sans-serif] font-bold text-[14px] tracking-[0.7px] text-[#434844] ml-1">
              {t('add_note')}
            </label>
            <textarea id="dZoneNote" data-update-quiet-input value={note} onChange={(e) => setNote(e.target.value)}
              rows={3} placeholder={t('note_placeholder')}
              className="w-full border border-[#C3C8C2] rounded-[6px] px-4 py-3 font-['Lato',sans-serif] text-base text-[#1A1C19] placeholder:text-[#9E9E9E] outline-none focus:border-[#B8A77A] resize-none transition-colors"
            />
          </div>

          {submitError && <div className="dzs-note"><SubmitError /></div>}

          <div className="dzs-footer flex items-center justify-between gap-4">
            <button onClick={() => navigate(`/cleaner/job/${jobId}/zone/${zoneId}/note`)}
              className="font-['Lato',sans-serif] font-bold text-[14px] tracking-[0.7px] text-[#434844] underline decoration-[#C3C8C2] cursor-pointer">
              {t('cant_submit_photo')}
            </button>
            <button onClick={handleSubmit} disabled={!canSubmit || submitting}
              className={[
                'h-[56px] px-8 rounded-[12px] font-["Poppins",sans-serif] font-semibold text-base text-[#F8F8F2] flex items-center gap-2 shadow-lg transition-colors',
                canSubmit && !submitting ? 'bg-[#B8A77A] cursor-pointer hover:bg-[#a8976a]' : 'bg-[#B8A77A] opacity-50 cursor-not-allowed',
              ].join(' ')}>
              {submitting ? t('submitting') : t('submit_zone')}
              {!submitting && <SendIcon />}
            </button>
          </div>

        </div>
      </main>
    </div>
  )
}

// ─── Mobile layout ────────────────────────────────────────────────────────────

function MobileZoneSubmission({ source, zone }: ZoneScreenProps) {
  const {
    jobId, zoneId, navigate, photos, note, setNote, submitting, submitError, canSubmit,
    handleAddPhoto, handlePhotoCaptured, handleCancelPhotoCamera, showPhotoCamera, handleRemovePhoto, handleSubmit,
    video, showRecorder, isOnline, handleOpenRecorder, handleCancelRecorder, handleVideoCaptured, handleRemoveVideo,
  } = useZoneSubmissionState(source)
  const t = useTranslation()
  const containerRef = useRef<HTMLDivElement>(null)
  const prevPhotoCount = useRef(0)

  useGSAP(() => {
    gsap.timeline({ defaults: { ease: 'power2.out' } })
      .from('.zs-header',  { opacity: 0, y: 12, duration: 0.4 })
      .from('.zs-info',    { opacity: 0, y: 14, duration: 0.4 }, '-=0.2')
      .from('.zs-grid',    { opacity: 0, y: 12, duration: 0.35 }, '-=0.2')
      .from('.zs-note',    { opacity: 0, y: 10, duration: 0.35 }, '-=0.15')
      .from('.zs-nophoto', { opacity: 0, duration: 0.3 }, '-=0.1')
      .from('.zs-submit',  { opacity: 0, y: 20, duration: 0.4 }, '-=0.1')
  }, { scope: containerRef })

  useEffect(() => {
    const newCount = photos.length
    if (newCount > prevPhotoCount.current) {
      const newSlot = containerRef.current?.querySelector(`[data-slot="${newCount - 1}"]`)
      if (newSlot) gsap.fromTo(newSlot, { scale: 0.75, opacity: 0 }, { scale: 1, opacity: 1, duration: 0.35, ease: 'back.out(1.5)' })
    }
    prevPhotoCount.current = newCount
  }, [photos])

  return (
    <div className="fixed inset-0 bg-[#FAFAF4] overflow-y-auto">
      <div ref={containerRef} className="w-full max-w-[480px] mx-auto pt-8 px-4 pb-[calc(9rem+env(safe-area-inset-bottom))] flex flex-col gap-8 [@media(max-height:760px)]:pt-5 [@media(max-height:760px)]:gap-4">

        <div className="zs-header flex items-center relative">
          <button onClick={() => navigate(-1)} aria-label="Go back"
            className="p-2 rounded-full hover:bg-[#E3E3DD] transition-colors cursor-pointer shrink-0">
            <BackIcon />
          </button>
          <h2 className="absolute left-1/2 -translate-x-1/2 font-['Poppins',sans-serif] font-semibold text-2xl text-[#1A1C19] whitespace-nowrap">
            {zone.name}
          </h2>
        </div>

        <SavedWorkNotice source={source} />


        {zone.notes && <p className="text-sm text-[#434844]">{zone.notes}</p>}


        {video && !isOnline && <p role="status">{t('offline_remove_video')}</p>}


        <div className="zs-info bg-white border border-[#C3C8C2] rounded-[12px] shadow-sm p-[25px] flex gap-4 items-start">
          <div className="w-9 h-9 rounded-full bg-[#D0E8D7] flex items-center justify-center shrink-0">
            <InfoIcon />
          </div>
          <div className="flex flex-col gap-1">
            <p className="font-['Lato',sans-serif] font-bold text-base text-[#1A1C19] leading-[1.5]">{t('take_photo_instruction')}</p>
            <p className="font-['Lato',sans-serif] text-base text-[#434844] leading-[1.5]">{t('photo_requirements')}</p>
          </div>
        </div>

        <div className="zs-grid grid grid-cols-3 gap-4">
          {Array.from({ length: MAX_PHOTOS }).map((_, i) => (
            <PhotoSlot key={i} index={i}
              preview={photos[i]?.preview ?? null}
              active={i === photos.length && photos.length < MAX_PHOTOS}
              onAdd={handleAddPhoto}
              onRemove={() => handleRemovePhoto(i)}
            />
          ))}
          <VideoSlot preview={video?.preview ?? null} isOnline={isOnline}
            onRecord={handleOpenRecorder} onRemove={handleRemoveVideo} />
        </div>

          {showPhotoCamera && <PhotoCamera onCapture={handlePhotoCaptured} onCancel={handleCancelPhotoCamera} />}

        {showRecorder && <VideoRecorder onCapture={handleVideoCaptured} onCancel={handleCancelRecorder} />}

        <div className="zs-note flex flex-col gap-2">
          <label htmlFor="zoneNote" className="font-['Lato',sans-serif] font-bold text-[14px] tracking-[0.7px] text-[#434844] ml-1">
            {t('add_note')}
          </label>
          <textarea id="zoneNote" data-update-quiet-input value={note} onChange={(e) => setNote(e.target.value)}
            rows={3} placeholder={t('note_placeholder')}
            className="w-full border border-[#C3C8C2] rounded-[6px] px-4 py-3 font-['Lato',sans-serif] text-base text-[#1A1C19] placeholder:text-[#9E9E9E] outline-none focus:border-[#B8A77A] resize-none transition-colors"
          />
        </div>

        {submitError && <div className="zs-note"><SubmitError /></div>}

        <div className="zs-nophoto flex justify-center">
          <button onClick={() => navigate(`/cleaner/job/${jobId}/zone/${zoneId}/note`)}
            className="font-['Lato',sans-serif] font-bold text-[14px] tracking-[0.7px] text-[#434844] underline decoration-[#C3C8C2] cursor-pointer">
            {t('cant_submit_photo')}
          </button>
        </div>

      </div>

      <div className="zs-submit fixed bottom-0 left-0 right-0 max-w-[480px] mx-auto bg-gradient-to-t from-[#FAFAF4] via-[#FAFAF4] to-transparent pt-4 pb-[max(2rem,env(safe-area-inset-bottom))] [@media(max-height:760px)]:pb-[max(1rem,env(safe-area-inset-bottom))] px-4 z-50">
        <button onClick={handleSubmit} disabled={!canSubmit || submitting}
          className={[
            'w-full py-4 rounded-[12px] font-["Poppins",sans-serif] font-semibold text-base text-[#F8F8F2] flex items-center justify-center gap-2 shadow-lg transition-colors',
            canSubmit && !submitting ? 'bg-[#B8A77A] cursor-pointer hover:bg-[#a8976a]' : 'bg-[#B8A77A] opacity-50 cursor-not-allowed',
          ].join(' ')}>
          {submitting ? t('submitting') : t('submit_zone')}
          {!submitting && <SendIcon />}
        </button>
      </div>
    </div>
  )
}

type ZoneScreenProps = { source: WorkSource; zone: WorkZone }

// ─── Entry point ──────────────────────────────────────────────────────────────

/** Photo upload and submission screen for a single zone — uploads to Supabase Storage and fires n8n webhook. */
export function ZoneSubmission() {
  const isDesktop = useIsDesktop()
  const { jobId, zoneId } = useParams()
  const { job, source } = useCleanerJob(jobId)
  const queued = useQueuedZones(jobId)
  const { completedZones } = useApp()
  const zone = job?.zones.find((entry) => entry.id === zoneId)
  const t = useTranslation()
  const navigate = useNavigate()
  const isQueued = !!zone && queued?.has(zone.id)
  const isDone = !!zone && (['completed', 'flagged_no_photo'].includes(zone.status) || completedZones.has(zone.id))

  if (!zone || !queued || isQueued || isDone) {
    return (
      <main className="mx-auto max-w-[480px] space-y-5 px-6 py-8">
        <button type="button" onClick={() => navigate(`/cleaner/job/${jobId}`)}
          className="inline-flex min-h-10 items-center gap-2 rounded-full px-3 hover:bg-[#E3E3DD]">
          <BackIcon />{t('guide_back')}
        </button>
        <SavedWorkNotice source={source} />
        {source !== 'unavailable' && (
          <p role="status">{t(isDone ? 'completed' : isQueued ? 'offline_zone_queued'
            : source === 'loading' || (zone && !queued) ? 'loading' : 'offline_work_missing')}</p>
        )}
      </main>
    )
  }

  return isDesktop ? <DesktopZoneSubmission source={source} zone={zone} />
    : <MobileZoneSubmission source={source} zone={zone} />
}
