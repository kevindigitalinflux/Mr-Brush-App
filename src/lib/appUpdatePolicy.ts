export type AppVersion = { id: string; critical: boolean }

const minute = 60_000
export const versionCheckInterval = 10 * minute

/** Checks again on a return after five minutes, including a long background stay. */
export function shouldCheckOnReturn(sinceCheck: number, hiddenFor: number) {
  return sinceCheck > 5 * minute || hiddenFor > 15 * minute
}

/** Chooses an update action without letting urgency override protection for unsent work. */
export function appUpdatePolicy({ version, runningId, attempted, online, visible, blocked, quiet }: {
  version: AppVersion | null; runningId: string; attempted: boolean
  online: boolean; visible: boolean; blocked: boolean; quiet: boolean
}) {
  if (!version || version.id === runningId || attempted || !online || !visible) return 'idle'
  if (quiet) return 'defer'
  if (blocked) return version.critical ? 'critical-notice' : 'notice'
  return 'apply'
}

/** Validates the static version marker before using its ID as a reload key. */
export function parseAppVersion(value: unknown): AppVersion | null {
  if (!value || typeof value !== 'object') return null
  const { id, critical } = value as Partial<AppVersion>
  return typeof id === 'string' && /^[a-z0-9_.:-]{1,100}$/i.test(id) && typeof critical === 'boolean'
    ? { id, critical } : null
}
