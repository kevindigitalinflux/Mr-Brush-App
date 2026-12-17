import { useRef } from 'react'
import type { Language } from '../../lib/i18n'
import { useTranslation } from '../../lib/useTranslation'
import { AndroidControl } from './AndroidInstallPictures'
import { AppleInstallSteps, type AppleBrowser } from './AppleInstallSteps'
import { HomePicture } from './InstallPicture'
import { DisclosureChevron, InstallInstruction, InstallStepCard, stepDisclosure, stepList } from './InstallStepCard'

export const installAddress = 'https://app.mrbrushandco.co.uk/install'

function AndroidSteps({ language, androidChrome, onInstall }: {
  language?: Language; androidChrome: boolean; onInstall?: () => void
}) {
  const t = useTranslation(language)
  const installButton = t('install_android')
  const menu = useRef<HTMLDetailsElement>(null)
  const menuSummary = useRef<HTMLElement>(null)

  function openInstall() {
    if (onInstall) {
      onInstall()
    } else if (menu.current) {
      menu.current.open = true
      menuSummary.current?.focus()
    }
  }
  function confirm(number: number) {
    return <InstallStepCard number={number} text={t('install_visual_tap_button').replace('{button}', t('install_visual_install'))}
      picture={<AndroidControl language={language} kind="popup" />} />
  }
  function home(number: number) {
    return <InstallStepCard number={number} text={t('install_visual_home')} picture={<HomePicture label={t('install_visual_home_art')} />} />
  }
  return <>
    <p className="text-lg"><InstallInstruction text={t('install_visual_chrome')} /></p>
    <ol role="list" className={stepList}>
      <InstallStepCard number={1} text={t('install_visual_tap_button').replace('{button}', installButton)}
        picture={<AndroidControl language={language} kind="button" />}>
        {androidChrome && <button type="button" onClick={openInstall}
          className="min-h-12 w-full rounded-xl bg-[#2F4A3D] px-3 py-2 text-lg font-semibold text-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#2F4A3D]">
          {installButton}
        </button>}
        <p className="text-lg">{t('install_visual_no_popup')}</p>
      </InstallStepCard>
      {confirm(2)}
      {home(3)}
    </ol>
    <details ref={menu} className="group space-y-3">
      <summary ref={menuSummary} className={stepDisclosure}>{t('install_visual_menu')}<DisclosureChevron /></summary>
      <ol role="list" className={stepList}>
        <InstallStepCard number={1} text={t('install_visual_more_step')} picture={<AndroidControl language={language} kind="more" />} />
        <InstallStepCard number={2} text={t('install_visual_tap_row').replace('{row}', t('install_visual_menu_row'))}
          picture={<AndroidControl language={language} kind="row" />}>
          <p className="sr-only">{t('install_visual_alternate')}</p>
        </InstallStepCard>
        {confirm(3)}
        {home(4)}
      </ol>
    </details>
  </>
}

/** Renders the illustrated steps for a single phone. */
export function InstallSteps({ phone, language, androidChrome, appleBrowser, onInstall }: {
  phone: 'android' | 'ios'; language?: Language; androidChrome: boolean; appleBrowser: AppleBrowser; onInstall?: () => void
}) {
  return phone === 'ios' ? <AppleInstallSteps language={language} detected={appleBrowser} /> : <AndroidSteps language={language} androidChrome={androidChrome} onInstall={onInstall} />
}
