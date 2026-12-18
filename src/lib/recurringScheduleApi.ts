import { supabase } from './supabase'
import type { Cleaner } from '../pages/supervisor/Jobs'
import type { RecurringScheduleData, ScheduleRule } from './recurringSchedule'

/** Reads the facility with its schedules and both child lists. The database orders the rules. */
export async function loadRecurringSchedules(facilityId: string, companyId: string, signal: AbortSignal) {
  const [facility, cleaners, schedules, duplicates, shiftAlerts] = await Promise.all([
    supabase.from('facilities').select('name').eq('id', facilityId).abortSignal(signal).single(),
    supabase.from('profiles').select('id,full_name,display_id').eq('company_id', companyId).eq('role', 'cleaner')
      .order('full_name').abortSignal(signal),
    supabase.from('recurring_schedules').select(
      'id,name,active,start_time,end_time,recurring_zone_rules(id,zone_name,days_of_week,notes,active),'
      + 'recurring_schedule_assignments(id,cleaner_id,start_date,end_date)',
    ).eq('facility_id', facilityId).order('sort_order').order('created_at').order('id')
      .order('sort_order', { referencedTable: 'recurring_zone_rules' })
      .order('created_at', { referencedTable: 'recurring_zone_rules' })
      .order('zone_name', { referencedTable: 'recurring_zone_rules' })
      .order('id', { referencedTable: 'recurring_zone_rules' })
      .order('start_date', { referencedTable: 'recurring_schedule_assignments', nullsFirst: true })
      .order('id', { referencedTable: 'recurring_schedule_assignments' }).abortSignal(signal),
    supabase.rpc('recurring_duplicate_check').eq('facility_id', facilityId).gt('extra_count', 0).abortSignal(signal),
    supabase.rpc('staff_shift_alerts_enabled').abortSignal(signal),
  ])
  const error = facility.error ?? cleaners.error ?? schedules.error
  if (error) throw error
  if (duplicates.error && !signal.aborted) console.warn('Could not check recurring task counts.')
  return {
    shiftAlertsEnabled: shiftAlerts.data === true,
    duplicates: (duplicates.data ?? []) as { cleaner_id: string; cleaner_name: string; extra_count: number }[],
    facilityName: facility.data?.name as string,
    cleaners: (cleaners.data ?? []) as Cleaner[],
    schedules: (schedules.data ?? []) as unknown as RecurringScheduleData[],
  }
}

type ScheduleRpc = {
  create_recurring_schedule: { p_facility: string; p_name: string }
  rename_recurring_schedule: { p_schedule: string; p_name: string }
  set_recurring_schedule_active: { p_schedule: string; p_active: boolean }
  delete_recurring_schedule: { p_schedule: string }
  add_schedule_assignment: { p_schedule: string; p_cleaner: string; p_start: string | null; p_end: string | null }
  end_schedule_assignment: { p_id: string; p_end: string }
  delete_schedule_assignment: { p_id: string }
  reorder_schedule_rules: { p_schedule: string; p_expected: string[]; p_ids: string[] }
}

/** Runs a named schedule write and surfaces failed or refused requests. */
export async function saveSchedule<K extends keyof ScheduleRpc>(name: K, args: ScheduleRpc[K]) {
  const { data, error } = await supabase.rpc(name, args)
  if (error) throw error
  return data
}

/** Creates or edits a rule without assigning a person. */
export async function saveScheduleRule(
  context: { scheduleId: string; facilityId: string; companyId: string; userId: string },
  values: Pick<ScheduleRule, 'zone_name' | 'days_of_week' | 'notes'>, id?: string,
) {
  const rules = supabase.from('recurring_zone_rules')
  const write = id
    ? rules.update(values).eq('id', id).eq('schedule_id', context.scheduleId)
    : rules.insert({
        ...values, schedule_id: context.scheduleId, facility_id: context.facilityId,
        company_id: context.companyId, created_by: context.userId,
      })
  const { error } = await write.select('id').single()
  if (error) throw error
}

/** Pauses, resumes, or removes a single rule within the visible schedule. */
export async function changeScheduleRule(scheduleId: string, ruleId: string, active: boolean | null) {
  const rules = supabase.from('recurring_zone_rules')
  const write = active === null ? rules.delete() : rules.update({ active })
  const { error } = await write.eq('id', ruleId).eq('schedule_id', scheduleId).select('id').single()
  if (error) throw error
}

/** Saves both times atomically under the existing schedule update policy. */
export async function saveScheduleTimes(id: string, start: string | null, end: string | null) {
  const { error } = await supabase.from('recurring_schedules').update({ start_time: start, end_time: end })
    .eq('id', id).select('id').single()
  if (error) throw error
}
