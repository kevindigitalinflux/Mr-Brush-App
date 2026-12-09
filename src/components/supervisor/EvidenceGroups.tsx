import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { useSupervisorCleanerPhotos } from '../../hooks/useSupervisorCleanerPhotos'
import { evidenceGroupStartsOpen, evidenceWaitAge, groupEvidence, type EvidenceLog, type EvidenceGroup } from '../../lib/evidenceGroups'
import { gsap, useGSAP } from '../../lib/gsap'
import { useTranslation } from '../../lib/useTranslation'
import { CleanerCollapsibleBlock } from './CleanerCollapsibleBlock'
import { EvidenceScrollAnchor } from './EvidenceScrollAnchor'
import { EvidencePager, EVIDENCE_PAGE_SIZE } from './EvidencePager'

type RenderTicket = (log: EvidenceLog) => ReactNode

function CleanerEvidenceBlock({ group, photoUrl, now, jobView, expanded, onToggle, renderTicket }: {
  group: EvidenceGroup
  photoUrl?: string
  now: number
  jobView: boolean
  expanded: boolean
  onToggle: () => void
  renderTicket: RenderTicket
}) {
  const t = useTranslation()
  const [visited, setVisited] = useState(expanded)
  const [paging, setPaging] = useState({ length: group.logs.length, page: 0 })
  const headerRef = useRef<HTMLDivElement>(null)
  const ticketRef = useRef<HTMLDivElement>(null)
  const count = group.logs.length
  const page = paging.length === count ? paging.page : 0
  if (paging.length !== count) setPaging({ length: count, page: 0 })

  useGSAP(() => {
    if (expanded && !window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      gsap.from('.evidence-ticket', { y: 10, duration: 0.25, stagger: 0.04, ease: 'power3.out' })
    }
  }, { scope: ticketRef, dependencies: [expanded, page], revertOnUpdate: true })

  const countKey = jobView
    ? (count === 1 ? 'sv_evidence_one_submission' : 'sv_evidence_submissions')
    : (count === 1 ? 'sv_evidence_one_waiting' : 'sv_evidence_waiting')
  const name = group.logs[0].cleaner_name ?? t('staff_name_unavailable')
  const age = group.oldestWaitingAt === null ? null : evidenceWaitAge(group.oldestWaitingAt, now, t)

  return (
    <div ref={headerRef}>
      <CleanerCollapsibleBlock name={name} photoUrl={photoUrl} expanded={expanded}
        onToggle={() => { setVisited(true); onToggle() }}
        summary={
          <span className="block text-right">
            <span className="block font-bold">{t(countKey).replace('{count}', String(count))}</span>
            {age && <span className="block">{t('sv_evidence_oldest').replace('{age}', age)}</span>}
          </span>
        }>
        {(expanded || visited) && <>
          <div ref={ticketRef} className="flex flex-col gap-5">
            {group.logs.slice(page * EVIDENCE_PAGE_SIZE, (page + 1) * EVIDENCE_PAGE_SIZE).map((log) => (
              <div key={log.id} data-evidence-anchor>{renderTicket(log)}</div>
            ))}
          </div>
          <EvidencePager total={count} page={page} onPage={(nextPage) => {
            setPaging({ length: count, page: nextPage })
            headerRef.current?.querySelector('button')?.scrollIntoView({ block: 'nearest' })
          }} />
        </>}
      </CleanerCollapsibleBlock>
    </div>
  )
}

/** Gives each cleaner independent expansion and paging state while evidence refreshes. */
export function EvidenceGroups({ logs, jobView, renderTicket }: {
  logs: EvidenceLog[]
  jobView: boolean
  renderTicket: RenderTicket
}) {
  const groups = useMemo(() => groupEvidence(logs), [logs])
  const photos = useSupervisorCleanerPhotos(groups.map((group) => group.cleanerId).filter(Boolean))
  const [now, setNow] = useState(Date.now)
  const [expansion, setExpansion] = useState(() => ({
    groups,
    byId: new Map(groups.map(({ cleanerId }) => [cleanerId, evidenceGroupStartsOpen(groups.length)])),
  }))
  if (expansion.groups !== groups) {
    const byId = new Map(expansion.byId)
    for (const { cleanerId } of groups) {
      if (!byId.has(cleanerId)) byId.set(cleanerId, evidenceGroupStartsOpen(groups.length))
    }
    setExpansion({ groups, byId })
  }
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 60_000)
    return () => clearInterval(timer)
  }, [])

  return (
    <EvidenceScrollAnchor logs={logs}>
      {groups.map((group) => {
        const open = expansion.byId.get(group.cleanerId) ?? evidenceGroupStartsOpen(groups.length)
        return (
          <CleanerEvidenceBlock key={group.cleanerId} group={group} jobView={jobView} now={now}
            photoUrl={photos[group.cleanerId]} expanded={open} renderTicket={renderTicket}
            onToggle={() => setExpansion((previous) => ({
              groups,
              byId: new Map(previous.byId).set(group.cleanerId, !open),
            }))} />
        )
      })}
    </EvidenceScrollAnchor>
  )
}
