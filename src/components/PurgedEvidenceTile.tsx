import { useTranslation } from '../lib/useTranslation'

/** Replaces a purged thumbnail without requesting the old media URL. */
export function PurgedEvidenceTile({ type, className = '' }: {
  type: 'image' | 'video'
  className?: string
}) {
  const t = useTranslation()
  return (
    <div className={`flex items-center justify-center rounded-[8px] bg-[#F0EFE9] px-3 py-2 text-center text-sm text-[#434B4D] ${className}`}>
      {t(type === 'video' ? 'evidence_video_purged' : 'evidence_photo_purged')}
    </div>
  )
}
