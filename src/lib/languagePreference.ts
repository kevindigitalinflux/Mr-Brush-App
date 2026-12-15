import type { Language } from './i18n'

export const LANG_KEY = 'mr_brush_lang'

/** Reads the saved app preference with an optional route-specific fallback. */
export function readStoredLang(fallback: Language = 'en'): Language {
  try {
    const v = localStorage.getItem(LANG_KEY)
    if (v === 'en' || v === 'es' || v === 'pt') return v
  } catch { /* ignore */ }
  return fallback
}
