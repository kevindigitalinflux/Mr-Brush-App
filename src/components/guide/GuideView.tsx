import { useState } from 'react'
import { useApp } from '../../context/AppContext'
import { useTranslation } from '../../lib/useTranslation'
import { useCleanerGuide } from '../../hooks/useCleanerGuide'
import { canSaveGuide } from '../../lib/guidePolicy'
import type { GuidePhotoBytes } from '../../lib/guidePhotoBytes'
import { GuideSection } from './GuideSection'
import { readGuideLang, saveGuideLang, TASK_SORT_START, useFacilityGuide, useGuideChecks } from '../../lib/facilityGuide'
import type { GuideLang } from '../../lib/facilityGuide'

const LANG_BUTTONS: { code: GuideLang; label: string }[] = [
  { code: 'en', label: 'English' },
  { code: 'es', label: 'Español' },
]

function Notice({ title, body }: { title: string; body: string }) {
  return (
    <div className="bg-white border border-[#D0CFCA] rounded-[12px] p-8 flex flex-col items-center gap-2 text-center">
      <p className="font-['Poppins',sans-serif] font-semibold text-lg text-[#1A1C19]">{title}</p>
      <p className="font-['Lato',sans-serif] text-sm text-[#434B4D]">{body}</p>
    </div>
  )
}

/** Shows the facility guide with optional daily checks for staff. */
export function GuideView() {
  const { user } = useApp()
  if (user && canSaveGuide(user)) return <OfflineGuide key={user.id} id={user.id} />
  return <OnlineGuide key={user?.id} id={user?.id} writable={user?.role !== 'client'} />
}

type Checks = ReturnType<typeof useGuideChecks>
type GuideData = ReturnType<typeof useFacilityGuide> & {
  savedPhotos?: Record<string, GuidePhotoBytes>
  offlineSince?: number
  expired?: boolean
}

function OfflineGuide({ id }: { id: string }) {
  const checks = useGuideChecks(id)
  const guide = useCleanerGuide(id)
  return <GuideContent checks={checks} data={{
    ...guide, loading: guide.waiting, error: guide.source === 'error',
    offlineSince: guide.source === 'saved' ? guide.savedAt : undefined,
  }} />
}

function OnlineGuide({ id, writable }: { id?: string; writable: boolean }) {
  const checks = useGuideChecks(id)
  const data = useFacilityGuide(id)
  return <GuideContent checks={writable ? checks : undefined} data={data} />
}

function GuideContent({ checks, data }: { checks?: Checks; data: GuideData }) {
  const { language } = useApp()
  const t = useTranslation()
  const { sections, photoUrls, loading, error, savedPhotos, photosPending, offlineSince, expired } = data
  const [noticeDate, setNoticeDate] = useState<number>()
  if (offlineSince !== undefined && offlineSince !== noticeDate) setNoticeDate(offlineSince)
  const [lang, setLang] = useState<GuideLang>(() => checks ? readGuideLang(language) : 'en')

  function chooseLang(code: GuideLang) {
    setLang(code)
    if (checks) saveGuideLang(code)
  }

  const access = sections.filter((s) => s.sort < TASK_SORT_START)
  const tasks = sections.filter((s) => s.sort >= TASK_SORT_START)
  const render = (list: typeof sections) => list.map((s) => (
    <GuideSection key={s.id} section={s} lang={lang} checks={checks} photoUrls={photoUrls}
      savedPhotos={savedPhotos} photosPending={photosPending} doneLabel={t('guide_done_label')} />
  ))

  if (loading) return <div className="flex flex-col gap-3">{[1, 2, 3].map((i) => <div key={i} className="h-[72px] bg-white border border-[#D0CFCA] rounded-[12px] animate-pulse" />)}</div>
  if (error && expired) return <Notice title={t('guide_expired_title')} body={t('guide_expired_body')} />
  if (error) return <Notice title={t('guide_error_title')} body={t('guide_error_body')} />
  if (sections.length === 0) return <Notice title={t('guide_empty_title')} body={t('guide_empty_body')} />

  return (
    <div className="flex flex-col gap-6">
      {/* Once shown, the notice keeps its space so the page does not jump when the live guide arrives. */}
      {noticeDate !== undefined && <p role="status" aria-hidden={offlineSince === undefined}
        className={`rounded-lg bg-[#F1DEAD] px-3 py-2 text-sm text-[#6F613A] ${offlineSince === undefined ? 'invisible' : ''}`}>
        {t('guide_offline_saved').replace('{date}', new Intl.DateTimeFormat(language === 'en' ? 'en-GB' : language, {
          dateStyle: 'medium',
        }).format(noticeDate))}
      </p>}
      <div className="flex gap-2" role="group" aria-label={t('guide_language')}>
        {LANG_BUTTONS.map((b) => (
          <button key={b.code} onClick={() => chooseLang(b.code)} aria-pressed={lang === b.code}
            className={`h-10 px-4 rounded-[12px] font-['Poppins',sans-serif] font-semibold text-sm cursor-pointer border ${lang === b.code ? 'bg-[#1A1C19] text-white border-[#1A1C19]' : 'bg-white text-[#434B4D] border-[#D0CFCA]'}`}>
            {b.label}
          </button>
        ))}
      </div>

      <div className="flex flex-col gap-3">
        <h2 className="font-['Poppins',sans-serif] font-semibold text-xl text-[#1A1C19]">{t('guide_group_access')}</h2>
        {render(access)}
      </div>

      <div className="flex flex-col gap-3">
        <h2 className="font-['Poppins',sans-serif] font-semibold text-xl text-[#1A1C19]">{t('guide_group_tasks')}</h2>
        {checks && <GuideProgress tasks={tasks} done={checks.done} label={t('guide_progress')} />}
        {render(tasks)}
      </div>

    </div>
  )
}

function GuideProgress({ tasks, done, label }: {
  tasks: ReturnType<typeof useFacilityGuide>['sections']; done: Set<string>; label: string
}) {
  const totalSteps = tasks.reduce((n, s) => n + s.steps.length, 0)
  const doneSteps = tasks.reduce((n, s) => n + s.steps.filter((_, i) => done.has(`${s.slug}:${i}`)).length, 0)
  const pct = totalSteps > 0 ? Math.round((doneSteps / totalSteps) * 100) : 0
  return (
    <div className="bg-white border border-[#D0CFCA] rounded-[12px] p-4 flex flex-col gap-2">
      <div className="flex justify-between font-['Lato',sans-serif] text-sm text-[#434B4D]">
        <span>{label}</span><span className="font-bold">{doneSteps}/{totalSteps}</span>
      </div>
      <div className="h-2 rounded-full bg-[#E3E3DD] overflow-hidden" role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100}>
        <div className="h-full bg-[#2F4A3D] transition-all" style={{ width: `${pct}%` }} />
      </div>
    </div>
  )
}
