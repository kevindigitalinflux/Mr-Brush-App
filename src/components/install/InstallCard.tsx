import { useId, useState } from 'react'
import { Link } from 'react-router-dom'
import logo from '../../assets/logo/logo.png'
import type { Language } from '../../lib/i18n'
import { useAppInstall } from '../../lib/installApp'
import { detectPlatform, inAppBrowser } from '../../lib/installPlatform'
import { useTranslation } from '../../lib/useTranslation'
import { InstallGlyph, InstallSteps, installAddress } from './InstallSteps'

type Phone = 'android' | 'ios'
const focus = 'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#2F4A3D]'
const label = { android: 'install_android', ios: 'install_iphone' }

/** Offers one PWA with device-specific install controls and optional full instructions. */
export function InstallCard({ guide = false, language, className = '' }: {
  guide?: boolean; language?: Language; className?: string
}) {
  const t = useTranslation(language)
  const { installed, available, install } = useAppInstall()
  const [expanded, setExpanded] = useState<Record<Phone, boolean>>({ android: false, ios: false })
  const [otherVisible, setOtherVisible] = useState(false)
  const key = useId()
  const ua = navigator.userAgent
  const platform = detectPlatform(ua, navigator.platform, navigator.maxTouchPoints)
  const browser = inAppBrowser(ua)

  if (installed) return guide ? <p className="text-center text-[#2F4A3D]">{t('install_already')}</p> : null

  const primary = platform === 'ios' ? 'ios' : 'android'
  const other = primary === 'ios' ? 'android' : 'ios'
  const both = guide || platform === 'desktop'

  function toggle(phone: Phone) {
    if (phone === 'android' && platform === 'android' && available && browser !== 'android-webview') {
      void install().catch(() => {
        console.warn('The app install prompt failed.')
        setExpanded((current) => ({ ...current, android: true }))
      })
      return
    }
    if (guide) {
      document.getElementById(key + phone)?.focus()
      return
    }
    setExpanded((current) => ({ ...current, [phone]: !current[phone] }))
  }

  function option(phone: Phone) {
    const open = guide || expanded[phone]
    const embedded = browser === (phone === 'ios' ? 'ios-webview' : 'android-webview')
    return <div key={phone} className="min-w-0">
      <button type="button" aria-expanded={open} aria-controls={key + phone} onClick={() => toggle(phone)}
        className={'flex min-h-14 w-full items-center justify-center gap-2 rounded-xl px-3 py-2 font-semibold leading-tight text-white ' + focus
          + (phone === 'android' ? ' bg-[#2F4A3D] hover:bg-[#253D32]' : ' bg-[#1A1C19] hover:bg-[#343832]')}>
        <InstallGlyph phone={phone} />
        <span>{t(label[phone])}</span>
      </button>
      {embedded && <div className="mt-3 space-y-1 rounded-xl bg-[#F1DEAD] p-3 text-sm text-[#41361F]" role="note">
        <p className="font-bold">{t(phone === 'ios' ? 'install_open_safari' : 'install_open_chrome')}</p>
        <p className="select-all break-all">{installAddress}</p>
      </div>}
      <InstallSteps phone={phone} panelId={key + phone} open={open} language={language}
        shareMenu={platform === 'ios' && /CriOS\/|FxiOS\//i.test(ua) && !embedded} />
    </div>
  }

  const Heading = guide ? 'h1' : 'h2'
  return <section aria-labelledby={key + '-title'}
    className={'space-y-4 rounded-xl border border-[#C3C8C2] bg-white p-5 text-[#1A1C19] shadow-sm sm:p-6 ' + className}>
    {guide && <img src={logo} alt="Mr Brush & Co." className="mx-auto size-20 object-contain" />}
    <div className={guide ? 'text-center' : ''}>
      <Heading id={key + '-title'} className="font-['Poppins',sans-serif] text-xl font-semibold">{t('install_card_title')}</Heading>
      <p className="mt-1 text-sm text-[#434844]">{t('install_card_intro')}</p>
    </div>
    <div className={both ? 'grid items-start gap-3 sm:grid-cols-2' : 'space-y-3'}>
      {option(primary)}
      {both ? option(other) : <>
        <button type="button" aria-expanded={otherVisible} aria-controls={key + '-other'}
          className={'min-h-11 rounded px-1 text-sm font-semibold text-[#2F4A3D] underline underline-offset-4 ' + focus}
          onClick={() => {
            if (!otherVisible) setExpanded((current) => ({ ...current, [other]: true }))
            setOtherVisible(!otherVisible)
          }}>{t('install_other_phone')}</button>
        <div id={key + '-other'} hidden={!otherVisible}>{option(other)}</div>
      </>}
    </div>
    {platform === 'desktop' && <figure className="hidden flex-col items-center gap-1 text-center lg:flex">
      <img src="/install-qr.svg" width="104" height="104" alt={t('install_qr_alt')} />
      <figcaption className="break-all text-xs text-[#434844]">{installAddress}</figcaption>
    </figure>}
    {!guide && <Link to="/install" className={'inline-block rounded text-sm font-semibold text-[#2F4A3D] underline underline-offset-4 ' + focus}>
      {t('install_guide_link')}
    </Link>}
  </section>
}
