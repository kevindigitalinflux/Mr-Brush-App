import { londonTodayString } from './dateRange.ts'
import { notificationLink, notificationMetadata } from './notificationLinks.ts'

export type AlertRole = 'cleaner' | 'supervisor'
export interface AlertRow { id: string; title: string; message: string; is_read: boolean; created_at: string; metadata: unknown }

const important: Record<AlertRole, readonly string[]> = {
  cleaner: ['shift_nudge', 'reclean'],
  supervisor: ['complaint', 'shift_not_started', 'shift_finished', 'shift_unfinished'],
}
const todayOnly = new Set(['shift_nudge', 'shift_not_started', 'shift_finished', 'shift_unfinished'])
export const alertWindowMs = 12 * 60 * 60 * 1000

/** Returns the unread, recent, important alerts for this role, newest first. */
export function eligibleAlerts(rows: readonly AlertRow[], role: AlertRole, now = new Date()): AlertRow[] {
  const today = londonTodayString(now)
  return rows.filter((row) => {
    if (row.is_read) return false
    const type = notificationMetadata(row.metadata)?.type
    if (typeof type !== 'string' || !important[role].includes(type)) return false
    const created = new Date(row.created_at)
    const age = now.getTime() - created.getTime()
    if (!Number.isFinite(age) || age < 0 || age > alertWindowMs) return false
    return !todayOnly.has(type) || londonTodayString(created) === today
  }).sort((a, b) => b.created_at.localeCompare(a.created_at))
}

/** Where "Open" goes: the approved link for the alert, or its notification page. */
export function alertDestination(row: AlertRow, role: AlertRole): string {
  return notificationLink(row.metadata, role)
    ?? (role === 'cleaner' ? '/cleaner/notifications/' + row.id : '/supervisor/notifications')
}
