import { useId, useState, type ReactNode } from 'react'
import { useTranslation } from '../../lib/useTranslation'

export function InviteDisclosure({ title, description, storageKey, count, reset = false, children }: {
  title: string; description: string; storageKey: string; count?: number; reset?: boolean; children: ReactNode
}) {
  const t = useTranslation()
  const id = useId()
  const [open, setOpen] = useState(() => {
    try { return sessionStorage.getItem(storageKey) === 'true' } catch { return false }
  })
  function toggle() {
    setOpen(!open)
    try { sessionStorage.setItem(storageKey, String(!open)) } catch { /* storage unavailable */ }
  }
  return <section className="rounded-xl border border-[#D0CFCA] bg-white">
    <button type="button" aria-expanded={open} aria-controls={id} onClick={toggle}
      className="flex min-h-12 w-full items-start gap-3 rounded-xl p-4 text-left focus-visible:outline-2 focus-visible:outline-[#2F4A3D]">
      <span className="flex size-10 shrink-0 items-center justify-center rounded-full bg-[#E4EAE3] text-[#2F4A3D]">
        <svg width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          {reset ? <><rect x="4" y="10" width="16" height="11" rx="2" /><path d="M8 10V7a4 4 0 118 0v3M12 14v3" /></> : <><path d="M10 13a4 4 0 005.7 0l4-4a4 4 0 00-5.7-5.7l-2 2M14 11a4 4 0 00-5.7 0l-4 4a4 4 0 005.7 5.7l2-2" /></>}
        </svg>
      </span>
      <span className="min-w-0 flex-1">
        <span className="block font-['Poppins',sans-serif] text-base font-semibold text-[#1A1C19]">{title}</span>
        <span className="mt-1 block font-['Lato',sans-serif] text-sm text-[#434B4D]">{description}</span>
        {count !== undefined && <span className="mt-2 inline-block rounded-full bg-[#E4EAE3] px-2 py-1 text-xs font-semibold text-[#2F4A3D]">{t(count === 1 ? 'invite_link_count' : 'invite_links_count').replace('{count}', String(count))}</span>}
      </span>
      <span className="flex shrink-0 items-center gap-1 self-center text-sm font-semibold text-[#2F4A3D]">
        {t(open ? 'invite_hide' : 'invite_show')}
        <svg className={open ? 'rotate-180 transition-transform' : 'transition-transform'} width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><path d="m6 9 6 6 6-6" /></svg>
      </span>
    </button>
    <div id={id} hidden={!open} className="space-y-4 border-t border-[#D0CFCA] p-4">{children}</div>
  </section>
}
