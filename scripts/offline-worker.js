/* global SHELL_CACHE, BUILD_ASSETS */
const { caches, fetch, Request, Response, URL, AbortController, setTimeout, clearTimeout } = globalThis
const shell = '/'
const assets = new Set(BUILD_ASSETS)
const shellPrefix = 'mr-brush-shell-'
const fontCache = 'mr-brush-public-fonts'

globalThis.addEventListener('install', (event) => {
  event.waitUntil(caches.open(SHELL_CACHE).then((cache) => cache.addAll(
    [shell, ...assets].map((path) => new Request(path, { cache: 'reload', credentials: 'omit' })),
  )))
})

async function removeOldShells(keep) {
  const keys = await caches.keys()
  await Promise.all(keys.filter((key) => key.startsWith(shellPrefix) && key !== keep)
    .map((key) => caches.delete(key)))
}

globalThis.addEventListener('activate', (event) => {
  event.waitUntil(removeOldShells(SHELL_CACHE).then(() => globalThis.clients.claim()))
})

globalThis.addEventListener('message', (event) => {
  if (event.data === 'APPLY_APP_UPDATE') event.waitUntil(globalThis.skipWaiting())
})

async function networkFirst(request) {
  const controller = new AbortController()
  const timeout = setTimeout(() => controller.abort(), 3500)
  try {
    const response = await fetch(request, { signal: controller.signal, cache: 'no-cache' })
    if (response.status < 500) {
      if (response.ok && response.headers.get('content-type')?.includes('text/html')) {
        const html = await response.clone().text()
        if (!html.includes('name="mr-brush-offline"')) {
          // A build without the offline plugin retires an already installed worker.
          await Promise.allSettled([globalThis.registration.unregister(), removeOldShells(), caches.delete(fontCache)])
        }
      }
      return response
    }
  } catch {
    // The shell was saved with this worker's assets during installation.
  } finally {
    clearTimeout(timeout)
  }
  const cache = await caches.open(SHELL_CACHE)
  return await cache.match(shell) ?? Response.error()
}

async function cacheFirst(request, key, name) {
  const cache = await caches.open(name)
  const saved = await cache.match(key)
  if (saved) return saved
  const response = await fetch(request)
  if (response.ok || response.type === 'opaque') await cache.put(key, response.clone())
  return response
}

globalThis.addEventListener('fetch', (event) => {
  const { request } = event
  if (request.method !== 'GET' || request.headers.has('authorization')) return
  const url = new URL(request.url)
  if (url.origin === globalThis.location.origin) {
    if (request.mode === 'navigate' && (url.pathname === shell || url.pathname.startsWith('/cleaner/'))) {
      event.respondWith(networkFirst(request))
    } else if (!url.search && assets.has(url.pathname)) {
      event.respondWith(cacheFirst(request, url.pathname, SHELL_CACHE))
    }
  } else if (url.origin === 'https://fonts.gstatic.com' && url.pathname.startsWith('/s/') && request.destination === 'font') {
    event.respondWith(cacheFirst(request, request, fontCache))
  } else if (url.origin === 'https://fonts.googleapis.com' && url.pathname === '/css2' && request.destination === 'style') {
    event.respondWith(cacheFirst(request, request, fontCache))
  }
})

const pushRoutes = {
  complaint: { role: 'supervisor', path: '/supervisor/issues', perEvent: true },
  reclean: { role: 'cleaner', path: '/cleaner/notifications' },
  evening: { role: 'cleaner', path: '/cleaner/home' },
  payroll: { role: 'supervisor', path: '/supervisor/pay-records' },
  shift_summary: { role: 'supervisor', path: '/supervisor/jobs', perEvent: true },
  shift_nudge: { role: 'cleaner', path: '/cleaner/home', perEvent: true },
  shift_not_started: { role: 'supervisor', path: '/supervisor/jobs', perEvent: true },
  shift_finished: { role: 'supervisor', path: '/supervisor/jobs', perEvent: true },
  shift_unfinished: { role: 'supervisor', path: '/supervisor/jobs', perEvent: true },
}
const pushHomes = { cleaner: '/cleaner/home', supervisor: '/supervisor/dashboard' }

function updatePushBinding(action, owner) {
  return new Promise((resolve, reject) => {
    const open = globalThis.indexedDB.open('mr-brush-push-device', 1)
    open.onupgradeneeded = () => open.result.createObjectStore('device')
    open.onerror = () => reject(new Error('Could not open device notification state'))
    open.onsuccess = () => {
      const db = open.result
      const tx = db.transaction('device', 'readwrite')
      const store = tx.objectStore('device')
      const request = store.get('binding')
      let binding = null
      request.onsuccess = () => {
        binding = request.result ?? null
        if (action === 'bind' && owner && binding?.owner !== owner) {
          binding = { owner, received: false }
          store.put(binding, 'binding')
        } else if ((action === 'clear' && binding?.owner === owner)
          || (action === 'keep' && binding && binding.owner !== owner)) {
          binding = null
          store.delete('binding')
        } else if (action === 'receipt' && binding && binding.owner === owner) {
          binding = { ...binding, received: true }
          store.put(binding, 'binding')
        }
      }
      tx.oncomplete = () => {
        db.close()
        resolve(binding)
      }
      tx.onabort = () => {
        db.close()
        reject(new Error('Could not update device notification state'))
      }
    }
  })
}

async function closeStaffNotifications(shouldClose = () => true) {
  const notifications = await globalThis.registration.getNotifications()
  for (const notification of notifications) {
    if (notification.tag.startsWith('mr-brush-') && shouldClose(notification.data?.owner)) notification.close()
  }
}

globalThis.addEventListener('message', (event) => {
  const message = event.data
  if (message?.type !== 'MR_BRUSH_PUSH_DEVICE' || !event.ports[0]) return
  const port = event.ports[0]
  if (!['read', 'bind', 'clear', 'keep'].includes(message.action)) return
  if (!event.source?.url || new URL(event.source.url).origin !== globalThis.location.origin) return
  event.waitUntil((async () => {
    try {
      const binding = await updatePushBinding(message.action, message.owner)
      if (!binding && (message.action === 'clear' || message.action === 'keep')) await closeStaffNotifications()
      if (binding && message.action === 'bind') await closeStaffNotifications((owner) => owner !== binding.owner)
      port.postMessage({ ok: true, binding })
    } catch {
      port.postMessage({ ok: false })
    }
  })())
})

function pushDestination(data) {
  if (data.kind === 'test') {
    return ['/cleaner/profile', '/supervisor/profile'].includes(data.path) ? data.path : null
  }
  if (!Object.hasOwn(pushRoutes, data.kind)) return null
  const route = pushRoutes[data.kind]
  if (route.role !== data.role) return null
  if (data.url === undefined) return pushHomes[route.role]
  return data.url === route.path ? route.path : null
}

async function presentStaffPush(payload) {
  if (!payload || typeof payload.owner !== 'string' || typeof payload.title !== 'string'
    || typeof payload.body !== 'string' || !pushDestination(payload)) return
  const binding = await updatePushBinding('read')
  if (binding?.owner !== payload.owner) return

  const eventId = pushRoutes[payload.kind]?.perEvent
    && typeof payload.eventId === 'string' && /^[0-9a-f-]{36}$/.test(payload.eventId) ? payload.eventId : null
  const tag = 'mr-brush-' + payload.kind + (eventId ? '-' + eventId : '')
  await globalThis.registration.showNotification(payload.title, {
    body: payload.body, tag, icon: '/icon-192.png',
    data: { path: payload.path, url: payload.url, role: payload.role, owner: payload.owner, kind: payload.kind, eventId },
  })
  if (payload.kind !== 'test') {
    if ((await updatePushBinding('read'))?.owner !== payload.owner) await closeStaffNotifications((owner) => owner === payload.owner)
    return
  }
  const receipt = await updatePushBinding('receipt', payload.owner)
  if (receipt?.owner !== payload.owner) {
    await closeStaffNotifications((owner) => owner === payload.owner)
    return
  }
  const windows = await globalThis.clients.matchAll({ type: 'window' })
  windows.forEach((client) => client.postMessage({ type: 'MR_BRUSH_PUSH_RECEIVED' }))
}

globalThis.addEventListener('push', (event) => {
  event.waitUntil((async () => {
    try {
      await presentStaffPush(event.data?.json())
    } catch {
      console.warn('Could not present the notification.')
    }
  })())
})

globalThis.addEventListener('notificationclick', (event) => {
  event.notification.close()
  event.waitUntil((async () => {
    const data = event.notification.data ?? {}
    // Stage 1 test notifications may still be present when the new worker activates.
    const path = pushDestination(event.notification.tag === 'mr-brush-test' ? { ...data, kind: 'test' } : data)
    if (!path || typeof data.owner !== 'string') return
    const binding = await updatePushBinding('read')
    if (binding?.owner !== data.owner) return
    const base = new URL(path, globalThis.location.origin)
    // The app records that the alert was opened; a missed alert is texted only if this never happens.
    const openedId = typeof data.eventId === 'string' && /^[0-9a-f-]{36}$/.test(data.eventId) ? data.eventId : null
    const windows = await globalThis.clients.matchAll({ type: 'window', includeUncontrolled: true })
    const existing = windows.find((client) => client.url === base.href)
    if (existing) {
      await existing.focus()
      if (openedId) existing.postMessage({ type: 'MR_BRUSH_NOTIFICATION_OPENED', id: openedId })
      return
    }
    const target = new URL(base)
    if (openedId) target.searchParams.set('n', openedId)
    await globalThis.clients.openWindow(target.href)
  })().catch(() => console.warn('Could not open the notification destination.')))
})
