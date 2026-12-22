import { Link } from 'react-router-dom'
import { privacyText } from './privacyText'
import { useTranslation } from '../../lib/useTranslation'

export function Privacy() {
  const t = useTranslation()
  return <main className="min-h-screen bg-[#F4F4EE] px-5 py-8">
    <article className="mx-auto max-w-2xl space-y-4 rounded-xl bg-white p-6 text-[#1A1C19]">
      {privacyText.split('\n').filter(Boolean).map((line, index) => line.startsWith('## ')
        ? <h2 className="text-lg font-bold" key={index}>{line.slice(3)}</h2>
        : line.startsWith('# ') ? <h1 className="text-2xl font-bold" key={index}>{line.slice(2)}</h1>
        : <p key={index} className="leading-relaxed">{line.startsWith('- ') ? '• ' + line.slice(2) : line}</p>)}
      <Link to="/login" className="underline">{t('sign_in')}</Link>
    </article>
  </main>
}
