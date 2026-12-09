export function normalizeContactPhone(input: string) {
  const trimmed = input.trim()
  if (!/^\+?[\d\s()-]+$/.test(trimmed)) return null
  const digits = trimmed.replace(/[\s()-]/g, '')
  const phone = digits.startsWith('0044') ? '+' + digits.slice(2)
    : /^0[1-9]\d{9}$/.test(digits) ? '+44' + digits.slice(1) : digits
  return /^\+44[1-9]\d{9}$/.test(phone) ? phone : null
}

export function normalizeContactEmail(input: string) {
  const email = input.trim().toLowerCase()
  if (email.length > 254 || email.split('@')[0].length > 64) return null
  return /^[a-z0-9_%+-]+(?:\.[a-z0-9_%+-]+)*@(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/.test(email)
    ? email : null
}

export function setupPolicy({ role, home, online, checked, complete, deferred, task, shiftToday }: {
  role?: string; home: boolean; online: boolean; checked: boolean; complete: boolean;
  deferred: boolean; task: boolean; shiftToday: boolean
}) {
  if ((role !== 'cleaner' && role !== 'supervisor') || !home || !online || !checked || complete || deferred || task) {
    return 'hidden'
  }
  return role === 'cleaner' && shiftToday ? 'deferrable' : 'show'
}

export type DeviceState = 'off' | 'unverified' | 'received'

export function classifyDevicePush(registered: boolean, bindingOwner: string | undefined, userId: string, received: boolean): DeviceState {
  if (!registered || bindingOwner !== userId) return 'off'
  return received ? 'received' : 'unverified'
}
