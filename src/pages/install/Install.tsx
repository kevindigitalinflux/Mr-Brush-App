import { Link } from 'react-router-dom'
import { InstallCard } from '../../components/install/InstallCard'
import { readStoredLang } from '../../lib/languagePreference'
import { useTranslation } from '../../lib/useTranslation'

/** Public deep link for installing Mr Brush on a phone. */
export function Install() {
  const browser = navigator.language.toLowerCase().split('-')[0]
  const language = readStoredLang(browser === 'es' || browser === 'pt' ? browser : 'en')
  const t = useTranslation(language)
  return <main lang={language} className="min-h-screen bg-[#F4F4EE] px-5 py-12">
    <div className="mx-auto max-w-2xl space-y-5">
      <InstallCard guide language={language} />
      <div className="text-center">
        <Link to="/login" className="inline-flex min-h-11 items-center rounded px-3 font-semibold text-[#2F4A3D] underline underline-offset-4 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#2F4A3D]">
          {t('sign_in')}
        </Link>
      </div>
    </div>
  </main>
}
