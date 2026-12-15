import { useApp } from '../context/AppContext'
import { strings, type Language } from './i18n'

/** Returns a `t(key)` function scoped to the current app language, with English fallback. */
export function useTranslation(override?: Language) {
  const { language } = useApp()
  return (key: string): string => strings[override ?? language]?.[key] ?? strings['en'][key] ?? key
}
