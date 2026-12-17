import { useId, useState } from 'react'
import { Link } from 'react-router-dom'
import logo from '../../assets/logo/logo.png'
import type { Language } from '../../lib/i18n'
import { useAppInstall } from '../../lib/installApp'
import { detectPlatform, inAppBrowser } from '../../lib/installPlatform'
import { useTranslation } from '../../lib/useTranslation'
import { InstallSteps, installAddress } from './InstallSteps'
import { DisclosureChevron } from './InstallStepCard'
import { InstallGlyph } from './InstallGlyph'

type Phone = 'android' | 'ios'
const focus = 'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#2F4A3D]'

/** Offers device-specific install guides on sign-in and the public install page. */
export function InstallCard({ guide = false, language, className = '' }: {
  guide?: boolean; language?: Language; className?: string
}) {
  const t = useTranslation(language)
  const { installed, available, install } = useAppInstall()
  const key = useId()
  const ua = navigator.userAgent
  const platform = detectPlatform(ua, navigator.platform, navigator.maxTouchPoints)
  const browser = inAppBrowser(ua)
  const primary = platform === 'android' ? 'android' : 'ios'
  const other = primary === 'ios' ? 'android' : 'ios'
  const phones = [primary, other] as const
  const [selected, setSelected] = useState<Phone | null>()
  const canInstall = platform === 'android' && browser !== 'android-webview'
    && /Chrome\//i.test(ua) && !/SamsungBrowser\/|EdgA\/|OPR\//i.test(ua)

  const offerInstall = canInstall && available
  // Keep the first Android tap available for the native prompt, then keep the user's selection.
  const expanded = selected === undefined ? (platform === 'desktop' || offerInstall ? null : primary) : selected

  function requestInstall() {
    void install().catch(() => console.warn('The app install prompt failed.'))
  }

  function togglePhone(phone: Phone) {
    const opening = expanded !== phone
    setSelected(opening ? phone : null)
    if (opening && phone === 'android' && offerInstall) requestInstall()
  }

  if (installed) return guide ? <p className="text-center text-[#2F4A3D]">{t('install_already')}</p> : null

  const Heading = guide ? 'h1' : 'h2'
  return <section aria-labelledby={key + '-title'}
    className={'space-y-4 rounded-xl border border-[#C3C8C2] bg-white p-5 text-[#1A1C19] shadow-sm sm:p-6 ' + className}>
    {guide && <img src={logo} alt="Mr Brush & Co." className="mx-auto size-20 object-contain" />}
    <div className={guide ? 'text-center' : ''}>
      <Heading id={key + '-title'} className="font-['Poppins',sans-serif] text-xl font-semibold">{t('install_card_title')}</Heading>
      <p className="mt-1 text-sm text-[#434844]">{t('install_card_intro')}</p>
    </div>
    <div className="grid gap-3 sm:grid-cols-2">
      {phones.map(phone => <button key={phone} type="button" id={key + phone + '-button'}
        aria-controls={key + phone} aria-expanded={expanded === phone}
        onClick={() => togglePhone(phone)}
        className={'group flex min-h-12 items-center gap-2 rounded-xl px-3 py-2 text-lg font-semibold text-white ' + focus
          + (phone === 'android' ? ' bg-[#2F4A3D]' : ' bg-[#1A1C19]')}>
        <InstallGlyph phone={phone} />
        <span className="flex-1 text-left">{t(phone === 'ios' ? 'install_visual_iphone' : 'install_visual_android')}</span>
        <DisclosureChevron />
      </button>)}
    </div>
    {phones.map(phone => {
      const appleWarning = phone === 'ios' && browser === 'ios-webview'
      const chromeWarning = phone === 'android' && platform === 'android' && !canInstall
      return <div key={phone} id={key + phone} role="region" aria-labelledby={key + phone + '-button'}
        hidden={expanded !== phone} className="space-y-3">
        {(appleWarning || chromeWarning) && <div className="space-y-1 rounded-xl bg-[#F1DEAD] p-3 text-lg text-[#41361F]" role="note">
          <p className="font-bold">{t(appleWarning ? 'install_open_safari' : 'install_open_chrome')}</p>
          <p className="select-all break-all">{installAddress}</p>
        </div>}
        <InstallSteps phone={phone} language={language} androidChrome={canInstall} appleBrowser={/CriOS\//i.test(ua) ? 'Chrome' : 'Safari'}
          onInstall={offerInstall ? requestInstall : undefined} />
      </div>
    })}
    {platform === 'desktop' && <figure className="hidden flex-col items-center gap-1 text-center lg:flex">
      <img src="/install-qr.svg" width="104" height="104" alt={t('install_qr_alt')} />
      <figcaption className="break-all text-xs text-[#434844]">{installAddress}</figcaption>
    </figure>}
    {!guide && <Link to="/install" className={'inline-block rounded text-sm font-semibold text-[#2F4A3D] underline underline-offset-4 ' + focus}>
      {t('install_guide_link')}
    </Link>}
  </section>
}
