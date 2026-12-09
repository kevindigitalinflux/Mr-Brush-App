import type { Language } from './i18n'
import { withNetworkTimeout } from './cleanerCache'
import { signOutCleaner, storedSessionUserId } from './cleanerSession'
import { isAppleMobile, isInstalledApp } from './installApp'
import { classifyDevicePush, type DeviceState } from './notificationSetup'
import { PUSH_PUBLIC_KEY } from './pushPublicKey'
import { supabase } from './supabase'

export type WorkerBinding = { owner: string; received: boolean } | null

export function pushAvailability() {
  if (isAppleMobile() && !isInstalledApp()) return 'install'
  if (!('Notification' in window) || !('serviceWorker' in navigator) || !('PushManager' in window)) return 'unsupported'
  return Notification.permission === 'denied' ? 'blocked' : 'ready'
}

async function worker() {
  if (!('serviceWorker' in navigator)) return null
  return await navigator.serviceWorker.getRegistration('/')
}

async function changeBinding(type: 'read' | 'bind' | 'clear' | 'keep', owner?: string) {
  const active = (await worker())?.active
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
  }), 1800)
}

export async function reconcilePushOwner(owner?: string) {
  try {
    await changeBinding('keep', owner)
  } catch {
    console.warn('Could not reconcile device notification ownership.')
  }
}

export async function liveDeviceState(id: string): Promise<DeviceState> {
  if (pushAvailability() !== 'ready' || Notification.permission !== 'granted') return 'off'
  const registration = await worker()
  const subscription = await registration?.pushManager?.getSubscription()
  if (!subscription) return 'off'
  const { data, error } = await withNetworkTimeout(async (signal) => supabase.from('push_subscriptions')
    .select('id').eq('profile_id', id).eq('endpoint', subscription.endpoint).is('disabled_at', null)
    .abortSignal(signal).maybeSingle(), 3000)
  if (error) throw new Error('Device status could not be read')
  const binding = await changeBinding('read')
  return classifyDevicePush(!!data, binding?.owner, id, binding?.received ?? false)
}

export async function enableDevicePush(id: string) {
  if (pushAvailability() !== 'ready') return false
  if (!/^[A-Za-z0-9_-]{87}$/.test(PUSH_PUBLIC_KEY)) throw new Error('Push is not configured')
  // Start permission directly in the tap before any other asynchronous work.
  const permission = await Notification.requestPermission()
  if (permission !== 'granted') return false
  const registration = await withNetworkTimeout(() => navigator.serviceWorker.ready, 4000)
  const raw = atob(PUSH_PUBLIC_KEY.replace(/-/g, '+').replace(/_/g, '/') + '=')
  const applicationServerKey = Uint8Array.from(raw, (char) => char.charCodeAt(0))
  const subscription = await registration.pushManager.getSubscription()
    ?? await registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey })
  const { keys } = subscription.toJSON()
  if (!keys?.p256dh || !keys.auth || storedSessionUserId() !== id) throw new Error('Push registration was interrupted')
  const { error } = await withNetworkTimeout(async (signal) => supabase.rpc('save_push_subscription', {
    p_endpoint: subscription.endpoint, p_p256dh: keys.p256dh, p_auth_key: keys.auth, p_user_agent: navigator.userAgent,
  }).abortSignal(signal))
  if (error || storedSessionUserId() !== id) throw new Error('Push registration was interrupted')
  const binding = await changeBinding('bind', id)
  if (binding?.owner !== id) throw new Error('Push ownership could not be confirmed')
  return true
}

export async function disableDevicePush(id: string) {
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
