import { Link } from 'react-router-dom'
import type { ReactNode } from 'react'
import { StaffAvatar } from '../StaffAvatar'
import { StarDisplay } from './StarDisplay'
import { useTranslation } from '../../lib/useTranslation'
import type { Worker } from './useWorkersData'

export function WorkerRow({ worker, photo, children }: { worker: Worker; photo?: string; children?: ReactNode }) {
  const t = useTranslation()
  const role = worker.role === 'supervisor' ? 'invite_supervisor' : worker.contract_type === 'replacement' || worker.role === 'replacement_cleaner' ? 'worker_cover' : 'worker_permanent'
  const status = worker.pending ? 'worker_pending' : !worker.is_active ? 'worker_inactive' : worker.current_zone ? 'sv_active_worker' : 'worker_active'
  return <Link to={'/supervisor/workers/' + worker.id} className="flex min-h-20 items-center gap-3 rounded-xl border border-[#D0CFCA] bg-white p-3 text-left focus-visible:outline-2 focus-visible:outline-[#2F4A3D]">
    <StaffAvatar name={worker.full_name} url={photo} size="h-12 w-12" />
    <div className="min-w-0 flex-1">
      <p className="break-words font-['Poppins',sans-serif] text-base font-semibold text-[#1A1C19]">{worker.full_name}</p>
      <p className="font-['Lato',sans-serif] text-sm text-[#737874]">{worker.display_id}{worker.current_zone ? ' · ' + worker.current_zone : ''}</p>
      <div className="mt-1 flex flex-wrap gap-1 text-xs font-semibold">
        <span className="rounded-full bg-[#F4F4EE] px-2 py-1 text-[#434B4D]">{t(role)}</span>
        <span className={'rounded-full px-2 py-1 ' + (worker.pending ? 'bg-[#B8A77A] text-[#1A1C19]' : worker.is_active ? 'bg-[#E4EAE3] text-[#2F4A3D]' : 'bg-[#E3E3DD] text-[#434B4D]')}>{t(status)}</span>
      </div>
      {worker.avg_rating !== null && <StarDisplay value={worker.avg_rating} size="sm" />}
      {children}
    </div>
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#737874" strokeWidth="2" aria-hidden="true"><path d="m9 18 6-6-6-6" /></svg>
  </Link>
}
