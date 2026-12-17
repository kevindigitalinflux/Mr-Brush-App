import type { Language } from '../../lib/i18n'
import { useTranslation } from '../../lib/useTranslation'
import { appDomain, BrowserPage, ChromeAddress, ChromeToolbar, MutedMenuRow, PictureArrow } from './InstallBrowserPicture'
import { InstallPicture, PictureAppIcon, PictureRing, PictureScrim, PictureText } from './InstallPicture'

/** Draws the full Chrome screen around the app button, confirmation, or menu. */
export function AndroidControl({ language, kind }: {
  language?: Language; kind: 'button' | 'popup' | 'more' | 'row'
}) {
  const t = useTranslation(language)
  const label = kind === 'row' ? t('install_visual_menu_row') : t(`install_visual_${kind}_art`)
  return <InstallPicture label={label}>
    <ChromeAddress />
    <BrowserPage />
    <ChromeToolbar highlightMenu={kind === 'more'} />
    {kind === 'button' && <>
      <PictureRing x={28} y={290} width={244} height={58} />
      <PictureText x={150} y={325} text={t('install_android')} bold />
      <PictureArrow path="M150 417v-46m-13 14 13-14 13 14" />
    </>}
    {kind === 'more' && <PictureArrow path="M181 436l48 49m-3-21 3 21-21-4" />}
    {kind === 'popup' && <>
      <PictureScrim />
      <rect x="25" y="218" width="250" height="216" rx="24" fill="#FFFFFF" />
      <PictureText x={43} y={254} text={t('install_visual_popup')} start bold />
      <PictureAppIcon x={42} y={270} size={61} />
      <PictureText x={114} y={293} text="Mr Brush & Co" start bold />
      <text x="114" y="317" fontSize="13" fill="#434844">{appDomain}</text>
      <PictureText x={83} y={405} text={t('install_visual_cancel')} />
      <PictureRing x={154} y={375} width={101} height={44} />
      <PictureText x={204} y={403} text={t('install_visual_install')} bold />
    </>}
    {kind === 'row' && <>
      <PictureScrim />
      <rect x="27" y="251" width="246" height="231" rx="20" fill="#FFFFFF" />
      <MutedMenuRow y={263} width={150} />
      <MutedMenuRow y={310} width={127} />
      <PictureRing x={35} y={357} width={230} height={72} />
      <rect x="47" y="382" width="24" height="24" rx="6" fill="#2F4A3D" />
      <PictureText x={82} y={389} text={label} wrapAt={19} start bold />
      <PictureText x={82} y={417} text={t('install_visual_alternate')} start color="#434844" />
      <MutedMenuRow y={435} width={102} />
    </>}
  </InstallPicture>
}
