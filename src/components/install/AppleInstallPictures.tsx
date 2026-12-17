import type { Language } from '../../lib/i18n'
import { useTranslation } from '../../lib/useTranslation'
import {
  BrowserDots, BrowserPage, ChromeAddress, MutedMenuRow, PictureArrow, PictureShare,
} from './InstallBrowserPicture'
import { InstallPicture, PhoneFrame, PictureAppIcon, PictureRing, PictureScrim, PictureText } from './InstallPicture'

function SafariToolbar({ highlight }: { highlight?: 'dots' | 'share' }) {
  return <>
    <rect x="27" y="493" width="246" height="48" rx="24" fill="#E8EAE5" />
    <rect x="45" y="510" width="137" height="12" rx="6" fill="#D0CFCA" />
    {highlight && <PictureRing x={217} y={494} width={47} height={46} />}
    {highlight === 'share' ? <PictureShare x={229} y={503} /> : <BrowserDots x={240} y={517} />}
  </>
}

/** Shows the two Safari toolbar layouts that lead to Share. */
export function SafariOptions({ language }: { language?: Language }) {
  const t = useTranslation(language)
  return <svg role="img" aria-label={t('install_visual_safari_art')} viewBox="0 0 300 332"
    className="mx-auto block w-full max-w-[240px] font-sans">
    {(['dots', 'share'] as const).map((option, index) => <g key={option} transform={`translate(${index * 153} 0)`}>
      <PictureText x={73} y={38} text={t(option === 'dots' ? 'install_visual_dots' : 'install_visual_square')} wrapAt={16} />
      <g transform="translate(2 50) scale(.477)">
        <PhoneFrame>
          <BrowserPage y={67} compact />
          <SafariToolbar highlight={option} />
          <PictureArrow path="M151 430 222 487m-3-21 3 21-21-4" />
        </PhoneFrame>
      </g>
    </g>)}
  </svg>
}

/** Draws Chrome on iPhone with Share at the right of the address bar. */
export function ChromeSharePicture({ language }: { language?: Language }) {
  const t = useTranslation(language)
  return <InstallPicture label={t('install_visual_chrome_share_art')}>
    <BrowserPage />
    <ChromeAddress share />
    <PictureArrow path="M203 137 233 108m-2 19 2-19-18 2" />
    <rect x="27" y="493" width="246" height="48" rx="24" fill="#E8EAE5" />
    <path d="m62 507-10 10 10 10m65-10h20m-10-10v20m43-20h18v19h-18z"
      fill="none" stroke="#434844" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" />
    <BrowserDots x={241} y={517} />
  </InstallPicture>
}

/** Draws the highlighted Safari menu row, iOS share sheet, or Add sheet. */
export function AppleControl({ language, kind }: {
  language?: Language; kind: 'share' | 'home' | 'toggle' | 'add'
}) {
  const t = useTranslation(language)
  const label = t({ share: 'install_visual_share', home: 'install_visual_add_home',
    toggle: 'install_visual_web_app', add: 'install_visual_add' }[kind])
  return <InstallPicture label={label}>
    <BrowserPage y={64} />
    <PictureScrim />
    {kind === 'share' ? <>
      <rect x="27" y="263" width="246" height="227" rx="21" fill="#FFFFFF" />
      <MutedMenuRow y={273} width={132} />
      <MutedMenuRow y={322} />
      <PictureRing x={35} y={372} width={230} height={51} />
      <PictureShare x={50} y={384} />
      <PictureText x={89} y={403} text={label} start bold />
      <MutedMenuRow y={439} width={104} />
      <SafariToolbar />
    </> : kind === 'home' ? <>
      <rect x="25" y="70" width="250" height="471" rx="24" fill="#FFFFFF" />
      <rect x="122" y="81" width="56" height="5" rx="2.5" fill="#D0CFCA" />
      <rect x="36" y="100" width="228" height="46" rx="13" fill="#F4F4EE" />
      <PictureText x={51} y={129} text="Mr Brush" start bold />
      {[60, 120, 180, 240].map(cx => <circle key={cx} cx={cx} cy="179" r="18" fill="#D0CFCA" />)}
      <MutedMenuRow y={221} width={93} />
      <MutedMenuRow y={270} width={145} />
      <PictureRing x={35} y={320} width={230} height={66} />
      <rect x="48" y="340" width="26" height="26" rx="6" fill="#2F4A3D" />
      <path d="M53 353h16m-8-8v16" fill="none" stroke="#FFFFFF" strokeWidth="2.5" />
      <PictureText x={87} y={359} text={label} wrapAt={17} start bold />
      <rect x="36" y="399" width="228" height="43" rx="10" fill="#F4F4EE" />
      <rect x="47" y="409" width="23" height="23" rx="6" fill="#D0CFCA" />
      <PictureText x={83} y={426} text={t('install_visual_edit')} color="#434844" start />
      <PictureText x={150} y={505} text={'↓ ' + t('install_visual_scroll_down')} color="#2F4A3D" />
    </> : <>
      <rect x="25" y="58" width="250" height="483" rx="24" fill="#FFFFFF" />
      <PictureText x={43} y={105} text={t('install_visual_cancel')} start color="#434844" />
      {kind === 'add' && <PictureRing x={164} y={76} width={97} height={43} />}
      <PictureText x={212} y={104} text={t('install_visual_add')} bold />
      <rect x="36" y="134" width="228" height="91" rx="13" fill="#F4F4EE" />
      <PictureAppIcon x={47} y={149} size={61} />
      <PictureText x={122} y={176} text="Mr Brush" start bold />
      <rect x="122" y="190" width="111" height="8" rx="4" fill="#D0CFCA" />
      {kind === 'toggle' && <>
        <PictureRing x={35} y={247} width={230} height={66} />
        <PictureText x={49} y={285} text={label} wrapAt={17} start bold />
        <rect x="208" y="266" width="44" height="25" rx="12.5" fill="#2F4A3D" />
        <circle cx="239" cy="278.5" r="9.5" fill="#FFFFFF" />
      </>}
    </>}
  </InstallPicture>
}
