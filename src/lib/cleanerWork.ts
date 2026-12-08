import localforage from 'localforage'
import { createCleanerCache, type WorkJob } from './cleanerCache'
import { toDateString } from './dateRange'
import { supabase } from './supabase'

const store = localforage.createInstance({ name: 'mr_brush_cleaner_work', storeName: 'work' })
export const cleanerCache = createCleanerCache(store, (operation) => navigator.locks
  ? navigator.locks.request('mr-brush-cleaner-work', operation) : operation())

/** Returns the local calendar dates saved for offline work. */
export function workDates(date = new Date()) {
  return [0, 1, 2].map((offset) => toDateString(new Date(date.getFullYear(), date.getMonth(), date.getDate() + offset)))
}

function assignedJobs(userId: string, signal: AbortSignal) {
  return supabase.from('jobs')
    .select('id,scheduled_date,status,facilities(name,address),job_zones!inner(id,zone_name,notes,status,priority,sort_order)')
    .eq('job_zones.cleaner_id', userId)
    .neq('job_zones.status', 'deleted')
    .order('sort_order', { referencedTable: 'job_zones' })
    .order('created_at', { referencedTable: 'job_zones' })
    .order('zone_name', { referencedTable: 'job_zones' })
    .order('id', { referencedTable: 'job_zones' })
    .abortSignal(signal)
}

type JobRow = {
  id: string
  scheduled_date: string
  status: string
  facilities: { name: string; address: string | null } | null
  job_zones: { id: string; zone_name: string; notes: string | null; status: string; priority: boolean; sort_order: number }[]
}

function workJob(row: JobRow): WorkJob {
  return {
    id: row.id, date: row.scheduled_date, siteName: row.facilities?.name ?? 'Site',
    address: row.facilities?.address ?? '', status: row.status,
    zones: row.job_zones.map((zone) => ({
      id: zone.id, name: zone.zone_name, notes: zone.notes ?? '', status: zone.status,
      priority: zone.priority, sortOrder: zone.sort_order,
    })),
  }
}

/** Reads the cleaner's assignments and zone instructions for the saved window. */
export async function fetchCleanerDays(userId: string, dates: string[], signal: AbortSignal) {
  const { data, error } = await assignedJobs(userId, signal).in('scheduled_date', dates)
  if (error) throw error
  return (data as unknown as JobRow[]).map(workJob)
}

/** Reads one job and only the zones assigned to the signed-in cleaner. */
export async function fetchCleanerJob(userId: string, jobId: string, signal: AbortSignal) {
  const { data, error } = await assignedJobs(userId, signal).eq('id', jobId).maybeSingle()
  if (error) throw error
  return data ? workJob(data as unknown as JobRow) : null
}
