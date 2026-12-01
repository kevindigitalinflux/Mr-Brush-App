import { useId, useState, type ReactNode } from 'react'
import { coverCard } from './coverStyles'

/** Keeps the person’s disclosure separate from any selection control. */
export function CoverPersonRow({ name, kind, summary, leading, score, children }: {
  name: string; kind: string; summary: string; leading?: ReactNode; score?: ReactNode; children: ReactNode
}) {
  const [expanded, setExpanded] = useState(false)
  const detailsId = useId()

  return (
    <li className={coverCard}>
      <div className="flex items-start">
        {leading}
        <button type="button" aria-expanded={expanded} aria-controls={detailsId}
          className="flex min-h-14 min-w-0 flex-1 items-center gap-3 rounded-[12px] px-4 py-3 text-left hover:bg-[#F4F4EE]"
          onClick={() => setExpanded(!expanded)}>
          <span className="min-w-0 flex-1 break-words">
            <span className="block font-semibold text-[#1A1C19]">{name}</span>
            <span className="block text-sm text-[#434B4D]">{kind} · {summary}</span>
          </span>
          {score}
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" aria-hidden="true"
            className={`shrink-0 text-[#434B4D] ${expanded ? 'rotate-180' : ''}`}>
            <path d="m6 9 6 6 6-6" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        </button>
      </div>
      <div id={detailsId} hidden={!expanded} className="space-y-3 border-t border-[#D0CFCA] px-4 py-4 sm:px-6">
        {children}
      </div>
    </li>
  )
}
