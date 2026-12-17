import type { ReactNode } from 'react'

/** Frames the relevant area of a phone screen. */
export function InstallPicture({ label, children, dark = false }: {
  label: string; children: ReactNode; dark?: boolean
}) {
  return <svg role="img" aria-label={label} viewBox="0 0 300 270"
    className="mx-auto block w-full max-w-[300px] font-sans">
    <rect x="15" y="4" width="270" height="262" rx="27" fill="#1A1C19" />
    <rect x="21" y="10" width="258" height="250" rx="22" fill={dark ? '#2F4A3D' : '#F4F4EE'} />
    <rect x="121" y="15" width="58" height="8" rx="4" fill="#1A1C19" />
    {children}
    <rect x="118" y="250" width="64" height="4" rx="2" fill={dark ? '#F4F4EE' : '#1A1C19'} />
  </svg>
}

/** Highlights the touch target within the simplified phone screen. */
export function PictureRing({ x, y, width, height }: {
  x: number; y: number; width: number; height: number
}) {
  return <rect {...{ x, y, width, height }} rx="15" fill="#EFE6CB" stroke="#2F4A3D" strokeWidth="4" />
}

/** Wraps menu text at word boundaries without shrinking the font. */
export function PictureText({ x, y, text, wrapAt = 25, color = '#1A1C19' }: {
  x: number; y: number; text: string; wrapAt?: number; color?: string
}) {
  const words = text.split(' ')
  const breakAt = words.findIndex((_, index) => words.slice(0, index + 1).join(' ').length > wrapAt)
  const lines = breakAt > 0 ? [words.slice(0, breakAt).join(' '), words.slice(breakAt).join(' ')] : [text]
  return <text x={x} y={y - (lines.length - 1) * 9} textAnchor="middle" fontSize="16" fill={color}>
    {lines.map((line, index) => <tspan key={line} x={x} dy={index ? 18 : 0}>{line}</tspan>)}
  </text>
}

/** Draws the actual app icon among generic home-screen icons. */
export function HomePicture({ label }: { label: string }) {
  return <InstallPicture label={label} dark>
    {[44, 100, 156, 212].map((x) => <g key={x} fill="#8F9E94">
      <rect x={x} y="45" width="38" height="38" rx="9" />
      <rect x={x} y="98" width="38" height="38" rx="9" />
      <rect x={x} y="207" width="38" height="28" rx="8" />
    </g>)}
    <PictureRing x={107} y={145} width={86} height={53} />
    <image href="/icon-192.png" x="130" y="151" width="40" height="40" />
  </InstallPicture>
}
