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
    const bind = (owner) => send({ type: 'MR_BRUSH_PUSH_DEVICE', action: 'bind', owner })
    const run = (action, data) => send({ type: 'fixture', action, data })
    const owner = 'fixture-supervisor'
    const push = { kind: 'complaint', owner, role: 'supervisor',
      title: 'New complaint: Fixture', body: 'Fixture body', url: '/supervisor/issues' }
    await bind(owner)
    const arrival = await run('push', push)
    assert.equal(arrival.shown[0].icon, '/icon-192.png')
    assert.equal(arrival.shown[0].tag, 'mr-brush-complaint')
    const repeat = await run('push', { ...push, title: 'New complaint: Replaced' })
    assert.equal(repeat.shown.length, 1)
    assert.equal(repeat.shown[0].title, 'New complaint: Replaced')
    for (const url of ['https://example.invalid', '//example.invalid', '/supervisor/../cleaner/home', '/supervisor/issues?bad=true', null]) {
      const badPush = await run('push', { ...push, url, title: 'Should not appear' })
      assert.equal(badPush.shown[0].title, 'New complaint: Replaced')
      assert.deepEqual((await run('click', { fake: { ...push, url } })).clicks, [])
    }
    assert.deepEqual((await run('click', { tag: 'mr-brush-complaint' })).clicks, [origin + '/supervisor/issues'])
    const payroll = { ...push, kind: 'payroll', url: '/supervisor/pay-records' }
    await run('push', payroll)
    assert.equal((await run('click', { tag: 'mr-brush-payroll' })).clicks.at(-1), origin + '/supervisor/pay-records')
    await run('push', { ...push, url: undefined })
    assert.equal((await run('click', { tag: 'mr-brush-complaint' })).clicks.at(-1), origin + '/supervisor/dashboard')
    const result = { ...push, kind: 'shift_finished', url: '/supervisor/jobs',
      eventId: '00000000-0000-4000-8000-000000000001', title: 'Fixture shift complete' }
    const separate = { ...result, eventId: '00000000-0000-4000-8000-000000000002' }
    await run('push', result)
    await run('push', separate)
    const twoResults = await run('push', { ...result, title: 'Fixture repeat' })
    const results = twoResults.shown.filter((item) => item.data.kind === 'shift_finished')
    assert.equal(results.length, 2)
    assert.equal(results.find((item) => item.tag.endsWith(result.eventId)).title, 'Fixture repeat')
    assert.equal((await run('click', { tag: results[0].tag })).clicks.at(-1), origin + '/supervisor/jobs')
    const unsafe = await run('push', { ...result, role: 'cleaner', title: 'Wrong role' })
    assert(!unsafe.shown.some((item) => item.title === 'Wrong role'))
    const cleaner = 'fixture-cleaner'
    await send({ type: 'MR_BRUSH_PUSH_DEVICE', action: 'clear', owner })
    await bind(cleaner)
    assert.equal((await run('push', push)).shown.length, 0)
    await run('push', { kind: 'reclean', owner: cleaner, role: 'cleaner',
      url: '/cleaner/notifications', title: 'Fixture request', body: 'Fixture note' })
    assert.equal((await run('click', { tag: 'mr-brush-reclean' })).clicks.at(-1), origin + '/cleaner/notifications')
    await run('push', { ...result, kind: 'shift_nudge', owner: cleaner, role: 'cleaner', url: '/cleaner/home' })
    assert.equal((await run('click', { tag: 'mr-brush-shift_nudge-' + result.eventId })).clicks.at(-1), origin + '/cleaner/home')
    await run('push', { kind: 'test', owner: cleaner, path: '/cleaner/profile', title: 'Test', body: 'Fixture' })
    const receipt = await send({ type: 'MR_BRUSH_PUSH_DEVICE', action: 'read', owner: cleaner })
    assert.equal(receipt.binding.received, true)
    assert.equal((await run('click', { tag: 'mr-brush-test' })).clicks.at(-1), origin + '/cleaner/profile')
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
