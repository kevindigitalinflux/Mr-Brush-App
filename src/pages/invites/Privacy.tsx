import { Link } from 'react-router-dom'
import { PrivacyContent } from '../../components/invites/PrivacyContent'
import { useTranslation } from '../../lib/useTranslation'

export function Privacy() {
  const t = useTranslation()
  return <main className="min-h-screen bg-[#F4F4EE] px-5 py-8">
    <article className="mx-auto max-w-2xl space-y-4 rounded-xl bg-white p-6 text-[#1A1C19]">
      <PrivacyContent />
      <Link to="/login" className="underline">{t('sign_in')}</Link>
    </article>
  </main>
}
