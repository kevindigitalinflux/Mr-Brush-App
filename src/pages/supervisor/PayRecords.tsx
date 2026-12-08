import { useAppUpdateWork } from '../../hooks/useAppUpdateWork'
import { useCallback, useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useApp } from '../../context/AppContext'
import { supabase } from '../../lib/supabase'
import { monthRange, todayString } from '../../lib/dateRange'
import { SupervisorDesktopSidebar } from '../../components/supervisor/SupervisorDesktopSidebar'
import { SupervisorNav } from '../../components/supervisor/SupervisorNav'
import { useIsDesktop } from '../../hooks/useIsDesktop'

// ─── Types ────────────────────────────────────────────────────────────────────

interface PayRecord {
  id: string
  shiftDate: string
  cleanerName: string
  facilityName: string
  roleType: 'cleaner' | 'supervisor'
  hoursWorked: number
  hourlyRate: number
  grossPay: number
  isReplacement: boolean
  status: 'draft' | 'confirmed' | 'paid'
}

interface CleanerOption { id: string; name: string; displayId: string }
interface JobOption { id: string; facilityId: string; facilityName: string; scheduledDate: string }

interface LogForm {
  cleanerId: string
  jobId: string
  roleType: 'cleaner' | 'supervisor'
  hoursWorked: string
  hourlyRate: string
  notes: string
  saving: boolean
  error: string | null
}

const BLANK_FORM: LogForm = {
  cleanerId: '', jobId: '', roleType: 'cleaner',
  hoursWorked: '', hourlyRate: '', notes: '',
  saving: false, error: null,
}

// ─── Helpers ──────────────────────────────────────────────────────────────────

function fmtDate(iso: string) {
  return new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })
}

async function lookupRate(facilityId: string, roleType: string): Promise<number | null> {
  const today = todayString()
  const { data } = await supabase
    .from('facility_rates')
    .select('hourly_rate')
    .eq('facility_id', facilityId)
    .eq('role_type', roleType)
    .lte('effective_from', today)
    .order('effective_from', { ascending: false })
    .limit(1)
  const row = (data ?? [])[0] as { hourly_rate: number } | undefined
  return row ? Number(row.hourly_rate) : null
}

// ─── Data hook ────────────────────────────────────────────────────────────────

function usePayData(filterCleaner: string, filterMonth: string) {
  const { user } = useApp()
  const [loading, setLoading] = useState(true)
  const [records, setRecords] = useState<PayRecord[]>([])
  const [cleaners, setCleaners] = useState<CleanerOption[]>([])
  const [facilityIds, setFacilityIds] = useState<string[]>([])

  const load = useCallback(async () => {
    if (!user) return
    setLoading(true)

    const { data: sfRows } = await supabase
      .from('supervisor_facilities')
      .select('facility_id')
      .eq('profile_id', user.id)

    const assignedFacilityIds = [...new Set((sfRows ?? []).map((r) => (r as { facility_id: string }).facility_id))]
    setFacilityIds(assignedFacilityIds)

    if (assignedFacilityIds.length === 0) { setRecords([]); setCleaners([]); setLoading(false); return }

    const { data: cRows } = await supabase
      .from('profiles')
      .select('id, display_id, full_name')
      .eq('company_id', user.company_id)
      .eq('role', 'cleaner')
      .eq('is_active', true)
      .order('full_name')

    setCleaners((cRows ?? []).map((c) => {
      const r = c as { id: string; display_id: string; full_name: string | null }
      return { id: r.id, displayId: r.display_id, name: r.full_name ?? r.display_id }
    }))

    type PRRow = { id: string; shift_date: string; cleaner_id: string; facility_id: string; role_type: string; hours_worked: string; hourly_rate: string; gross_pay: string; is_replacement: boolean; status: string }

    let q = supabase
      .from('pay_records')
      .select('id, shift_date, cleaner_id, facility_id, role_type, hours_worked, hourly_rate, gross_pay, is_replacement, status')
      .eq('company_id', user.company_id)
      .in('facility_id', assignedFacilityIds)
      .order('shift_date', { ascending: false })
      .limit(200)

    if (filterCleaner) q = q.eq('cleaner_id', filterCleaner)
    if (filterMonth) {
      const { start, end } = monthRange(filterMonth)
      q = q.gte('shift_date', start).lte('shift_date', end)
    }

    const { data: prRows } = await q
    const rows = (prRows ?? []) as PRRow[]

    if (rows.length === 0) { setRecords([]); setLoading(false); return }

    const cleanerIds = [...new Set(rows.map((r) => r.cleaner_id))]
    const facilityIds = [...new Set(rows.map((r) => r.facility_id))]

    const [{ data: pRows }, { data: fRows }] = await Promise.all([
      supabase.from('profiles').select('id, display_id, full_name').in('id', cleanerIds),
      supabase.from('facilities').select('id, name').in('id', facilityIds),
    ])

    const pMap: Record<string, string> = {}
    for (const p of (pRows ?? [])) {
      const r = p as { id: string; display_id: string; full_name: string | null }
      pMap[r.id] = r.full_name ?? r.display_id
    }
    const fMap: Record<string, string> = {}
    for (const f of (fRows ?? [])) {
      const r = f as { id: string; name: string }
      fMap[r.id] = r.name
    }

    setRecords(rows.map((r) => ({
      id: r.id,
      shiftDate: r.shift_date,
      cleanerName: pMap[r.cleaner_id] ?? 'Unknown',
      facilityName: fMap[r.facility_id] ?? 'Unknown site',
      roleType: r.role_type as 'cleaner' | 'supervisor',
      hoursWorked: Number(r.hours_worked),
      hourlyRate: Number(r.hourly_rate),
      grossPay: Number(r.gross_pay),
      isReplacement: r.is_replacement,
      status: (r.status ?? 'draft') as 'draft' | 'confirmed' | 'paid',
    })))

    setLoading(false)
  }, [user, filterCleaner, filterMonth])

  useEffect(() => { void load() }, [load])
  return { loading, records, cleaners, facilityIds, reload: load }
}

// ─── Job options hook (used inside modal) ─────────────────────────────────────

function useJobOptions(open: boolean, facilityIds: string[]) {
  const [jobs, setJobs] = useState<JobOption[]>([])
  const [loadingJobs, setLoadingJobs] = useState(false)

  useEffect(() => {
    if (!open || facilityIds.length === 0) return
    setLoadingJobs(true)
    async function load() {
      const { data: jRows } = await supabase
        .from('jobs')
        .select('id, facility_id, scheduled_date')
        .in('facility_id', facilityIds)
        .lte('scheduled_date', todayString())
        .order('scheduled_date', { ascending: false })
        .limit(60)

      const rows = (jRows ?? []) as { id: string; facility_id: string; scheduled_date: string }[]
      if (rows.length === 0) { setJobs([]); setLoadingJobs(false); return }

      const fIds = [...new Set(rows.map((r) => r.facility_id))]
      const { data: fRows } = await supabase.from('facilities').select('id, name').in('id', fIds)
      const fMap: Record<string, string> = {}
      for (const f of (fRows ?? [])) {
        const r = f as { id: string; name: string }
        fMap[r.id] = r.name
      }

      setJobs(rows.map((r) => ({
        id: r.id,
        facilityId: r.facility_id,
        facilityName: fMap[r.facility_id] ?? 'Unknown',
        scheduledDate: r.scheduled_date,
      })))
      setLoadingJobs(false)
    }
    void load()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, facilityIds.join(',')])

  return { jobs, loadingJobs }
}

// ─── Log Pay Modal ────────────────────────────────────────────────────────────

interface LogPayModalProps {
  cleaners: CleanerOption[]
  companyId: string
  facilityIds: string[]
  onClose: () => void
  onSaved: () => void
}

function LogPayModal({ cleaners, companyId, facilityIds, onClose, onSaved }: LogPayModalProps) {
  const { user } = useApp()
  const [form, setForm] = useState<LogForm>(BLANK_FORM)
  useAppUpdateWork(form.saving || !!(form.cleanerId || form.jobId || form.hoursWorked || form.hourlyRate || form.notes)
    || form.roleType !== BLANK_FORM.roleType)
  const { jobs, loadingJobs } = useJobOptions(true, facilityIds)

  function set<K extends keyof LogForm>(key: K, val: LogForm[K]) {
    setForm((f) => ({ ...f, [key]: val }))
  }

  // Auto-fill hourly rate when job or role type changes
  useEffect(() => {
    if (!form.jobId) return
    const job = jobs.find((j) => j.id === form.jobId)
    if (!job) return
    void lookupRate(job.facilityId, form.roleType).then((rate) => {
      if (rate !== null) setForm((f) => ({ ...f, hourlyRate: rate.toFixed(2) }))
    })
  }, [form.jobId, form.roleType, jobs])

  async function handleSave() {
    if (!user) return
    const hours = parseFloat(form.hoursWorked)
    const rate = parseFloat(form.hourlyRate)
    if (!form.cleanerId) { set('error', 'Select a cleaner.'); return }
    if (!form.jobId) { set('error', 'Select a job / shift.'); return }
    if (isNaN(hours) || hours <= 0) { set('error', 'Enter hours worked (greater than 0).'); return }
    if (isNaN(rate) || rate <= 0) { set('error', 'Enter an hourly rate (greater than £0.00).'); return }

    set('saving', true); set('error', null)
    const job = jobs.find((j) => j.id === form.jobId)

    const { error } = await supabase.from('pay_records').insert({
      cleaner_id: form.cleanerId,
      job_id: form.jobId,
      facility_id: job?.facilityId ?? '',
      shift_date: job?.scheduledDate ?? todayString(),
      role_type: form.roleType,
      hours_worked: hours,
      hourly_rate: rate,
      notes: form.notes.trim() || null,
      company_id: companyId,
    })

    if (error) {
      console.error('Failed to insert pay record:', error)
      const message = error.code === '23505'
        ? 'A pay record already exists for this cleaner and shift. Find it in the list (check the month filter) and edit it instead.'
        : 'Could not save. Try again.'
      setForm((f) => ({ ...f, saving: false, error: message }))
      return
    }
    onSaved()
  }

  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center p-4 bg-black/40">
      <div className="bg-white rounded-[16px] w-full max-w-md flex flex-col max-h-[92vh] shadow-xl">
        {/* Header */}
        <div className="flex items-center justify-between px-6 pt-5 pb-4 border-b border-[#E3E3DD] shrink-0">
          <h2 className="font-['Poppins',sans-serif] font-semibold text-[17px] text-[#1A1C19]">Log Pay Record</h2>
          <button onClick={onClose} className="w-8 h-8 flex items-center justify-center rounded-full hover:bg-[#F4F4EE] text-[#737874]">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none"><path d="M18 6L6 18M6 6l12 12" stroke="currentColor" strokeWidth="2" strokeLinecap="round"/></svg>
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 min-h-0 overflow-y-auto px-6 py-5 space-y-4">
          {/* Cleaner */}
          <div>
            <label className="block font-['Lato',sans-serif] text-[11px] font-bold uppercase tracking-[1px] text-[#737874] mb-1.5">Cleaner</label>
            <select
              value={form.cleanerId}
              onChange={(e) => set('cleanerId', e.target.value)}
              className="w-full h-10 rounded-[8px] border border-[#D5D5CF] bg-white px-3 font-['Lato',sans-serif] text-[14px] text-[#1A1C19] focus:outline-none focus:ring-2 focus:ring-[#B8A77A]"
            >
              <option value="">Select cleaner…</option>
              {cleaners.map((c) => <option key={c.id} value={c.id}>{c.name} ({c.displayId})</option>)}
            </select>
          </div>

          {/* Job / Shift */}
          <div>
            <label className="block font-['Lato',sans-serif] text-[11px] font-bold uppercase tracking-[1px] text-[#737874] mb-1.5">Job / Shift</label>
            {loadingJobs ? (
              <div className="h-10 rounded-[8px] bg-[#F4F4EE] animate-pulse" />
            ) : (
              <select
                value={form.jobId}
                onChange={(e) => set('jobId', e.target.value)}
                className="w-full h-10 rounded-[8px] border border-[#D5D5CF] bg-white px-3 font-['Lato',sans-serif] text-[14px] text-[#1A1C19] focus:outline-none focus:ring-2 focus:ring-[#B8A77A]"
              >
                <option value="">Select shift…</option>
                {jobs.map((j) => (
                  <option key={j.id} value={j.id}>{fmtDate(j.scheduledDate)} · {j.facilityName}</option>
                ))}
              </select>
            )}
          </div>

          {/* Role type */}
          <div>
            <label className="block font-['Lato',sans-serif] text-[11px] font-bold uppercase tracking-[1px] text-[#737874] mb-1.5">Role</label>
            <div className="flex bg-[#E3E3DD] rounded-[8px] p-1 gap-1">
              {(['cleaner', 'supervisor'] as const).map((r) => (
                <button
                  key={r}
                  type="button"
                  onClick={() => set('roleType', r)}
                  className={[
                    "flex-1 h-8 rounded-[6px] font-['Poppins',sans-serif] font-semibold text-[12px] transition-all",
                    form.roleType === r ? 'bg-white text-[#1A1C19] shadow-sm' : 'text-[#737874]',
                  ].join(' ')}
                >
                  {r.charAt(0).toUpperCase() + r.slice(1)}
                </button>
              ))}
            </div>
          </div>

          {/* Hours + Rate */}
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block font-['Lato',sans-serif] text-[11px] font-bold uppercase tracking-[1px] text-[#737874] mb-1.5">Hours Worked</label>
              <input
                type="number" step="0.25" min="0.25"
                value={form.hoursWorked}
                onChange={(e) => set('hoursWorked', e.target.value)}
                placeholder="e.g. 4"
                className="w-full h-10 rounded-[8px] border border-[#D5D5CF] bg-white px-3 font-['Lato',sans-serif] text-[14px] text-[#1A1C19] focus:outline-none focus:ring-2 focus:ring-[#B8A77A]"
              />
            </div>
            <div>
              <label className="block font-['Lato',sans-serif] text-[11px] font-bold uppercase tracking-[1px] text-[#737874] mb-1.5">Hourly Rate (£)</label>
              <input
                type="number" step="0.01" min="0.01"
                value={form.hourlyRate}
                onChange={(e) => set('hourlyRate', e.target.value)}
                placeholder="auto-filled"
                className="w-full h-10 rounded-[8px] border border-[#D5D5CF] bg-white px-3 font-['Lato',sans-serif] text-[14px] text-[#1A1C19] focus:outline-none focus:ring-2 focus:ring-[#B8A77A]"
              />
            </div>
          </div>

          {/* Gross preview */}
          {form.hoursWorked && form.hourlyRate && !isNaN(parseFloat(form.hoursWorked)) && !isNaN(parseFloat(form.hourlyRate)) && (
            <div className="flex items-center justify-between bg-[#F4F4EE] rounded-[8px] px-4 py-3">
              <span className="font-['Lato',sans-serif] text-[13px] text-[#737874]">Gross pay</span>
              <span className="font-['Poppins',sans-serif] font-semibold text-[16px] text-[#1A1C19]">
                £{(parseFloat(form.hoursWorked) * parseFloat(form.hourlyRate)).toFixed(2)}
              </span>
            </div>
          )}

          {/* Notes */}
          <div>
            <label className="block font-['Lato',sans-serif] text-[11px] font-bold uppercase tracking-[1px] text-[#737874] mb-1.5">Notes (optional)</label>
            <textarea
              value={form.notes}
              onChange={(e) => set('notes', e.target.value)}
              rows={2}
              placeholder="e.g. replacement shift, adjusted hours…"
              className="w-full rounded-[8px] border border-[#D5D5CF] bg-white px-3 py-2.5 font-['Lato',sans-serif] text-[14px] text-[#1A1C19] focus:outline-none focus:ring-2 focus:ring-[#B8A77A] resize-none"
            />
          </div>

          {form.error && <p className="font-['Lato',sans-serif] text-[12px] text-[#BA1A1A]">{form.error}</p>}
        </div>

        {/* Footer */}
        <div className="px-6 pb-6 pt-4 border-t border-[#E3E3DD] shrink-0">
          <button
            onClick={handleSave}
            disabled={form.saving}
            className="w-full h-11 rounded-[10px] bg-[#1A1C19] text-white font-['Lato',sans-serif] text-[14px] font-semibold disabled:opacity-50"
          >
            {form.saving ? 'Saving…' : 'Save Pay Record'}
          </button>
        </div>
      </div>
    </div>
  )
}

// ─── Edit Pay Modal (draft records only) ──────────────────────────────────────

interface EditPayModalProps {
  record: PayRecord
  onClose: () => void
  onSaved: () => void
}

function EditPayModal({ record, onClose, onSaved }: EditPayModalProps) {
  const [hoursWorked, setHoursWorked] = useState(String(record.hoursWorked))
  const [hourlyRate, setHourlyRate] = useState(String(record.hourlyRate))
  const [saving, setSaving] = useState(false)
  useAppUpdateWork(saving || hoursWorked !== String(record.hoursWorked) || hourlyRate !== String(record.hourlyRate))
  const [error, setError] = useState<string | null>(null)

  async function handleSave() {
    const hours = parseFloat(hoursWorked)
    const rate = parseFloat(hourlyRate)
    if (isNaN(hours) || hours <= 0) { setError('Enter hours worked (greater than 0).'); return }
    if (isNaN(rate) || rate <= 0) { setError('Enter an hourly rate (greater than £0.00).'); return }

    setSaving(true); setError(null)
    const { error: err } = await supabase
      .from('pay_records')
      .update({ hours_worked: hours, hourly_rate: rate })
      .eq('id', record.id)

    if (err) { console.error('Failed to update pay record:', err); setSaving(false); setError('Could not save. Try again.'); return }
    onSaved()
  }

  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center p-4 bg-black/40">
      <div className="bg-white rounded-[16px] w-full max-w-md flex flex-col shadow-xl">
        <div className="flex items-center justify-between px-6 pt-5 pb-4 border-b border-[#E3E3DD] shrink-0">
          <h2 className="font-['Poppins',sans-serif] font-semibold text-[17px] text-[#1A1C19]">Edit Pay Record</h2>
          <button onClick={onClose} className="w-8 h-8 flex items-center justify-center rounded-full hover:bg-[#F4F4EE] text-[#737874]">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none"><path d="M18 6L6 18M6 6l12 12" stroke="currentColor" strokeWidth="2" strokeLinecap="round"/></svg>
          </button>
        </div>

        <div className="px-6 py-5 space-y-4">
          <div className="bg-[#F4F4EE] rounded-[8px] px-4 py-3">
            <p className="font-['Poppins',sans-serif] font-semibold text-[14px] text-[#1A1C19]">{record.cleanerName}</p>
            <p className="font-['Lato',sans-serif] text-[12px] text-[#737874]">{record.facilityName} · {fmtDate(record.shiftDate)}</p>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block font-['Lato',sans-serif] text-[11px] font-bold uppercase tracking-[1px] text-[#737874] mb-1.5">Hours Worked</label>
              <input
                type="number" step="0.25" min="0.25"
                value={hoursWorked}
                onChange={(e) => { setHoursWorked(e.target.value); setError(null) }}
                className="w-full h-10 rounded-[8px] border border-[#D5D5CF] bg-white px-3 font-['Lato',sans-serif] text-[14px] text-[#1A1C19] focus:outline-none focus:ring-2 focus:ring-[#B8A77A]"
              />
            </div>
            <div>
              <label className="block font-['Lato',sans-serif] text-[11px] font-bold uppercase tracking-[1px] text-[#737874] mb-1.5">Hourly Rate (£)</label>
              <input
                type="number" step="0.01" min="0.01"
                value={hourlyRate}
                onChange={(e) => { setHourlyRate(e.target.value); setError(null) }}
                className="w-full h-10 rounded-[8px] border border-[#D5D5CF] bg-white px-3 font-['Lato',sans-serif] text-[14px] text-[#1A1C19] focus:outline-none focus:ring-2 focus:ring-[#B8A77A]"
              />
            </div>
          </div>

          {hoursWorked && hourlyRate && !isNaN(parseFloat(hoursWorked)) && !isNaN(parseFloat(hourlyRate)) && (
            <div className="flex items-center justify-between bg-[#F4F4EE] rounded-[8px] px-4 py-3">
              <span className="font-['Lato',sans-serif] text-[13px] text-[#737874]">Gross pay</span>
              <span className="font-['Poppins',sans-serif] font-semibold text-[16px] text-[#1A1C19]">
                £{(parseFloat(hoursWorked) * parseFloat(hourlyRate)).toFixed(2)}
              </span>
            </div>
          )}

          {error && <p className="font-['Lato',sans-serif] text-[12px] text-[#BA1A1A]">{error}</p>}
        </div>

        <div className="px-6 pb-6 pt-4 border-t border-[#E3E3DD] shrink-0">
          <button
            onClick={handleSave}
            disabled={saving}
            className="w-full h-11 rounded-[10px] bg-[#1A1C19] text-white font-['Lato',sans-serif] text-[14px] font-semibold disabled:opacity-50"
          >
            {saving ? 'Saving…' : 'Save Changes'}
          </button>
        </div>
      </div>
    </div>
  )
}

// ─── Pay record card ──────────────────────────────────────────────────────────

const STATUS_STYLES: Record<string, string> = {
  draft: 'bg-[#FEF3C7] text-[#92400E]',
  confirmed: 'bg-[#EEF6F1] text-[#2F4A3D]',
  paid: 'bg-[#E3E3DD] text-[#737874]',
}

function PayRecordCard({ record, onApprove, onRevert, onEdit }: {
  record: PayRecord
  onApprove: (id: string) => void
  onRevert: (id: string) => void
  onEdit: (record: PayRecord) => void
}) {
  return (
    <div className="bg-white border border-[#D5D5CF] rounded-[12px] flex items-stretch overflow-hidden">
      {/* Date column */}
      <div className="w-[64px] flex flex-col items-center justify-center border-r border-[#E3E3DD] py-4 shrink-0 bg-[#F4F4EE]">
        <span className="font-['Poppins',sans-serif] font-bold text-[22px] text-[#1A1C19] leading-none">
          {new Date(record.shiftDate).toLocaleDateString('en-GB', { day: 'numeric' })}
        </span>
        <span className="font-['Lato',sans-serif] text-[10px] tracking-[1px] text-[#737874] uppercase mt-0.5">
          {new Date(record.shiftDate).toLocaleDateString('en-GB', { month: 'short' })}
        </span>
      </div>

      {/* Main info */}
      <div className="flex-1 px-4 py-3 min-w-0">
        <div className="flex items-center gap-2 flex-wrap mb-0.5">
          <p className="font-['Poppins',sans-serif] font-semibold text-[14px] text-[#1A1C19] truncate">{record.cleanerName}</p>
          {record.isReplacement && (
            <span className="font-['Lato',sans-serif] text-[10px] font-bold uppercase tracking-[0.5px] px-2 py-0.5 rounded-full bg-[#E3E3DD] text-[#737874]">Replacement</span>
          )}
        </div>
        <p className="font-['Lato',sans-serif] text-[12px] text-[#737874] truncate">{record.facilityName}</p>
        <p className="font-['Lato',sans-serif] text-[12px] text-[#B8A77A] mt-0.5">
          {record.hoursWorked}h × £{Number(record.hourlyRate).toFixed(2)}/{record.roleType === 'supervisor' ? 'hr (sup)' : 'hr'}
        </p>
        {record.status === 'draft' && (
          <button onClick={() => onEdit(record)} className="mt-1 font-['Lato',sans-serif] text-[11px] font-semibold text-[#B8A77A] hover:text-[#8B7A5A] transition-colors">
            Edit
          </button>
        )}
      </div>

      {/* Right column — gross pay + status/action */}
      <div className="flex flex-col items-end justify-center gap-2 pr-4 pl-2 py-3 shrink-0">
        <span className="font-['Poppins',sans-serif] font-semibold text-[16px] text-[#1A1C19]">
          £{Number(record.grossPay).toFixed(2)}
        </span>
        {record.status === 'draft' ? (
          <button
            onClick={() => onApprove(record.id)}
            className="h-7 px-3 rounded-[6px] bg-[#2F4A3D] text-white font-['Lato',sans-serif] text-[11px] font-bold uppercase tracking-[0.5px] whitespace-nowrap"
          >
            Approve
          </button>
        ) : record.status === 'confirmed' ? (
          <div className="flex flex-col items-end gap-1">
            <span className={`font-['Lato',sans-serif] text-[10px] font-bold uppercase tracking-[0.5px] px-2 py-0.5 rounded-full ${STATUS_STYLES[record.status] ?? ''}`}>
              {record.status}
            </span>
            <button
              onClick={() => onRevert(record.id)}
              className="font-['Lato',sans-serif] text-[11px] font-semibold text-[#737874] hover:text-[#1A1C19] transition-colors whitespace-nowrap"
            >
              Revert to Draft
            </button>
          </div>
        ) : (
          <span className={`font-['Lato',sans-serif] text-[10px] font-bold uppercase tracking-[0.5px] px-2 py-0.5 rounded-full ${STATUS_STYLES[record.status] ?? ''}`}>
            {record.status}
          </span>
        )}
      </div>
    </div>
  )
}

// ─── Summary bar ──────────────────────────────────────────────────────────────

function SummaryBar({ records }: { records: PayRecord[] }) {
  if (records.length === 0) return null
  const totalHours = records.reduce((s, r) => s + r.hoursWorked, 0)
  const totalGross = records.reduce((s, r) => s + r.grossPay, 0)
  return (
    <div className="grid grid-cols-3 gap-3 mb-6">
      {[
        { label: 'Shifts', value: String(records.length) },
        { label: 'Hours', value: totalHours.toFixed(1) },
        { label: 'Gross Pay', value: `£${totalGross.toFixed(2)}` },
      ].map(({ label, value }) => (
        <div key={label} className="bg-white border border-[#D5D5CF] rounded-[10px] px-4 py-3 text-center">
          <p className="font-['Lato',sans-serif] text-[10px] font-bold uppercase tracking-[1px] text-[#737874]">{label}</p>
          <p className="font-['Poppins',sans-serif] font-semibold text-[18px] text-[#1A1C19] mt-0.5">{value}</p>
        </div>
      ))}
    </div>
  )
}

// ─── Page content ─────────────────────────────────────────────────────────────

function currentMonth() {
  const now = new Date()
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`
}

function PayRecordsContent() {
  const { user } = useApp()
  const navigate = useNavigate()
  const [filterCleaner, setFilterCleaner] = useState('')
  const [filterMonth, setFilterMonth] = useState(currentMonth)
  const [showModal, setShowModal] = useState(false)
  const [editingRecord, setEditingRecord] = useState<PayRecord | null>(null)
  const [approveError, setApproveError] = useState<string | null>(null)
  const [approvingIds, setApprovingIds] = useState<Set<string>>(new Set())
  const [revertingIds, setRevertingIds] = useState<Set<string>>(new Set())
  useAppUpdateWork(approvingIds.size > 0 || revertingIds.size > 0)
  const { loading, records, cleaners, facilityIds, reload } = usePayData(filterCleaner, filterMonth)

  async function handleApprove(id: string) {
    setApprovingIds((prev) => new Set([...prev, id]))
    setApproveError(null)
    const { error } = await supabase
      .from('pay_records')
      .update({ status: 'confirmed' })
      .eq('id', id)
      .eq('company_id', user!.company_id)
    if (error) {
      console.error('Failed to approve pay record:', error)
      setApproveError('Could not approve record. Try again.')
      setApprovingIds((prev) => { const next = new Set(prev); next.delete(id); return next })
    }
  }

  async function handleRevert(id: string) {
    setRevertingIds((prev) => new Set([...prev, id]))
    setApproveError(null)
    const { error } = await supabase
      .from('pay_records')
      .update({ status: 'draft' })
      .eq('id', id)
      .eq('company_id', user!.company_id)
    if (error) {
      console.error('Failed to revert pay record to draft:', error)
      setApproveError('Could not revert record. Try again.')
      setRevertingIds((prev) => { const next = new Set(prev); next.delete(id); return next })
      return
    }
    // Reload before clearing the optimistic flag — records is otherwise never
    // refetched after a mutation (see handleApprove), which would make the
    // card flash back to "confirmed" once the optimistic override clears.
    await reload()
    setRevertingIds((prev) => { const next = new Set(prev); next.delete(id); return next })
  }

  return (
    <div className="max-w-4xl mx-auto px-6 md:px-10 py-8 md:py-10 pb-[100px] md:pb-10">
      {/* Header */}
      <div className="mb-6">
        <button onClick={() => navigate('/supervisor/rates')} className="flex items-center gap-1.5 font-['Lato',sans-serif] text-[12px] text-[#B8A77A] font-bold uppercase tracking-[1px] mb-3 hover:text-[#8B7A5A] transition-colors">
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M15 18l-6-6 6-6" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"/></svg>
          Pay Management
        </button>
        <div className="flex items-start justify-between gap-4">
          <div>
            <h1 className="font-['Poppins',sans-serif] font-bold text-[28px] md:text-[36px] text-[#1A1C19] leading-tight">Pay Records</h1>
            <p className="font-['Lato',sans-serif] text-[14px] text-[#737874] mt-1">Per-shift earnings log for your cleaners.</p>
          </div>
          <div className="flex items-center gap-2">
            <button
              onClick={() => navigate('/supervisor/payslips')}
              className="shrink-0 flex items-center gap-1.5 px-3 h-9 rounded-[8px] border border-[#D5D5CF] bg-white font-['Lato',sans-serif] text-[13px] text-[#1A1C19] font-semibold whitespace-nowrap"
            >
              Payslips
              <svg width="13" height="13" viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M9 18l6-6-6-6" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"/></svg>
            </button>
            <button
              onClick={() => setShowModal(true)}
              className="shrink-0 flex items-center gap-1.5 px-4 h-9 rounded-[8px] bg-[#1A1C19] text-white font-['Lato',sans-serif] text-[13px] font-semibold"
            >
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M12 5v14M5 12h14" stroke="currentColor" strokeWidth="2" strokeLinecap="round"/></svg>
              Log Pay
            </button>
          </div>
        </div>
      </div>

      {/* Filters */}
      <div className="flex flex-wrap gap-3 mb-6">
        <select
          value={filterCleaner}
          onChange={(e) => setFilterCleaner(e.target.value)}
          className="h-9 rounded-[8px] border border-[#D5D5CF] bg-white px-3 font-['Lato',sans-serif] text-[13px] text-[#1A1C19] focus:outline-none focus:ring-2 focus:ring-[#B8A77A]"
        >
          <option value="">All cleaners</option>
          {cleaners.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
        </select>
        <input
          type="month"
          value={filterMonth}
          onChange={(e) => setFilterMonth(e.target.value)}
          className="h-9 rounded-[8px] border border-[#D5D5CF] bg-white px-3 font-['Lato',sans-serif] text-[13px] text-[#1A1C19] focus:outline-none focus:ring-2 focus:ring-[#B8A77A]"
        />
        {(filterCleaner || filterMonth) && (
          <button
            onClick={() => { setFilterCleaner(''); setFilterMonth('') }}
            className="h-9 px-3 rounded-[8px] border border-[#D5D5CF] bg-white font-['Lato',sans-serif] text-[13px] text-[#737874] hover:text-[#1A1C19] transition-colors"
          >
            Clear
          </button>
        )}
      </div>

      {loading ? (
        <div className="space-y-3">
          {[1, 2, 3].map((i) => <div key={i} className="h-20 rounded-[12px] bg-white border border-[#D5D5CF] animate-pulse" />)}
        </div>
      ) : records.length === 0 ? (
        <div className="bg-white border border-[#D5D5CF] rounded-[12px] p-10 text-center">
          <p className="font-['Poppins',sans-serif] font-semibold text-[15px] text-[#1A1C19]">No pay records found</p>
          <p className="font-['Lato',sans-serif] text-[13px] text-[#737874] mt-1">
            {filterCleaner || filterMonth ? 'Try adjusting your filters.' : 'Log a pay record to get started.'}
          </p>
        </div>
      ) : (
        <>
          <SummaryBar records={records} />
          {approveError && (
            <p className="font-['Lato',sans-serif] text-[13px] text-[#BA1A1A] mb-3">{approveError}</p>
          )}
          <div className="space-y-3">
            {records.map((r) => {
              const optimisticStatus = approvingIds.has(r.id) ? 'confirmed' : revertingIds.has(r.id) ? 'draft' : r.status
              return (
                <PayRecordCard
                  key={r.id}
                  record={{ ...r, status: optimisticStatus }}
                  onApprove={handleApprove}
                  onRevert={handleRevert}
                  onEdit={setEditingRecord}
                />
              )
            })}
          </div>
        </>
      )}

      {showModal && user && (
        <LogPayModal
          cleaners={cleaners}
          companyId={user.company_id}
          facilityIds={facilityIds}
          onClose={() => setShowModal(false)}
          onSaved={() => { setShowModal(false); void reload() }}
        />
      )}

      {editingRecord && (
        <EditPayModal
          record={editingRecord}
          onClose={() => setEditingRecord(null)}
          onSaved={() => { setEditingRecord(null); void reload() }}
        />
      )}
    </div>
  )
}

// ─── Layouts ──────────────────────────────────────────────────────────────────

function MobilePayRecords() {
  return (
    <div className="fixed inset-0 bg-[#F4F4EE] overflow-y-auto">
      <PayRecordsContent />
      <SupervisorNav active="rates" />
    </div>
  )
}

function DesktopPayRecords() {
  return (
    <div className="min-h-screen bg-[#F4F4EE]">
      <SupervisorDesktopSidebar active="rates" />
      <main className="pl-60">
        <PayRecordsContent />
      </main>
    </div>
  )
}

/** Supervisor portal — per-shift pay records log. */
export function PayRecords() {
  const isDesktop = useIsDesktop()
  return isDesktop ? <DesktopPayRecords /> : <MobilePayRecords />
}
