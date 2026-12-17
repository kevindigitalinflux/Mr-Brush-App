import { PictureAppIcon, PictureRing, PictureText } from './InstallPicture'

export const appDomain = 'app.mrbrushandco.co.uk'

/** Shows the site identity and simplified page content behind the browser controls. */
export function BrowserPage({ y = 118, compact = false }: { y?: number; compact?: boolean }) {
  return <g transform={`translate(0 ${y})`}>
    <rect x="28" width="244" height="76" rx="16" fill="#F4F4EE" />
    <PictureAppIcon x={40} y={12} size={52} />
    {!compact && <PictureText x={105} y={44} text="Mr Brush & Co" start bold />}
    {compact && <rect x="105" y="26" width="137" height="17" rx="8" fill="#B8A77A" />}
    {[244, 186, 218].map((width, index) =>
      <rect key={width} x="28" y={94 + index * 25} width={width} height="12" rx="6" fill="#D0CFCA" />)}
  </g>
}

/** Represents the platform Share glyph. */
export function PictureShare({ x, y }: { x: number; y: number }) {
  return <path transform={`translate(${x} ${y})`} d="M12 15V3m-4 4 4-4 4 4M7 12H4v11h16V12h-3"
    fill="none" stroke="#1A1C19" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" />
}

/** Draws an arrow pointing at a highlighted browser control. */
export function PictureArrow({ path }: { path: string }) {
  return <path d={path} fill="none" stroke="#2F4A3D" strokeWidth="5" strokeLinecap="round" strokeLinejoin="round" />
}

/** Draws the three-dot browser menu in its platform orientation. */
export function BrowserDots({ x, y, vertical = false }: { x: number; y: number; vertical?: boolean }) {
  return [-8, 0, 8].map(offset => <circle key={offset} cx={x + (vertical ? 0 : offset)}
    cy={y + (vertical ? offset : 0)} r="3" fill="#1A1C19" />)
}

/** Shows subdued menu rows around the highlighted command. */
export function MutedMenuRow({ y, width = 155 }: { y: number; width?: number }) {
  return <g transform={`translate(0 ${y})`}>
    <rect x="36" width="228" height="41" rx="10" fill="#F4F4EE" />
    <rect x="47" y="9" width="23" height="23" rx="6" fill="#D0CFCA" />
    <rect x="83" y="16" width={width} height="9" rx="4.5" fill="#D0CFCA" />
  </g>
}

/** Draws the address bar with an optional highlighted iPhone Chrome Share button. */
export function ChromeAddress({ share = false }: { share?: boolean }) {
  return <>
    <rect x="28" y="54" width="244" height="47" rx="22" fill="#E8EAE5" />
    <PictureText x={share ? 121 : 150} y={83} text={appDomain} wrapAt={32} />
    {share && <>
      <PictureRing x={224} y={55} width={47} height={45} />
      <PictureShare x={235} y={65} />
    </>}
  </>
}

/** Draws Chrome's bottom navigation, optionally highlighting its menu. */
export function ChromeToolbar({ highlightMenu = false }: { highlightMenu?: boolean }) {
  return <>
    <rect x="27" y="493" width="246" height="48" rx="24" fill="#E8EAE5" />
    <path d="M48 518l11-10 11 10v11H48zm62 1h20m-10-10v20m52-20h18v19h-18z"
      fill="none" stroke="#1A1C19" strokeWidth="2.5" strokeLinejoin="round" strokeLinecap="round" />
    {highlightMenu && <PictureRing x={218} y={494} width={46} height={46} />}
    <BrowserDots x={241} y={517} vertical />
  </>
}
