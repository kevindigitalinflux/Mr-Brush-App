import { useEffect, useMemo, useState } from 'react'
import { guidePhotoBlob, guidePhotoDataUrl, type GuidePhotoBytes } from '../../lib/guidePhotoBytes'
import { guidePhotoSource } from '../../lib/guidePolicy'
import { useTranslation } from '../../lib/useTranslation'
import { ImageViewer } from '../ImageViewer'

const thumbnail = 'flex h-24 shrink-0 items-center justify-center overflow-hidden rounded-[8px] border border-[#D0CFCA]'

export function GuidePhoto({ live, saved, pending, hint }: {
  live?: string; saved?: GuidePhotoBytes; pending: boolean; hint: string
}) {
  const t = useTranslation()
  const [opened, setOpened] = useState(false)
  const [failed, setFailed] = useState<Set<string>>(() => new Set())
  const [loaded, setLoaded] = useState<string>()
  const [local, setLocal] = useState<{ photo: GuidePhotoBytes; url: string }>()
  const currentLive = guidePhotoSource(live, undefined, failed)
  const backup = currentLive ? undefined : saved

  useEffect(() => {
    if (!backup) return
    const blob = guidePhotoBlob(backup)
    if (!blob) return
    const url = URL.createObjectURL(blob)
    const timer = window.setTimeout(() => setLocal({ photo: backup, url }), 0)
    return () => {
      window.clearTimeout(timer)
      URL.revokeObjectURL(url)
    }
  }, [backup])

  const objectUrl = backup && local?.photo === backup ? local.url : undefined
  const objectFailed = !!objectUrl && failed.has(objectUrl)
  const savedUrl = useMemo(() => objectFailed && backup ? guidePhotoDataUrl(backup) : objectUrl,
    [backup, objectFailed, objectUrl])
  const url = guidePhotoSource(live, savedUrl, failed)
  const awaiting = pending || (!!backup && local?.photo !== backup)
  const unavailable = (
    <span className="flex h-full flex-col justify-center gap-1 overflow-hidden rounded-lg bg-[#F4F4EE] p-2 text-xs leading-tight text-[#434B4D]">
      <span className="font-semibold">{t('guide_photo_unavailable')}</span>
      {hint && <span className="line-clamp-2 break-words">{hint}</span>}
    </span>
  )
  const fail = () => {
    if (url) setFailed((previous) => new Set(previous).add(url))
  }

  if (!url && pending && !opened && !backup) return null
  return (
    <>
      {url ? (
        <button type="button" onClick={() => setOpened(true)} aria-label={t('guide_open_photo')}
          className={`${thumbnail} relative w-24 cursor-pointer bg-[#F4F4EE]`}>
          {loaded !== url && <span className="px-2 text-xs">{t('guide_photo_loading')}</span>}
          <img key={url} src={url} alt="" loading="lazy" onLoad={() => setLoaded(url)} onError={fail}
            className={`absolute inset-0 h-full w-full object-cover ${loaded === url ? '' : 'opacity-0'}`} />
        </button>
      ) : <div className={`${thumbnail} ${awaiting ? 'w-24' : 'w-36'}`}>{awaiting ? <span className="px-2 text-xs">{t('guide_photo_loading')}</span> : unavailable}</div>}
      {opened && <ImageViewer src={url ?? ''} onClose={() => setOpened(false)} imageContent={
        url ? <FullscreenGuidePhoto key={url} url={url} onError={fail} />
          : <div className="mx-5 max-w-sm">{awaiting ? <p className="text-white">{t('guide_photo_loading')}</p> : unavailable}</div>
      } />}
    </>
  )
}

function FullscreenGuidePhoto({ url, onError }: { url: string; onError: () => void }) {
  const t = useTranslation()
  const [loaded, setLoaded] = useState(false)
  return (
    <>
      {!loaded && <span className="absolute text-white">{t('guide_photo_loading')}</span>}
      <img src={url} alt="" draggable={false} onClick={(event) => event.stopPropagation()} onError={onError}
        onLoad={() => setLoaded(true)}
        className={`max-h-[90vh] max-w-full object-contain select-none ${loaded ? '' : 'opacity-0'}`} />
    </>
  )
}
