import { useCallback, useEffect, useState } from 'react'
import { supabase } from './supabase'
import { guideAccessEnded, guidePhotoPaths } from './guidePolicy'
import { todayString } from './dateRange'
import type { Language } from './i18n'

export type GuideLang = 'en' | 'es'
export interface Loc { en: string; es: string }

export interface GuideStepData {
  t: Loc
  code?: string
  code_label?: Loc
  warn?: Loc
  photos?: string[]
  contact?: { name: string; phone: string; email: string }
}

export interface GuideSectionData {
  id: string
  facility_id: string
  sort: number
  slug: string
  title: Loc
  summary: Loc | null
  time_label: string | null
  steps: GuideStepData[]
}

/** Sections with sort >= this are the day's task list (tickable); earlier ones are "getting in" reference. */
export const TASK_SORT_START = 10

/** The guide only has English and Spanish text, so Portuguese users start in English. */
export function defaultGuideLang(appLang: Language): GuideLang {
  return appLang === 'es' ? 'es' : 'en'
}

/** Picks the text for a language, falling back to English. */
export function pick(loc: Loc | null | undefined, lang: GuideLang): string {
  return loc ? (loc[lang] || loc.en) : ''
}

const LANG_KEY = 'guide-lang'

export function readGuideLang(appLang: Language): GuideLang {
  try {
    const v = localStorage.getItem(LANG_KEY)
    if (v === 'en' || v === 'es') return v
  } catch (err) { console.error('guide lang read failed', err) }
  return defaultGuideLang(appLang)
}

export function saveGuideLang(lang: GuideLang) {
  try { localStorage.setItem(LANG_KEY, lang) } catch (err) { console.error('guide lang save failed', err) }
}

export class GuideAccessError extends Error {}

export async function readGuideSections(signal: AbortSignal) {
  const { data, error, status } = await supabase.from('facility_guide_sections')
    .select('id, facility_id, sort, slug, title, summary, time_label, steps').order('sort').abortSignal(signal)
  if (guideAccessEnded(status)) throw new GuideAccessError()
  if (error) throw new Error('Guide sections could not be read')
  return (data ?? []) as GuideSectionData[]
}

export async function readGuidePhotoUrls(sections: GuideSectionData[]) {
  const paths = guidePhotoPaths(sections)
  if (!paths.length) return {}
  const { data, error } = await supabase.storage.from('facility-guide').createSignedUrls(paths, 3600)
  if (error) {
    const status = error.status ?? Number(error.statusCode)
    if (guideAccessEnded(status)) throw new GuideAccessError()
    throw new Error('Guide photos could not be signed')
  }
  const urls: Record<string, string> = {}
  for (const item of data ?? []) if (item.path && item.signedUrl) urls[item.path] = item.signedUrl
  return urls
}

type OnlineGuide = {
  sections: GuideSectionData[]
  photoUrls: Record<string, string>
  loading: boolean
  photosPending: boolean
  error: boolean
}
const initial: OnlineGuide = { sections: [], photoUrls: {}, loading: true, photosPending: true, error: false }

/** Loads the live guide and signs its photos under the current user's permissions. */
export function useFacilityGuide(userId: string | undefined) {
  const [state, setState] = useState<{ id: string; data: OnlineGuide }>()
  useEffect(() => {
    if (!userId) return
    const id = userId
    const controller = new AbortController()
    const { signal } = controller
    const publish = (data: OnlineGuide) => { if (!signal.aborted) setState({ id, data }) }
    async function load() {
      let sections: GuideSectionData[]
      try {
        sections = await readGuideSections(signal)
      } catch {
        if (!signal.aborted) console.warn('Guide sections could not be read.')
        publish({ ...initial, loading: false, error: true })
        return
      }
      publish({ ...initial, sections, loading: false })
      if (signal.aborted) return
      try {
        const photoUrls = await readGuidePhotoUrls(sections)
        publish({ ...initial, sections, photoUrls, loading: false, photosPending: false })
      } catch {
        if (!signal.aborted) console.warn('Guide photos could not be signed.')
        publish({ ...initial, sections, loading: false, photosPending: false })
      }
    }
    void load()
    return () => controller.abort()
  }, [userId])
  return state?.id === userId ? state?.data ?? initial : initial
}

/** Per-device, per-day tick state for the task list. Resets automatically each day. */
export function useGuideChecks(userId: string | undefined) {
  const key = `guide-done:${userId ?? 'x'}:${todayString()}`
  const [state, setState] = useState(() => ({ key, done: readDone(key) }))
  // If the day or user changed since the state was stored, read that key fresh.
  const done = state.key === key ? state.done : readDone(key)

  const toggle = useCallback((id: string) => {
    setState((prev) => {
      const next = new Set(prev.key === key ? prev.done : readDone(key))
      if (next.has(id)) next.delete(id); else next.add(id)
      try { localStorage.setItem(key, JSON.stringify([...next])) } catch (err) { console.error('guide checks save failed', err) }
      return { key, done: next }
    })
  }, [key])

  return { done, toggle }
}

function readDone(key: string): Set<string> {
  try {
    const raw = localStorage.getItem(key)
    return new Set(raw ? (JSON.parse(raw) as string[]) : [])
  } catch (err) {
    console.error('guide checks read failed', err)
    return new Set()
  }
}
