/** Reads current JSON metadata and legacy workflow JSON-string metadata. */
export function notificationMetadata(value: unknown): Record<string, unknown> | null {
  if (typeof value === 'string') {
    try {
      value = JSON.parse(value) as unknown
    } catch {
      return null
    }
  }
  return value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : null
}

/** Only returns approved in-app destinations. */
export function notificationLink(value: unknown, role: 'cleaner' | 'supervisor') {
  const metadata = notificationMetadata(value)
  if (role === 'cleaner') return (metadata?.type === 'evening' || metadata?.type === 'shift_nudge')
    && metadata.url === '/cleaner/home' ? '/cleaner/home' : null
  if (metadata?.type === 'supervisor_signup') return '/supervisor/workers'
  if ((metadata?.type === 'staff_signup' || metadata?.type === 'password_reset_request')
    && typeof metadata.profile_id === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(metadata.profile_id))
    return '/supervisor/workers/' + metadata.profile_id
  if (metadata?.type === 'complaint' && metadata.url === '/supervisor/issues') return '/supervisor/issues'
  if (metadata?.type === 'payroll' && metadata.url === '/supervisor/pay-records') return '/supervisor/pay-records'
  if (metadata?.url === '/supervisor/jobs' && (
    metadata.type === 'shift_summary' || metadata.type === 'shift_not_started'
    || metadata.type === 'shift_finished' || metadata.type === 'shift_unfinished'
  )) return '/supervisor/jobs'
  return null
}
