import { useEffect, useRef, useState } from 'react'
import { useApp } from '../context/AppContext'
import { gsap } from '../lib/gsap'
import type { Language } from '../lib/i18n'
import { useTranslation } from '../lib/useTranslation'
import { HeaderGlobe, HeaderIconButton } from './HeaderIconButton'

const LANG_OPTIONS: { code: Language; label: string; flag: string }[] = [
  { code: 'en', label: 'English', flag: '🇬🇧' },
  { code: 'es', label: 'Español', flag: '🇪🇸' },
  { code: 'pt', label: 'Português', flag: '🇧🇷' },
]

function CheckSmall() {
  return (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path d="M5 12l5 5L20 7" stroke="#B8A77A" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  )
}

/** Lets portal users change their language from the header. */
export function LanguageDropdown({ desktop }: { desktop: boolean }) {
  const t = useTranslation()
  const { language, setLanguage } = useApp()
  const [open, setOpen] = useState(false)
  const containerRef = useRef<HTMLDivElement>(null)
  const dropdownRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (dropdownRef.current && open) {
      gsap.fromTo(dropdownRef.current, { opacity: 0, scale: 0.92, y: -8 }, { opacity: 1, scale: 1, y: 0, duration: 0.2, ease: 'power2.out' })
    }
  }, [open])

  useEffect(() => {
    function onClickOutside(e: MouseEvent) {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) setOpen(false)
    }
    document.addEventListener('mousedown', onClickOutside)
    return () => document.removeEventListener('mousedown', onClickOutside)
  }, [])

  return (
    <div ref={containerRef} className="relative z-50 shrink-0" onKeyDown={(event) => {
      if (event.key !== 'Escape' || !open) return
      setOpen(false)
      containerRef.current?.querySelector('button')?.focus()
    }}>
      <HeaderIconButton onClick={() => setOpen((p) => !p)} aria-label={t('sv_language_label')} aria-expanded={open}>
        <HeaderGlobe />
      </HeaderIconButton>
      {open && (
        <div ref={dropdownRef} className={`absolute top-12 min-w-[160px] overflow-hidden rounded-[12px] border border-[#D0CFCA] bg-white shadow-lg ${desktop ? 'right-0 origin-top-right' : 'left-0 origin-top-left'}`}>
          {LANG_OPTIONS.map((opt) => (
            <button key={opt.code} onClick={() => { setLanguage(opt.code); setOpen(false) }}
              aria-pressed={language === opt.code}
              className="w-full flex items-center justify-between gap-3 px-4 py-3 hover:bg-[#F4F4EE] transition-colors cursor-pointer">
              <div className="flex items-center gap-2">
                <span className="text-lg leading-none">{opt.flag}</span>
                <span className="font-['Poppins',sans-serif] font-semibold text-[14px] text-[#1A1C19]">{opt.label}</span>
              </div>
              {language === opt.code && <CheckSmall />}
            </button>
          ))}
        </div>
      )}
    </div>
  )
}
