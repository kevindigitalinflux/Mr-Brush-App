import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { WorkersInvites } from '../../components/invites/WorkersInvites'
import { useTranslation } from '../../lib/useTranslation'
import { SupervisorNav } from '../../components/supervisor/SupervisorNav'
import { SupervisorDesktopSidebar } from '../../components/supervisor/SupervisorDesktopSidebar'
import { useIsDesktop } from '../../hooks/useIsDesktop'
import { useSupervisorCleanerPhotos } from '../../hooks/useSupervisorCleanerPhotos'
import { useWorkersData } from '../../components/supervisor/useWorkersData'
import { WorkerRow } from '../../components/supervisor/WorkerRow'

/** Lists people and staff invitation actions for the current supervisor. */
export function Workers() {
  const t = useTranslation()
  const navigate = useNavigate()
  const desktop = useIsDesktop()
  const { workers, loading, error, load } = useWorkersData()
  const [search, setSearch] = useState('')
  const photos = useSupervisorCleanerPhotos(workers.filter(worker => worker.role !== 'supervisor').map(worker => worker.id))
  const query = search.trim().toLowerCase()
  const filtered = workers.filter(worker => worker.full_name.toLowerCase().includes(query) || worker.display_id.toLowerCase().includes(query))
  return <div className={desktop ? 'min-h-screen bg-[#F4F4EE]' : 'fixed inset-0 overflow-y-auto bg-[#F4F4EE]'}>
    {desktop && <SupervisorDesktopSidebar active="workers" />}
    <main className={desktop ? 'pl-60' : ''}>
      <div className={desktop ? 'mx-auto max-w-5xl px-10 py-10' : 'mx-auto max-w-[480px] px-6 pb-[100px] pt-10'}>
        <div className="mb-5 flex items-center justify-between gap-3">
          <h1 className="font-['Poppins',sans-serif] text-[32px] font-bold text-[#1A1C19]">{t('sv_workers_title')}</h1>
          <button onClick={() => navigate('/supervisor/absence')} className="min-h-12 rounded-xl border border-[#D0CFCA] bg-white px-3 text-sm font-semibold">{t('worker_absences')}</button>
        </div>
        <WorkersInvites workers={workers} photos={photos} onActivated={() => void load(true)} />
        <div className="space-y-3">
          <input type="search" value={search} onChange={event => setSearch(event.target.value)} aria-label={t('sv_search_workers')}
            placeholder={t('sv_search_workers')} className="min-h-12 w-full rounded-xl border border-[#D0CFCA] bg-white px-4 text-base" />
          {loading && <p role="status">{t('invite_loading')}</p>}
          {error && <p role="alert">{t('invite_error')}</p>}
          {!loading && !error && !filtered.length && <div className="rounded-xl border border-[#D0CFCA] bg-white p-5">
            <p className="font-semibold">{t(search ? 'sv_no_results' : 'sv_no_workers_yet')}</p>
            <p className="text-sm text-[#737874]">{t(search ? 'sv_no_results_body' : 'sv_no_workers_body')}</p>
          </div>}
          {filtered.map(worker => <WorkerRow key={worker.id} worker={worker} photo={photos[worker.id]} />)}
        </div>
      </div>
    </main>
    {!desktop && <SupervisorNav active="workers" />}
  </div>
}
