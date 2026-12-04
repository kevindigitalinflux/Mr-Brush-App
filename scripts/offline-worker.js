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
