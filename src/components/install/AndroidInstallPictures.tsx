import type { Language } from '../../lib/i18n'
import { useTranslation } from '../../lib/useTranslation'
import { InstallPicture, PictureRing, PictureText } from './InstallPicture'

const domain = 'app.mrbrushandco.co.uk'

/** Draws the app install button, Chrome confirmation, and Chrome menu. */
export function AndroidControl({ language, kind }: {
  language?: Language; kind: 'button' | 'popup' | 'more' | 'row'
}) {
  const t = useTranslation(language)
  const label = kind === 'row' ? t('install_visual_menu_row') : t(`install_visual_${kind}_art`)
  return <InstallPicture label={label}>
    {kind === 'button' && <>
      <image href="/icon-192.png" x="122" y="50" width="56" height="56" />
      <rect x="68" y="120" width="164" height="10" rx="5" fill="#D6DBD5" />
      <PictureRing x={40} y={153} width={220} height={55} />
      <PictureText x={150} y={186} text={t('install_android')} />
    </>}
    {kind === 'popup' && <>
      <rect x="28" y="55" width="244" height="162" rx="16" fill="white" />
      <PictureText x={150} y={83} text={t('install_visual_popup')} />
      <image href="/icon-192.png" x="42" y="104" width="45" height="45" />
      <text x="96" y="123" fontSize="17" fontWeight="700" fill="#1A1C19">Mr Brush &amp; Co</text>
      <text x="96" y="143" fontSize="14" fill="#434844">{domain}</text>
      <PictureText x={86} y={190} text={t('install_visual_cancel')} />
      <PictureRing x={155} y={163} width={100} height={42} />
      <PictureText x={205} y={190} text={t('install_visual_install')} />
    </>}
    {kind === 'more' && <>
      <rect x="33" y="40" width="234" height="35" rx="16" fill="#E4E7E1" />
      <PictureText x={150} y={63} text={domain} wrapAt={30} />
      <rect x="47" y="98" width="206" height="71" rx="9" fill="#D6DBD5" />
      <rect x="32" y="190" width="236" height="49" rx="11" fill="#E4E7E1" />
      <path d="M53 213l9-8 9 8v10H53zm58 2h16m-8-8v16m48-15h15v15h-15z"
        fill="none" stroke="#434844" strokeWidth="2" strokeLinejoin="round" />
      <PictureRing x={207} y={194} width={53} height={41} />
      {[207, 214, 221].map(cy => <circle key={cy} cx="233" cy={cy} r="2" fill="#1A1C19" />)}
    </>}
    {kind === 'row' && <>
      <rect x="32" y="45" width="236" height="193" rx="17" fill="white" />
      {[64, 98, 199].map(y => <rect key={y} x="49" y={y} width="202" height="19" rx="6" fill="#E4E7E1" />)}
      <PictureRing x={39} y={129} width={222} height={57} />
      <PictureText x={150} y={163} text={label} wrapAt={23} />
    </>}
  </InstallPicture>
}
