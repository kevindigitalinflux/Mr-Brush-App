import type { Language } from '../../lib/i18n'
import { useTranslation } from '../../lib/useTranslation'
import { InstallPicture, PictureRing, PictureText } from './InstallPicture'

function ShareIcon({ x, y }: { x: number; y: number }) {
  return <path transform={`translate(${x} ${y})`} d="M12 15V3m-4 4 4-4 4 4M7 12H4v9h16v-9h-3"
    fill="none" stroke="#1A1C19" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
}

/** Shows the two Safari toolbar layouts that lead to Share. */
export function SafariOptions({ language }: { language?: Language }) {
  const t = useTranslation(language)
  return <svg role="img" aria-label={t('install_visual_safari_art')} viewBox="0 0 300 198"
    className="mx-auto block w-full max-w-[300px] font-sans">
    {[{ x: 3, dots: true }, { x: 153, dots: false }].map(({ x, dots }) => <g key={x} transform={`translate(${x} 0)`}>
      <PictureText x={72} y={30} text={t(dots ? 'install_visual_dots' : 'install_visual_square')} wrapAt={17} />
      <rect x="6" y="45" width="132" height="151" rx="19" fill="#1A1C19" />
      <rect x="11" y="50" width="122" height="141" rx="15" fill="#F4F4EE" />
      <rect x="52" y="55" width="40" height="5" rx="2.5" fill="#1A1C19" />
      <rect x="25" y="78" width="94" height="19" rx="6" fill="#D6DBD5" />
      <rect x="25" y="105" width="70" height="8" rx="4" fill="#D6DBD5" />
      <rect x="18" y="134" width="108" height="40" rx="10" fill="#E4E7E1" />
      <PictureRing x={dots ? 81 : 53} y={136} width={43} height={36} />
      {dots ? [96, 102, 108].map(cx => <circle key={cx} cx={cx} cy="154" r="2" fill="#1A1C19" />)
        : <ShareIcon x={62} y={142} />}
      <rect x="55" y="181" width="34" height="3" rx="1.5" fill="#1A1C19" />
    </g>)}
  </svg>
}

/** Draws the highlighted Safari menu row or Add to Home Screen dialog control. */
export function AppleControl({ label, kind }: { label: string; kind: 'share' | 'home' | 'toggle' | 'add' }) {
  const dialog = kind === 'toggle' || kind === 'add'
  return <InstallPicture label={label}>
    <rect x="32" y="45" width="236" height="191" rx="18" fill="#FFFFFF" />
    {dialog ? <>
      <image href="/icon-192.png" x="47" y="98" width="38" height="38" />
      <PictureText x={170} y={121} text="Mr Brush & Co" />
      <rect x="103" y="137" width="139" height="7" rx="3" fill="#D6DBD5" />
      {kind === 'add' ? <>
        <PictureRing x={151} y={50} width={107} height={38} />
        <PictureText x={204} y={75} text={label} />
        <rect x="44" y="171" width="212" height="42" rx="10" fill="#E4E7E1" />
      </> : <>
        <PictureRing x={41} y={166} width={218} height={52} />
        <PictureText x={122} y={198} text={label} wrapAt={17} />
        <rect x="205" y="181" width="42" height="22" rx="11" fill="#2F4A3D" />
        <circle cx="236" cy="192" r="8" fill="white" />
      </>}
    </> : <>
      {[66, 102, 195].map(y => <rect key={y} x="45" y={y} width="210" height="24" rx="7" fill="#E4E7E1" />)}
      <PictureRing x={41} y={133} width={218} height={52} />
      {kind === 'share' && <ShareIcon x={56} y={147} />}
      <PictureText x={157} y={165} text={label} wrapAt={23} />
    </>}
  </InstallPicture>
}
