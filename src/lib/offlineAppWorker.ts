/** Prepares cleaner launches with the existing root-scoped worker. */
export async function registerOfflineWorker() {
  const workers = navigator.serviceWorker
  if (!await workers.getRegistration('/')) {
    await workers.register('/offline-worker.js', { scope: '/', updateViaCache: 'none' })
  }
}

/** Waits for the installed worker to become ready to activate. */
export async function findWaitingOfflineWorker(signal: AbortSignal) {
  const registration = await navigator.serviceWorker.getRegistration('/')
  if (!registration) return null
  if (!registration.waiting && !registration.installing) await registration.update()
  signal.throwIfAborted()
  const installing = registration.installing
  if (!registration.waiting && installing) {
    await new Promise<void>((resolve) => {
      const settled = () => {
        if (installing.state !== 'installing' && installing.state !== 'parsed') resolve()
      }
      installing.addEventListener('statechange', settled, { signal })
      signal.addEventListener('abort', () => resolve(), { once: true })
      settled()
    })
  }
  signal.throwIfAborted()
  return registration.waiting
}

/** Asks the waiting worker to activate and waits for this tab's controller to change. */
export function activateOfflineWorker(waiting: ServiceWorker, signal: AbortSignal) {
  return new Promise<void>((resolve) => {
    navigator.serviceWorker.addEventListener('controllerchange', () => resolve(), { once: true, signal })
    signal.addEventListener('abort', () => resolve(), { once: true })
    waiting.postMessage('APPLY_APP_UPDATE')
  })
}
