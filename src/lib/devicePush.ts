import type { Language } from './i18n'
import { withNetworkTimeout } from './cleanerCache'
import { signOutCleaner, storedSessionUserId } from './cleanerSession'
import { isAppleMobile, isInstalledApp } from './installApp'
import { registerOfflineWorker } from './offlineAppWorker'
import { classifyDevicePush, type DeviceState } from './notificationSetup'
import { PUSH_PUBLIC_KEY } from './pushPublicKey'
import { supabase } from './supabase'
import type { PushAvailability } from './notificationPromptPolicy'
import { setNotificationPromptDeferral } from './notificationPromptStorage'

export type WorkerBinding = { owner: string; received: boolean } | null
const deviceChanges = new EventTarget()

/** Notifies screens listening for a locally verified registration change. */
export function onDevicePushChange(listener: EventListener, signal: AbortSignal) {
  deviceChanges.addEventListener('change', listener, { signal })
}

function deviceChanged() {
  deviceChanges.dispatchEvent(new Event('change'))
}

export function pushAvailability(): PushAvailability {
  if (isAppleMobile() && !isInstalledApp()) return 'install'
  if (!('Notification' in window) || !('serviceWorker' in navigator) || !('PushManager' in window)) return 'unsupported'
  return Notification.permission === 'denied' ? 'blocked' : 'ready'
}

async function worker() {
  if (!('serviceWorker' in navigator)) return null
  return await navigator.serviceWorker.getRegistration('/')
}

async function changeBinding(type: 'read' | 'bind' | 'clear' | 'keep', owner?: string, parent?: AbortSignal) {
  const active = (await worker())?.active
  parent?.throwIfAborted()
  if (!active) return null
  return withNetworkTimeout((signal) => new Promise<WorkerBinding>((resolve, reject) => {
    const channel = new MessageChannel()
    signal.addEventListener('abort', () => channel.port1.close(), { once: true })
    channel.port1.onmessage = ({ data }) => {
      channel.port1.close()
      if (data?.ok) resolve(data.binding ?? null)
      else reject(new Error('Device notification state could not be updated'))
    }
    active.postMessage({ type: 'MR_BRUSH_PUSH_DEVICE', action: type, owner }, [channel.port2])
  }), 1800, parent)
}

export class DevicePushError extends Error {
  readonly reason: 'worker' | 'server' | 'session' | 'device'

  constructor(reason: DevicePushError['reason'], diagnostic?: string) {
    super(diagnostic && /^[A-Za-z0-9_]{1,60}$/.test(diagnostic) ? reason + ' (' + diagnostic + ')' : reason)
    this.reason = reason
  }
}

/** Reconciles the worker with Auth and attempts a repair for its current owner. */
export async function reconcilePushOwner(owner?: string) {
  try {
    const binding = await changeBinding('keep', owner)
    if (owner && binding?.owner === owner && navigator.onLine) await restoreDevicePush(owner)
  } catch (error) {
    warnDevicePush('Could not reconcile device notification ownership.', error)
  }
}

/** Logs a failure stage and underlying error code without exposing an endpoint or subscription key. */
export function warnDevicePush(message: string, error: unknown) {
  const code = error instanceof DevicePushError ? error.message : error instanceof Error ? error.name : 'Unknown error'
  console.warn(message, code)
}

async function inspectDevice(id: string, signal: AbortSignal) {
  const off = 'off' as const
  if (pushAvailability() !== 'ready' || Notification.permission !== 'granted') return { state: off }
  const registration = await worker()
  const subscription = await registration?.pushManager?.getSubscription()
  signal.throwIfAborted()
  if (!subscription) return { state: off }
  const [{ data, error }, binding] = await Promise.all([
    supabase.from('push_subscriptions').select('id').eq('profile_id', id).eq('endpoint', subscription.endpoint)
      .is('disabled_at', null).abortSignal(signal).maybeSingle(),
    changeBinding('read', undefined, signal),
  ])
  signal.throwIfAborted()
  if (error) throw new DevicePushError('server', error.code)
  return { state: classifyDevicePush(!!data, binding?.owner, id, binding?.received ?? false),
    registered: !!data, subscription, binding }
}

/** Uses the same authoritative read in setup, Profile and the Home prompt. */
export async function liveDeviceState(id: string, signal?: AbortSignal): Promise<DeviceState> {
  return (await withNetworkTimeout((request) => inspectDevice(id, request), 3000, signal)).state
}

async function saveSubscription(id: string, subscription: PushSubscription, signal: AbortSignal) {
  signal.throwIfAborted()
  if (storedSessionUserId() !== id) throw new DevicePushError('session')
  const { keys } = subscription.toJSON()
  if (!keys?.p256dh || !keys.auth) throw new DevicePushError('device', 'missing_keys')
  const { error } = await supabase.rpc('save_push_subscription', {
    p_endpoint: subscription.endpoint, p_p256dh: keys.p256dh, p_auth_key: keys.auth, p_user_agent: navigator.userAgent,
  }).abortSignal(signal)
  signal.throwIfAborted()
  if (error) throw new DevicePushError('server', error.code)
  if (storedSessionUserId() !== id) throw new DevicePushError('session')
}

const repairs = new Map<string, Promise<DeviceState>>()
const connections = new Map<string, AbortController>()

/** Restores a missing server row only when the browser binding belongs to this signed-in user. */
export function restoreDevicePush(id: string): Promise<DeviceState> {
  const pending = repairs.get(id)
  if (pending) return pending
  const operation = withNetworkTimeout(async (signal) => {
    const device = await inspectDevice(id, signal)
    if (device.registered || !device.subscription || device.binding?.owner !== id) return device.state
    const binding = await changeBinding('read', undefined, signal)
    if (binding?.owner !== id || Notification.permission !== 'granted' || !navigator.onLine) return 'off'
    await saveSubscription(id, device.subscription, signal)
    const confirmed = (await inspectDevice(id, signal)).state
    if (confirmed === 'off') throw new DevicePushError('server', 'missing_registration')
    deviceChanged()
    return confirmed
  }, 3000).finally(() => { repairs.delete(id) })
  repairs.set(id, operation)
  return operation
}

async function activeRegistration(parent: AbortSignal) {
  try {
    return await withNetworkTimeout(async (signal) => {
      const registration = await worker()
      signal.throwIfAborted()
      if (!registration && document.querySelector('meta[name="mr-brush-offline"]')) await registerOfflineWorker()
      return registration?.active ? registration : await navigator.serviceWorker.ready
    }, 12_000, parent)
  } catch (error) {
    throw new DevicePushError('worker', error instanceof Error ? error.name : undefined)
  }
}

async function connectDevice(id: string, parent: AbortSignal): Promise<DeviceState> {
  if (pushAvailability() !== 'ready') return 'off'
  if (!/^[A-Za-z0-9_-]{87}$/.test(PUSH_PUBLIC_KEY)) throw new DevicePushError('device', 'missing_application_key')
  if (storedSessionUserId() !== id) throw new DevicePushError('session')
  const permission = Notification.permission === 'granted' ? 'granted' : await Notification.requestPermission()
  if (permission !== 'granted') return 'off'
  const registration = await activeRegistration(parent)
  const raw = atob(PUSH_PUBLIC_KEY.replace(/-/g, '+').replace(/_/g, '/') + '=')
  const applicationServerKey = Uint8Array.from(raw, (char) => char.charCodeAt(0))
  const subscription = await withNetworkTimeout(async (signal) => {
    const current = await registration.pushManager.getSubscription()
    signal.throwIfAborted()
    return current ?? await registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey })
  }, 8000, parent)
  await withNetworkTimeout((signal) => saveSubscription(id, subscription, signal), 4000, parent)
  const binding = await changeBinding('bind', id, parent)
  if (binding?.owner !== id) throw new DevicePushError('device', 'owner_not_confirmed')
  const state = await liveDeviceState(id, parent)
  if (state === 'off') throw new DevicePushError('server', 'missing_registration')
  setNotificationPromptDeferral(id, 'daily')
  deviceChanged()
  return state
}

/** Call directly from the tap. Success requires a server row and a matching worker binding. */
export async function enableDevicePush(id: string): Promise<DeviceState> {
  connections.get(id)?.abort()
  const operation = new AbortController()
  connections.set(id, operation)
  try {
    return await connectDevice(id, operation.signal)
  } finally {
    if (connections.get(id) === operation) connections.delete(id)
  }
}

export async function disableDevicePush(id: string) {
  connections.get(id)?.abort()
  await repairs.get(id)?.catch((error) => warnDevicePush('The pending notification repair did not finish.', error))
  const registration = await worker()
  if (!registration?.pushManager) return

  const clear = changeBinding('clear', id)
  const remove = async () => {
    const subscription = await withNetworkTimeout(() => registration.pushManager.getSubscription(), 1800)
    if (!subscription) return
    const unsubscribed = withNetworkTimeout(() => subscription.unsubscribe(), 1800)
    const deleted = navigator.onLine ? withNetworkTimeout(async (signal) => {
      const { error } = await supabase.from('push_subscriptions').delete().eq('profile_id', id)
        .eq('endpoint', subscription.endpoint).abortSignal(signal)
      if (error) throw new Error('Device subscription could not be removed')
    }, 1800) : Promise.resolve()
    await Promise.all([unsubscribed, deleted])
  }
  const results = await Promise.allSettled([clear, remove()])
  deviceChanged()
  if (results.some((result) => result.status === 'rejected')) throw new Error('Device cleanup incomplete')
}

/** Clears this device before ending the staff auth session, even on a weak connection. */
export async function signOutStaff(id: string, scope: 'global' | 'local' = 'global') {
  try {
    await disableDevicePush(id)
  } catch {
    console.warn('Device notification cleanup could not be fully confirmed.')
  }
  if (storedSessionUserId() === id) await signOutCleaner(scope)
}

export async function sendDeviceTest(language: Language) {
  const registration = await worker()
  const subscription = await registration?.pushManager?.getSubscription()
  if (!subscription) return 'device_not_enabled'
  const { data, error } = await withNetworkTimeout((signal) =>
    supabase.functions.invoke<{ code: string }>('send-test-notification', {
      body: { endpoint: subscription.endpoint, language }, signal,
    }), 14000)
  if (!error) return data?.code ?? 'test_failed'
  const status = (error as { context?: { status?: number } }).context?.status
  return status === 429 ? 'please_wait' : status === 410 || status === 404 ? 'device_expired' : 'test_failed'
}
