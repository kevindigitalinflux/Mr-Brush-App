import type { DeferralKind } from './notificationPromptPolicy'

const key = (id: string, kind: DeferralKind) => `mr-brush-notification-prompt:${id}:${kind}`
const inMemory = new Map<string, number>()

/** Reads a per-account deferral on this browser, with a tab-local fallback if storage is blocked. */
export function notificationPromptDeferredAt(id: string, kind: DeferralKind) {
  const name = key(id, kind)
  try {
    const value = localStorage.getItem(name)
    const timestamp = value === null ? undefined : Number(value)
    return timestamp !== undefined && Number.isFinite(timestamp) ? timestamp : undefined
  } catch {
    return inMemory.get(name)
  }
}

/** Records or clears a prompt deferral on this device. */
export function setNotificationPromptDeferral(id: string, kind: DeferralKind, at?: number) {
  const name = key(id, kind)
  if (at === undefined) inMemory.delete(name)
  else inMemory.set(name, at)
  try {
    if (at === undefined) localStorage.removeItem(name)
    else localStorage.setItem(name, String(at))
  } catch {
    console.warn('Could not store the notification prompt preference.')
  }
}
