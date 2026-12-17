import { useId, useState } from 'react'
import type { Language } from '../../lib/i18n'
import { useTranslation } from '../../lib/useTranslation'
import { AppleControl, ChromeSharePicture, SafariOptions } from './AppleInstallPictures'
import { HomePicture } from './InstallPicture'
import { DisclosureChevron, InstallInstruction, InstallStepCard, stepDisclosure, stepList } from './InstallStepCard'

export type AppleBrowser = 'Safari' | 'Chrome'
const browsers: AppleBrowser[] = ['Safari', 'Chrome']

/** Offers illustrated iPhone guides with the detected browser open first. */
export function AppleInstallSteps({ language, detected }: { language?: Language; detected: AppleBrowser }) {
  const t = useTranslation(language)
  const id = useId()
  const [open, setOpen] = useState<AppleBrowser | null>(detected)

  return <>
    <div className="space-y-3">
      {browsers.map(browser => <button key={browser} type="button" id={id + browser + '-button'}
        aria-controls={id + browser} aria-expanded={open === browser}
        onClick={() => setOpen(current => current === browser ? null : browser)}
        className={'group w-full font-semibold ' + stepDisclosure}>
        {browser}<DisclosureChevron />
      </button>)}
    </div>
    {browsers.map(browser => {
      const safari = browser === 'Safari'
      const panelId = id + browser
      return <div key={browser} id={panelId} role="region" aria-labelledby={panelId + '-button'}
        hidden={open !== browser} className="space-y-3">
        <p className="text-lg"><InstallInstruction text={t(safari ? 'install_visual_safari' : 'install_visual_chrome')} /></p>
        <ol role="list" className={stepList}>
          {safari ? <>
            <InstallStepCard number={1} text={t('install_visual_safari_options')} picture={<SafariOptions language={language} />} />
            <InstallStepCard number={2} text={t('install_visual_tap_share')} picture={<AppleControl kind="share" language={language} />} />
          </> : <InstallStepCard number={1} text={t('install_visual_chrome_share')} picture={<ChromeSharePicture language={language} />}>
            <p className="text-lg">{t('install_visual_chrome_share_hint')}</p>
          </InstallStepCard>}
          <InstallStepCard number={safari ? 3 : 2}
            text={t(safari ? 'install_visual_tap_add_home' : 'install_visual_chrome_find_home')}
            picture={<AppleControl kind="home" language={language} />} />
          {safari && <InstallStepCard number={4} text={t('install_visual_toggle_web_app')}
            picture={<AppleControl kind="toggle" language={language} />} />}
          <InstallStepCard number={safari ? 5 : 3} text={t(safari ? 'install_visual_tap_add' : 'install_visual_chrome_add')}
            picture={<AppleControl kind="add" language={language} />} />
          <InstallStepCard number={safari ? 6 : 4} text={t('install_visual_home')}
            picture={<HomePicture label={t('install_visual_home_art')} />} />
        </ol>
      </div>
    })}
    <details className="group space-y-2">
      <summary className={stepDisclosure}>{t('install_visual_missing')}<DisclosureChevron /></summary>
      <p className="text-lg"><InstallInstruction text={t('install_visual_edit_steps')} /></p>
    </details>
    <p className="text-lg">{t('install_visual_supervisor')}</p>
  </>
}
