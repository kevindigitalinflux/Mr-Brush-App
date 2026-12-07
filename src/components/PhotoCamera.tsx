import { useEffect, useRef, useState } from 'react'
import { openCamera, stopStream, type CameraProblem as Problem } from '../lib/cameraAccess'
import { useTranslation } from '../lib/useTranslation'
import { CameraProblem } from './CameraProblem'

const MAX_SIDE = 2048
const JPEG_QUALITY = 0.85

type Stage = 'requesting' | 'live' | 'review'

interface Props {
  onCapture: (file: File) => void
  onCancel: () => void
}

function snapshot(video: HTMLVideoElement): Promise<Blob | null> {
  const scale = Math.min(1, MAX_SIDE / Math.max(video.videoWidth, video.videoHeight))
  const canvas = document.createElement('canvas')
  canvas.width = Math.round(video.videoWidth * scale)
  canvas.height = Math.round(video.videoHeight * scale)
  canvas.getContext('2d')?.drawImage(video, 0, 0, canvas.width, canvas.height)
  return new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', JPEG_QUALITY))
}

/**
 * Full-screen live camera for evidence photos. It deliberately offers no photo library, so a cleaner
 * cannot submit an old picture. Failures show step-by-step help instead of a black screen.
 */
export function PhotoCamera({ onCapture, onCancel }: Props) {
  const t = useTranslation()
  const videoRef = useRef<HTMLVideoElement>(null)
  const streamRef = useRef<MediaStream | null>(null)
  const [stage, setStage] = useState<Stage>('requesting')
  const [problem, setProblem] = useState<Problem | null>(null)
  const [shot, setShot] = useState<{ blob: Blob; url: string } | null>(null)

  function load() {
    void Promise.resolve()
      .then(openCamera)
      .then((result) => {
        if ('problem' in result) { setProblem(result.problem); return }
        streamRef.current = result.stream
        setStage('live')
      })
  }

  function retry() {
    setProblem(null)
    setStage('requesting')
    load()
  }

  useEffect(() => {
    load()
    return () => stopStream(streamRef.current)
  }, [])

  useEffect(() => {
    if (stage === 'live' && videoRef.current && streamRef.current) videoRef.current.srcObject = streamRef.current
  }, [stage])

  useEffect(() => () => { if (shot) URL.revokeObjectURL(shot.url) }, [shot])

  async function takePhoto() {
    const video = videoRef.current
    if (!video || !video.videoWidth) return
    const blob = await snapshot(video)
    if (!blob) { setProblem('unknown'); return }
    setShot({ blob, url: URL.createObjectURL(blob) })
    setStage('review')
  }

  function usePhoto() {
    if (!shot) return
    stopStream(streamRef.current)
    onCapture(new File([shot.blob], `zone-evidence-${Date.now()}.jpg`, { type: 'image/jpeg' }))
  }

  function close() { stopStream(streamRef.current); onCancel() }

  return (
    <div className="fixed inset-0 z-[9000] flex flex-col items-center justify-center overflow-y-auto bg-black" role="dialog" aria-modal="true">
      <button type="button" onClick={close} aria-label={t('cam_close')}
        className="absolute right-5 top-5 z-10 flex h-10 w-10 items-center justify-center rounded-full bg-white/10 text-white hover:bg-white/20">
        <span aria-hidden="true">✕</span>
      </button>

      {problem && <CameraProblem problem={problem} dark onRetry={retry} onClose={close} />}
      {!problem && stage === 'requesting' && (
        <p className="max-w-[320px] px-6 text-center font-['Poppins',sans-serif] text-lg font-semibold text-white">{t('cam_allow_hint')}</p>
      )}

      {!problem && stage === 'live' && (
        <div className="relative flex h-full w-full items-center justify-center">
          <video ref={videoRef} autoPlay muted playsInline className="max-h-full max-w-full object-contain" />
          <button type="button" onClick={() => void takePhoto()} aria-label={t('cam_shutter')}
            className="absolute bottom-[max(2.5rem,env(safe-area-inset-bottom))] left-1/2 h-16 w-16 -translate-x-1/2 rounded-full border-4 border-white bg-white/30 hover:bg-white/50" />
        </div>
      )}

      {!problem && stage === 'review' && shot && (
        <div className="flex h-full w-full flex-col items-center justify-center gap-6 px-6">
          <img src={shot.url} alt="" className="max-h-[70%] max-w-full rounded-[12px] object-contain" />
          <div className="flex items-center gap-4">
            <button type="button" onClick={() => { setShot(null); setStage('live') }}
              className="h-12 rounded-[12px] border border-white/40 px-6 font-['Poppins',sans-serif] text-sm font-semibold text-white hover:bg-white/10">
              {t('cam_retake_photo')}
            </button>
            <button type="button" onClick={usePhoto}
              className="h-12 rounded-[12px] bg-white px-6 font-['Poppins',sans-serif] text-sm font-semibold text-[#1A1C19] hover:bg-white/90">
              {t('cam_use_photo')}
            </button>
          </div>
        </div>
      )}
    </div>
  )
}
