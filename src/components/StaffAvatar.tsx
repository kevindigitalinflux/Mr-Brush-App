import { useState } from 'react'

/** Shows a round staff photo, with initials for absent or unreadable images. */
export function StaffAvatar({ name, url, size = 'h-12 w-12' }: {
  name: string; url?: string | null; size?: string
}) {
  const [brokenUrl, setBrokenUrl] = useState<string | null>(null)
  const initials = name.trim().split(/\s+/).slice(0, 2).map((word) => Array.from(word)[0]).join('').toLocaleUpperCase()
  return (
    <span aria-hidden="true" className={`${size} flex shrink-0 items-center justify-center overflow-hidden rounded-full bg-[#E4EAE3] font-semibold text-[#2F4A3D]`}>
      {url && url !== brokenUrl
        ? <img src={url} alt="" className="h-full w-full object-cover" onError={() => setBrokenUrl(url)} />
        : initials || '?'}
    </span>
  )
}
