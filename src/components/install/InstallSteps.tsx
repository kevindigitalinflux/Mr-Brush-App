import { useRef } from 'react'
import type { Language } from '../../lib/i18n'
import { useTranslation } from '../../lib/useTranslation'
import { AndroidControl } from './AndroidInstallPictures'
import { AppleControl, SafariOptions } from './AppleInstallPictures'
import { HomePicture } from './InstallPicture'
import { InstallInstruction, InstallStepCard, stepDisclosure, stepList } from './InstallStepCard'

export const installAddress = 'https://app.mrbrushandco.co.uk/install'

function AppleSteps({ language }: { language?: Language }) {
  const t = useTranslation(language)
  return <>
    <p className="text-lg"><InstallInstruction text={t('install_visual_safari')} /></p>
    <ol role="list" className={stepList}>
      <InstallStepCard number={1} text={t('install_visual_safari_options')} picture={<SafariOptions language={language} />} />
      <InstallStepCard number={2} text={t('install_visual_tap_share')} picture={<AppleControl kind="share" label={t('install_visual_share')} />} />
      <InstallStepCard number={3} text={t('install_visual_tap_add_home')} picture={<AppleControl kind="home" label={t('install_visual_add_home')} />} />
      <InstallStepCard number={4} text={t('install_visual_toggle_web_app')} picture={<AppleControl kind="toggle" label={t('install_visual_web_app')} />} />
      <InstallStepCard number={5} text={t('install_visual_tap_add')} picture={<AppleControl kind="add" label={t('install_visual_add')} />} />
      <InstallStepCard number={6} text={t('install_visual_home')} picture={<HomePicture label={t('install_visual_home_art')} />} />
    </ol>
    <details className="group space-y-2">
      <summary className={stepDisclosure}>{t('install_visual_missing')}<DisclosureChevron /></summary>
      <p className="text-lg"><InstallInstruction text={t('install_visual_edit_steps')} /></p>
    </details>
    <p className="text-lg">{t('install_visual_supervisor')}</p>
  </>
}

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
          <p className="text-lg">{t('install_visual_alternate')}</p>
        </InstallStepCard>
        {confirm(3)}
        {home(4)}
      </ol>
    </details>
  </>
}

/** Indicates whether the associated guide disclosure is open. */
export function DisclosureChevron() {
  return <svg aria-hidden="true" width="22" height="22" viewBox="0 0 22 22"
    className="shrink-0 group-open:rotate-180 group-aria-expanded:rotate-180">
    <path d="m5 8 6 6 6-6" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
  </svg>
}

/** Renders the illustrated steps for a single phone. */
export function InstallSteps({ phone, language, androidChrome, onInstall }: {
  phone: 'android' | 'ios'; language?: Language; androidChrome: boolean; onInstall?: () => void
}) {
  return phone === 'ios' ? <AppleSteps language={language} /> : <AndroidSteps language={language} androidChrome={androidChrome} onInstall={onInstall} />
}
