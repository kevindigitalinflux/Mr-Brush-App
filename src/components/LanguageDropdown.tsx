import { useEffect, useRef, useState } from 'react'
import { useApp } from '../context/AppContext'
import { gsap } from '../lib/gsap'
import type { Language } from '../lib/i18n'
import { useTranslation } from '../lib/useTranslation'

const LANG_OPTIONS: { code: Language; label: string; flag: string }[] = [
  { code: 'en', label: 'English', flag: '🇬🇧' },
  { code: 'es', label: 'Español', flag: '🇪🇸' },
  { code: 'pt', label: 'Português', flag: '🇧🇷' },
]

function GlobeIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <circle cx="12" cy="12" r="10" stroke="#434844" strokeWidth="2" />
      <path d="M2 12h20M12 2a15.3 15.3 0 0 1 4 10 15.3 15.3 0 0 1-4 10 15.3 15.3 0 0 1-4-10 15.3 15.3 0 0 1 4-10z" stroke="#434844" strokeWidth="2" strokeLinecap="round" />
    </svg>
  )
}

function CheckSmall() {
  return (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path d="M5 12l5 5L20 7" stroke="#B8A77A" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  )
}

/** Lets portal users change their language from the header. */
export function LanguageDropdown() {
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
      <button onClick={() => setOpen((p) => !p)} aria-label={t('sv_language_label')} aria-expanded={open}
        className="w-10 h-10 rounded-full bg-white border border-[#C3C8C2] flex items-center justify-center cursor-pointer hover:bg-[#F4F4EE] transition-colors">
        <GlobeIcon />
      </button>
      {open && (
        <div ref={dropdownRef} className="absolute right-0 top-12 bg-white border border-[#D0CFCA] rounded-[12px] shadow-lg overflow-hidden min-w-[160px] origin-top-right">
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
