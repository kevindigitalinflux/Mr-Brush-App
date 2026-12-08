import { useCleanerGuide } from '../../hooks/useCleanerGuide'
import { useApp } from '../../context/AppContext'
import { useTranslation } from '../../lib/useTranslation'
import { guidePhotoPaths } from '../../lib/guidePolicy'

export function GuidePhoneStatus({ userId }: { userId: string }) {
  const { language } = useApp()
  const t = useTranslation()
  const { hasGuide, savedAt, savedPhotos, sections } = useCleanerGuide(userId)
  if (!hasGuide) return null

  const paths = guidePhotoPaths(sections)
  const count = paths.filter((path) => savedPhotos?.[path]).length
  const date = savedAt && new Intl.DateTimeFormat(language === 'en' ? 'en-GB' : language, {
    dateStyle: 'medium', timeStyle: 'short',
  }).format(savedAt)

  return <p role="status" className="text-sm text-[#434B4D]">
    {date ? t('guide_phone_ready').replace('{ready}', String(count)).replace('{total}', String(paths.length)).replace('{date}', date)
      : t('guide_phone_not_saved')}
  </p>
}
