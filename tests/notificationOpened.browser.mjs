import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { readFile } from 'node:fs/promises'
import { chromium, devices, webkit } from 'playwright'

const worker = await readFile(new URL('../scripts/offline-worker.js', import.meta.url), 'utf8')
const harness = `
const shown = new Map()
const clicks = []
globalThis.registration.showNotification = async (title, options) => {
  const item = { title, ...options, close: () => shown.delete(options.tag) }
  shown.set(options.tag, item)
}
globalThis.registration.getNotifications = async () => [...shown.values()]
globalThis.clients.openWindow = async (url) => { clicks.push(url); return null }
globalThis.addEventListener('message', (event) => {
  if (event.data?.type !== 'fixture') return
  const { action, data } = event.data
  event.waitUntil((async () => {
    if (action === 'push' || action === 'click') {
      const synthetic = new Event(action === 'push' ? 'push' : 'notificationclick')
      if (action === 'push') {
        Object.defineProperty(synthetic, 'data', { value: { json: () => data } })
      } else {
        Object.defineProperty(synthetic, 'notification', { value: data.fake
          ? { data: data.fake, tag: data.tag, close() {} } : shown.get(data.tag) })
      }
      let promise
      synthetic.waitUntil = (work) => { promise = work }
      globalThis.dispatchEvent(synthetic)
      await promise
    }
    event.ports[0].postMessage({ shown: [...shown.values()].map(({ close, ...item }) => item), clicks })
  })())
})
`
const server = createServer((req, res) => {
  if (req.url === '/offline-worker.js') {
    res.writeHead(200, { 'content-type': 'text/javascript' })
    res.end('const SHELL_CACHE = "mr-brush-shell-fixture"; const BUILD_ASSETS = [];\n' + worker + harness)
    return
  }
  res.writeHead(200, { 'content-type': 'text/html' })
  res.end('<meta name="mr-brush-offline" content="enabled"><h1>Fixture app</h1>')
})
await new Promise((resolve, reject) => {
  server.once('error', reject)
  server.listen(0, '127.0.0.1', resolve)
})
const origin = 'http://127.0.0.1:' + server.address().port

async function exercise(engine, profile, label, options) {
  const browser = await engine.launch(options)
  try {
    const page = await browser.newPage(profile)
    await page.goto(origin)
    await page.evaluate(async () => {
      await navigator.serviceWorker.register('/offline-worker.js')
      await navigator.serviceWorker.ready
    })
    const send = (message) => page.evaluate(async (input) => {
      const registration = await navigator.serviceWorker.ready
      return new Promise((resolve, reject) => {
        const channel = new MessageChannel()
        const timer = setTimeout(() => reject(new Error('Fixture worker did not respond')), 5000)
        channel.port1.onmessage = (event) => { clearTimeout(timer); resolve(event.data) }
        registration.active.postMessage(input, [channel.port2])
      })
    }, message)
    const run = (action, data) => send({ type: 'fixture', action, data })
    const owner = 'fixture-supervisor'
    await send({ type: 'MR_BRUSH_PUSH_DEVICE', action: 'bind', owner })
    const id = '11111111-2222-4333-8444-555555555555'
    const base = { owner, role: 'supervisor', title: 'Fixture', body: 'Fixture body', url: '/supervisor/issues' }

    // A tapped complaint or shift alert opens with the alert id, so the app can record that it was opened.
    await run('push', { ...base, kind: 'complaint', eventId: id })
    assert.deepEqual((await run('click', { tag: 'mr-brush-complaint-' + id })).clicks, [origin + '/supervisor/issues?n=' + id])
    await run('push', { ...base, kind: 'shift_unfinished', url: '/supervisor/jobs', eventId: id })
    assert.equal((await run('click', { tag: 'mr-brush-shift_unfinished-' + id })).clicks.at(-1), origin + '/supervisor/jobs?n=' + id)

    // Without an id, or with a malformed one, nothing is added to the address.
    await run('push', { ...base, kind: 'complaint' })
    assert.equal((await run('click', { tag: 'mr-brush-complaint' })).clicks.at(-1), origin + '/supervisor/issues')
    await run('push', { ...base, kind: 'complaint', eventId: 'not-a-real-id' })
    assert.equal((await run('click', { tag: 'mr-brush-complaint' })).clicks.at(-1), origin + '/supervisor/issues')
    // Kinds that are not part of the text fallback never carry an id.
    await run('push', { ...base, kind: 'payroll', url: '/supervisor/pay-records', eventId: id })
    assert.equal((await run('click', { tag: 'mr-brush-payroll' })).clicks.at(-1), origin + '/supervisor/pay-records')
    console.log(label + ' passed')
  } finally {
    await browser.close()
  }
}

try {
  await exercise(webkit, devices['iPhone 13'], 'iPhone 13 WebKit')
  await exercise(chromium, devices['Pixel 7'], 'Pixel 7 Chromium', { channel: 'chrome' })
} finally {
  server.close()
}
