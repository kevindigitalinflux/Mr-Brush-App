import type { ReactNode } from 'react'

/** Shows a full portrait phone, including its status and gesture areas. */
export function InstallPicture({ label, children, wallpaper }: {
  label: string; children: ReactNode; wallpaper?: string
}) {
  return <svg role="img" aria-label={label} viewBox="0 0 300 580"
    className="mx-auto block w-full max-w-[240px] font-sans">
    <PhoneFrame wallpaper={wallpaper}>{children}</PhoneFrame>
  </svg>
}

/** Draws the reusable phone outline within an SVG. */
export function PhoneFrame({ children, wallpaper = '#FFFFFF' }: {
  children: ReactNode; wallpaper?: string
}) {
  return <>
    <rect x="4" y="4" width="292" height="572" rx="42" fill="#1A1C19" />
    <rect x="12" y="12" width="276" height="556" rx="35" fill={wallpaper} />
    {children}
    <rect x="114" y="22" width="72" height="14" rx="7" fill="#1A1C19" />
    <rect x="111" y="553" width="78" height="4" rx="2" fill={wallpaper === '#384853' ? '#F4F4EE' : '#1A1C19'} />
  </>
}

/** Dims browser content behind a menu, sheet, or pop-up. */
export function PictureScrim() {
  return <rect x="12" y="12" width="276" height="556" rx="35" fill="#1A1C19" opacity=".27" />
}

/** Highlights the touch target within the simplified phone screen. */
export function PictureRing({ x, y, width, height }: {
  x: number; y: number; width: number; height: number
}) {
  return <rect {...{ x, y, width, height }} rx="15" fill="#EFE6CB" stroke="#2F4A3D" strokeWidth="4" />
}

/** Wraps menu text at word boundaries without shrinking the font. */
export function PictureText({ x, y, text, wrapAt = 25, color = '#1A1C19', start = false, bold = false }: {
  x: number; y: number; text: string; wrapAt?: number; color?: string; start?: boolean; bold?: boolean
}) {
  const words = text.split(' ')
  const breakAt = words.findIndex((_, index) => words.slice(0, index + 1).join(' ').length > wrapAt)
  const lines = breakAt > 0 ? [words.slice(0, breakAt).join(' '), words.slice(breakAt).join(' ')] : [text]
  return <text x={x} y={y - (lines.length - 1) * 10} textAnchor={start ? 'start' : 'middle'} fontSize="16"
    fontWeight={bold ? 700 : 500} fill={color}>
    {lines.map((line, index) => <tspan key={line} x={x} dy={index ? 20 : 0}>{line}</tspan>)}
  </text>
}

/** Places the actual square app icon without stretching it. */
export function PictureAppIcon({ x, y, size }: { x: number; y: number; size: number }) {
  return <image href="/icon-192.png" x={x} y={y} width={size} height={size} />
}

/** Draws the app icon, surrounding icons, and dock. */
export function HomePicture({ label }: { label: string }) {
  return <InstallPicture label={label} wallpaper="#384853">
    {[67, 167, 288, 384].flatMap(y => [29, 116, 203].map(x => x === 116 && y === 167 ? null :
      <rect key={x + ':' + y} x={x} y={y} width="68" height="68" rx="15" fill="#74808A" />))}
    <rect x="98" y="149" width="104" height="104" rx="20" fill="#F4F4EE" />
    <PictureRing x={103} y={154} width={94} height={94} />
    <PictureAppIcon x={110} y={161} size={80} />
    <PictureText x={150} y={271} text="Mr Brush" color="#FFFFFF" bold />
    <rect x="27" y="481" width="246" height="60" rx="25" fill="#F4F4EE" />
    {[39, 96, 153, 210].map(x => <rect key={x} x={x} y="491" width="50" height="40" rx="11" fill="#8E989F" />)}
  </InstallPicture>
}
