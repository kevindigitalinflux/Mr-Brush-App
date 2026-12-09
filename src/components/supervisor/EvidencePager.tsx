import { useTranslation } from '../../lib/useTranslation'

export const EVIDENCE_PAGE_SIZE = 5

/** Paginates one cleaner’s submissions in groups of five. */
export function EvidencePager({ total, page, onPage }: { total: number; page: number; onPage: (p: number) => void }) {
  const t = useTranslation()
  const pages = Math.ceil(total / EVIDENCE_PAGE_SIZE)
  if (pages <= 1) return null
  const from = page * EVIDENCE_PAGE_SIZE + 1
  const to   = Math.min((page + 1) * EVIDENCE_PAGE_SIZE, total)

  return (
    <div className="flex flex-wrap items-center justify-between gap-2 pt-5 mt-2 border-t border-[#E3E3DD]">
      <span className="font-['Lato',sans-serif] text-[12px] text-[#737874]">
        {t('sv_evidence_page_range').replace('{from}', String(from)).replace('{to}', String(to)).replace('{total}', String(total))}
      </span>
      <div className="flex flex-wrap items-center gap-1">
        <button
          onClick={() => onPage(page - 1)}
          disabled={page === 0}
          aria-label={t('sv_evidence_previous_page')}
          className="w-8 h-8 flex items-center justify-center rounded-[6px] border border-[#D5D5CF] bg-white disabled:opacity-30 hover:border-[#B8A77A] transition-colors"
        >
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" aria-hidden="true">
            <path d="M15 18l-6-6 6-6" stroke="#1A1C19" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        </button>
        {Array.from({ length: pages }, (_, i) => (
          <button
            key={i}
            onClick={() => onPage(i)}
            aria-current={i === page ? 'page' : undefined}
            className={[
              "w-8 h-8 rounded-[6px] font-['Lato',sans-serif] font-bold text-[13px] border transition-colors",
              i === page
                ? 'bg-[#1A1C19] border-[#1A1C19] text-white'
                : 'bg-white border-[#D5D5CF] text-[#1A1C19] hover:border-[#B8A77A]',
            ].join(' ')}
          >
            {i + 1}
          </button>
        ))}
        <button
          onClick={() => onPage(page + 1)}
          disabled={page === pages - 1}
          aria-label={t('sv_evidence_next_page')}
          className="w-8 h-8 flex items-center justify-center rounded-[6px] border border-[#D5D5CF] bg-white disabled:opacity-30 hover:border-[#B8A77A] transition-colors"
        >
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" aria-hidden="true">
            <path d="M9 18l6-6-6-6" stroke="#1A1C19" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        </button>
      </div>
    </div>
  )
}
