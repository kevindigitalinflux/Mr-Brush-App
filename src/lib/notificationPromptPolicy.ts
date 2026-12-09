import type { DeviceState } from './notificationSetup'

export const day = 24 * 60 * 60 * 1000
export type PushAvailability = 'ready' | 'blocked' | 'install' | 'unsupported'
export type PromptKind = 'enable' | 'blocked' | 'install'
export type DeferralKind = 'daily' | 'blocked'

/** Returns the prompt to show after the device check, or null to leave Home alone. */
export function notificationPromptPolicy(input: {
  role?: string
  home: boolean
  online: boolean
  setupReady: boolean
  task: boolean
  availability: PushAvailability
  state?: DeviceState
  daily?: number
  blocked?: number
  now: number
}): PromptKind | null {
  const { role, home, online, setupReady, task, availability, state, daily, blocked, now } = input
  if ((role !== 'cleaner' && role !== 'supervisor') || !home || !online || !setupReady
    || task || state !== 'off' || availability === 'unsupported' || (daily !== undefined && now - daily < day)) return null
  if (availability === 'blocked') return blocked !== undefined && now - blocked < 7 * day ? null : 'blocked'
  return availability === 'install' ? 'install' : 'enable'
}
