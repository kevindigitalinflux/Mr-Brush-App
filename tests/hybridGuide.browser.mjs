import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdir, readFile } from 'node:fs/promises'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { londonTodayString } from '../src/lib/dateRange.ts'
import { chromium, devices, webkit } from 'playwright'

const origin = 'http://127.0.0.1:4262'
const site = 'dist/hybrid-guide-fixture'
const screenshots = 'hybrid-guide-screenshots.local'
const uid = (number) => '00000000-0000-4000-8000-' + String(number).padStart(12, '0')
const cleaner = uid(4), other = uid(8), facility = uid(12), supervisor = uid(15), secondCleaner = uid(5)
const readinessShots = join(tmpdir(), 'mr-brush-guide-readiness-v2')
const reports = []
let reportStatus = 200
let readiness = [], readinessStatus = 200, readinessHold, corruptFirstPhoto = false
const manifestKey = 'guide/' + cleaner
const photoKey = (index) => 'photo/' + cleaner + '/' + facility + '/' + index + '.jpg'
const guideLink = (page) => page.getByRole('button', { name: /^Site guide/ })
const locale = (en) => ({ en, es: en })
const photoNames = Array.from({ length: 29 }, (_, index) => (index + 1) + '.jpg')
const rows = [
  {
    id: uid(13), facility_id: facility, sort: 1, slug: 'fixture-access', time_label: null, summary: null,
    title: locale('Fixture entrance'),
    steps: [{ t: locale('Check the fixture intercom'), code: 'DEMO-000', code_label: locale('Test code'), photos: photoNames.slice(0, 3) }],
  },
  {
    id: uid(14), facility_id: facility, sort: 10, slug: 'fixture-tasks', time_label: null, summary: null,
    title: locale('Fixture daily tasks'),
    steps: [{ t: locale('Check the synthetic work area'), photos: photoNames.slice(3) }],
  },
]
const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
execFileSync(process.execPath, ['node_modules/vite/bin/vite.js', 'build', '--outDir', site], {
  env: {
    ...process.env, VITE_SUPABASE_URL: origin, VITE_SUPABASE_ANON_KEY: 'fixture-key',
    VITE_N8N_WEBHOOK_URL: origin + '/blocked-submit', VITE_N8N_SHIFT_COMPLETE_WEBHOOK: origin + '/blocked-shift',
    VITE_N8N_RECLEAN_ACK_WEBHOOK: origin + '/blocked-ack', VITE_N8N_RECURRING_SYNC_WEBHOOK: origin + '/blocked-sync',
  },
  stdio: 'inherit',
})

const csp = (await readFile(site + '/_headers', 'utf8')).match(/Content-Security-Policy: (.+)/)[1]
const jpeg = await readFile(new URL('./fixtures/cleaner-avatar.jpg', import.meta.url))
function filler(length) {
  const segment = Buffer.alloc(length + 2)
  segment.writeUInt16BE(0xffef, 0) // An application marker with no effect on decoded pixels.
  segment.writeUInt16BE(length, 2)
  return segment
}
const photo = Buffer.concat([jpeg.subarray(0, 2), filler(48_000), filler(48_000), jpeg.subarray(2)])
const guide = '/cleaner/guide', home = '/cleaner/home'
const checkedPhotos = (page) => page.getByText(/Site guide on this phone: 29 of 29 photos ready/)
let policyStatus, responseDelay, generation, backendErrors, downloadRequests, rejectFirstPhoto, rejectedPhotos
function reset() {
  reports.length = 0
  reportStatus = 200
  corruptFirstPhoto = false
  policyStatus = 200
  responseDelay = 0
  generation = 1
  backendErrors = []
  downloadRequests = []
  rejectFirstPhoto = false
  rejectedPhotos = 0
}

const server = createServer(async (req, res) => {
  const url = new URL(req.url, origin)
  const path = url.pathname
  const send = (data, status = 200) => {
    res.writeHead(status, { 'content-type': 'application/json', 'cache-control': 'no-store' })
    res.end(JSON.stringify(data))
  }
  try {
    if (req.method === 'HEAD') {
      res.writeHead(200, { 'content-range': '*/0' })
      res.end()
    } else if (path === '/rest/v1/profiles') {
      const id = url.searchParams.get('id')?.slice(3)
      const profile = (id) => ({ id, display_id: id === supervisor ? 'S0003' : id === cleaner ? 'C0004' : id === secondCleaner ? 'C0005' : 'C9998',
        role: id === supervisor ? 'supervisor' : 'cleaner', full_name: id === supervisor ? 'Fixture Supervisor' : 'Fixture Cleaner',
        company_id: uid(20), language_preference: 'en', is_active: true })
      if (url.searchParams.get('id')?.startsWith('in.')) send([cleaner, other, secondCleaner].map(profile))
      else send(id ? profile(id) : [])
    } else if (path === '/rest/v1/rpc/report_guide_saved') {
      const body = []
      for await (const chunk of req) body.push(chunk)
      const payload = JSON.parse(Buffer.concat(body))
      assert.deepEqual(payload, { p_facility_id: facility })
      reports.push(payload)
      send(reportStatus === 200 ? null : { message: 'Fixture report failed' }, reportStatus)
    } else if (path === '/rest/v1/rpc/supervisor_guide_readiness') {
      if (readinessHold) await readinessHold
      send(readinessStatus === 200 ? readiness : { message: 'Fixture readiness unavailable' }, readinessStatus)
    } else if (path === '/rest/v1/facility_guide_sections') {
      const status = policyStatus
      const variant = generation
      await delay(responseDelay)
      if (status === 401 || status === 403) {
        send({ code: '42501', message: 'Fixture guide denied' }, status)
      } else if (status === 204) {
        send([])
      } else {
        const current = structuredClone(rows)
        if (variant > 1) current[0].steps[0].t = locale('Check the updated fixture intercom')
        send(current)
      }
    } else if (path === '/storage/v1/object/sign/facility-guide' && req.method === 'POST') {
      const request = []
      for await (const chunk of req) request.push(chunk)
      const { paths } = JSON.parse(Buffer.concat(request))
      assert(paths.every((object) => object.startsWith(facility + '/')))
      send(paths.map((item) => ({ path: item, signedURL: '/object/sign/facility-guide/' + item + '?generation=' + generation })))
    } else if (path.startsWith('/storage/v1/object/sign/facility-guide/') && req.method === 'GET') {
      const name = path.split('/').at(-1)
      downloadRequests.push(name)
      if (rejectFirstPhoto && name === '1.jpg') {
        rejectedPhotos++
        send({ message: 'Fixture image unavailable' }, 404)
        return
      }
      res.writeHead(200, { 'content-type': 'image/jpeg', 'cache-control': 'no-store' })
      res.end(corruptFirstPhoto && name === '1.jpg' ? Buffer.from('not a jpeg') : photo)
    } else if (path === '/auth/v1/logout' && req.method === 'POST') {
      res.writeHead(204)
      res.end()
    } else if (path === '/rest/v1/rpc/staff_shift_alerts_enabled') {
      send(false)
    } else if (path.startsWith('/rest/v1/rpc/')) {
      assert.ok(['/rest/v1/rpc/get_my_profile_photo', '/rest/v1/rpc/get_my_contact',
        '/rest/v1/rpc/supervisor_team_setup', '/rest/v1/rpc/get_team_contact'].includes(path), path)
      send(null)
    } else if (path.startsWith('/rest/v1/')) {
      assert.equal(req.method, 'GET')
      send([])
    } else {
      assert.equal(req.method, 'GET')
      const file = path === '/' || !path.split('/').at(-1).includes('.') ? '/index.html' : path
      const ext = file.split('.').at(-1)
      let bytes = await readFile(site + file)
      if (ext === 'html') bytes = bytes.toString().replace(/<link[^>]*fonts\.(?:googleapis|gstatic)\.com[^>]*>/g, '')
      const mime = { html: 'text/html', css: 'text/css', js: 'text/javascript', svg: 'image/svg+xml', json: 'application/json', png: 'image/png' }
      res.writeHead(200, { 'content-type': mime[ext] ?? 'application/octet-stream', 'content-security-policy': csp, 'cache-control': 'no-store' })
      res.end(bytes)
    }
  } catch (error) {
    backendErrors.push(String(error.message))
    if (!res.headersSent) res.writeHead(500)
    res.end()
  }
})
await new Promise((resolve, reject) => {
  server.once('error', reject)
  server.listen(4262, '127.0.0.1', resolve)
})

const encode = (o) => Buffer.from(JSON.stringify(o)).toString('base64url')
function session(id) {
  const exp = Math.floor(Date.now() / 1000) + 3600
  return {
    access_token: encode({ alg: 'HS256' }) + '.' + encode({ sub: id, exp }) + '.fixture',
    refresh_token: 'fixture', expires_at: exp, expires_in: 3600, token_type: 'bearer',
    user: { id, aud: 'authenticated', role: 'authenticated', app_metadata: {}, user_metadata: {} },
  }
}

// Uses the browser's actual IndexedDB store, including its structured clone implementation.
async function idb(page, action, key) {
  return page.evaluate(async ({ action, key }) => {
    const db = await new Promise((resolve, reject) => {
      const req = indexedDB.open('mr_brush_cleaner_guide')
      req.onsuccess = () => resolve(req.result)
      req.onerror = () => reject(req.error)
    })
    try {
      if (!db.objectStoreNames.contains('guide')) return null
      const tx = db.transaction('guide', action === 'corrupt' || action === 'delete' ? 'readwrite' : 'readonly')
      const complete = new Promise((resolve, reject) => {
        tx.oncomplete = resolve
        tx.onerror = () => reject(tx.error)
      })
      const store = tx.objectStore('guide')
      if (action === 'corrupt') {
        store.put({ bytes: new Uint8Array([1, 4, 7]).buffer, mime: 'image/jpeg', size: 3 }, key)
        await complete
        return null
      }
      if (action === 'delete') {
        store.delete(key)
        await complete
        return null
      }
      const request = store.getAll()
      const items = await new Promise((resolve, reject) => {
        request.onsuccess = () => resolve(request.result)
        request.onerror = () => reject(request.error)
      })
      return items.map((item) => item?.bytes instanceof ArrayBuffer ? { bytes: item.bytes.byteLength, size: item.size }
        : item?.sections ? { text: new TextEncoder().encode(JSON.stringify(item)).length } : { hasBlob: item instanceof Blob })
    } finally {
      db.close()
    }
  }, { action, key })
}

async function until(check, description, timeout = 12_000) {
  const end = Date.now() + timeout
  while (Date.now() < end) {
    if (await check()) return
    await delay(80)
  }
  assert.fail(description)
}

async function openAll(page) {
  for (const name of ['Fixture entrance', 'Fixture daily tasks']) {
    const section = page.getByRole('button', { name: new RegExp('^' + name) })
    if (await section.getAttribute('aria-expanded') === 'false') {
      await section.evaluate((element) => element.scrollIntoView({ block: 'center' }))
      await section.click()
    }
  }
}

async function checkImages(page, expected, protocol) {
  const images = page.locator('button[aria-label="Open photo"] img')
  let summary
  try {
    await until(async () => {
      summary = await images.evaluateAll((nodes, expectedProtocol) => {
        nodes.forEach((img) => { img.loading = 'eager' })
        return {
          count: nodes.length,
          complete: nodes.filter((img) => img.complete).length,
          decoded: nodes.filter((img) => img.complete && img.naturalWidth > 0 && (expectedProtocol === 'saved' ? /^(blob|data):/.test(img.src) : img.src.startsWith(expectedProtocol))).length,
        }
      }, protocol)
      return summary.count === expected && summary.decoded === expected
    }, 'Expected ' + expected + ' decoded ' + protocol + ' images')
  } catch (error) {
    console.error('Image fixture counts', summary)
    throw error
  }
}

async function screenshot(page, name) {
  const entrance = page.getByRole('heading', { name: 'Site guide', exact: true })
  await entrance.evaluate((element) => element.scrollIntoView({ block: 'start' }))
  await page.screenshot({ path: screenshots + '/' + name + '.png' })
}

async function offlineNavigation(page, ctx, engine) {
  await ctx.setOffline(true)
  try {
    await page.reload({ timeout: 9000 })
    await page.getByRole('button', { name: /^Fixture entrance/ }).waitFor({ timeout: 8000 })
    return true
  } catch (error) {
    if (engine !== 'webkit' || !/internal error/i.test(String(error))) throw error
    console.log('Known Windows WebKit fully offline reload internal error. Retrying checks by in-app navigation.')
    await ctx.setOffline(false)
    await page.goto(origin + home)
    await guideLink(page).waitFor()
    await ctx.setOffline(true)
    await guideLink(page).click()
    return false
  }
}

async function verify(browser, profile, engine, name) {
  reset()
  const ctx = await browser.newContext(profile)
  await ctx.route(/^(?!http:\/\/127\.0\.0\.1:4262(?:\/|$))https?:\/\//, (route) => route.abort())
  const page = await ctx.newPage()
  page.setDefaultTimeout(12_000)
  const warnings = []
  page.on('console', (entry) => { if (entry.type() === 'warning') warnings.push(entry.text()) })
  try {
    await page.goto(origin + '/login')
    await page.evaluate((auth) => {
      localStorage.setItem('sb-127-auth-token', JSON.stringify(auth))
      localStorage.setItem('mr_brush_lang', 'en')
    }, session(cleaner))

    // A rolled-back build used this store/key. Start with a synthetic legacy record.
    await page.evaluate(async (id) => {
      const db = await new Promise((resolve, reject) => {
        const req = indexedDB.open('mr_brush_cleaner_work', 2)
        req.onupgradeneeded = () => { if (!req.result.objectStoreNames.contains('work')) req.result.createObjectStore('work') }
        req.onsuccess = () => resolve(req.result)
        req.onerror = () => reject(req.error)
      })
      await new Promise((resolve, reject) => {
        const tx = db.transaction('work', 'readwrite')
        tx.objectStore('work').put({ copy: { sections: ['legacy fixture'], photos: {} } }, 'guide/' + id)
        tx.oncomplete = resolve
        tx.onerror = () => reject(tx.error)
      })
      db.close()
    }, cleaner)

    await page.goto(origin + home)
    await guideLink(page).waitFor()
    await page.evaluate(() => navigator.serviceWorker.ready.then(() => undefined))
    await page.waitForFunction(() => !!navigator.serviceWorker.controller)
    await page.goto(origin + '/cleaner/profile')
    await checkedPhotos(page).waitFor()
    const saved = await idb(page, 'read', manifestKey)
    assert.equal(saved.filter((item) => item.bytes === photo.length && item.size === photo.length).length, 29)
    assert(saved.every((item) => !item.hasBlob))
    assert(await page.evaluate(() => Object.values(localStorage).every((value) => !value.includes('DEMO-000'))))
    assert(await page.evaluate(async () => {
      for (const key of await caches.keys()) {
        const cache = await caches.open(key)
        if ((await cache.keys()).some((entry) => /facility_guide_sections|facility-guide/.test(entry.url))) return false
      }
      return true
    }))
    const storedSize = saved.reduce((sum, item) => sum + (item.bytes ?? item.text ?? 0), 0)
    console.log(name + ' full guide payload ' + storedSize + ' bytes')
    await page.evaluate(async (id) => {
      const db = await new Promise((resolve, reject) => {
        const request = indexedDB.open('mr_brush_cleaner_work')
        request.onsuccess = () => resolve(request.result)
        request.onerror = () => reject(request.error)
      })
      const value = await new Promise((resolve, reject) => {
        const req = db.transaction('work').objectStore('work').get('guide/' + id)
        req.onsuccess = () => resolve(req.result)
        req.onerror = () => reject(req.error)
      })
      db.close()
      if (value !== undefined) throw new Error('Legacy guide is still saved')
    }, cleaner)

    await idb(page, 'corrupt', photoKey(2))
    await page.goto(origin + guide)
    await openAll(page)
    await checkImages(page, 29, origin)
    await page.getByRole('button', { name: 'Open photo' }).first().click()
    await page.waitForFunction(() => document.querySelector('[role="dialog"] img')?.naturalWidth > 0)
    await page.getByRole('button', { name: 'Close', exact: true }).click()
    await screenshot(page, name + '-online')
    await until(async () => (await idb(page, 'read')).filter((item) => item.bytes === photo.length).length === 29, 'Repair corrupt saved photo')

    const reloadedOffline = await offlineNavigation(page, ctx, engine)
    await page.getByText(/Offline: showing the guide saved/).waitFor()
    await openAll(page)
    await checkImages(page, 29, 'saved')
    await page.getByText('DEMO-000', { exact: true }).waitFor()
    await page.getByRole('button', { name: 'Open photo' }).first().click()
    await page.waitForFunction(() => document.querySelector('[role="dialog"] img')?.naturalWidth > 0)
    await page.getByRole('button', { name: 'Close', exact: true }).click()
    await screenshot(page, name + '-offline')

    // Corrupt a structured-cloned copy and reopen offline through the actual Home link.
    await idb(page, 'corrupt', photoKey(2))
    await page.getByRole('button', { name: 'Back', exact: true }).click()
    await guideLink(page).click()
    await openAll(page)
    await checkImages(page, 28, 'saved')
    await page.getByText('Photo unavailable, follow the text', { exact: true }).waitFor()
    await screenshot(page, name + '-unavailable')
    const check = page.getByRole('checkbox', { name: '1', exact: true })
    await check.click()
    assert.equal(await check.getAttribute('aria-checked'), 'true')

    generation = 2
    responseDelay = 5700
    await ctx.setOffline(false)
    // Start a new slow live request, without sharing a request started by Home.
    const start = Date.now()
    await page.goto(origin + guide)
    await page.getByText(/Offline: showing the guide saved/).waitFor()
    assert(Date.now() - start >= 2750)
    await openAll(page)
    assert.equal(await check.getAttribute('aria-checked'), 'true')
    const scroll = () => page.evaluate(() => [...document.querySelectorAll('div')].reduce(
      (best, el) => Math.max(best, el.scrollTop), document.scrollingElement.scrollTop))
    await check.scrollIntoViewIfNeeded()
    const before = await scroll()
    await page.getByText('Check the updated fixture intercom', { exact: true }).waitFor()
    await page.getByText(/Offline: showing the guide saved/).waitFor({ state: 'hidden' })
    assert.equal(await check.getAttribute('aria-checked'), 'true')
    assert(Math.abs(await scroll() - before) < 8)
    await checkImages(page, 29, origin)
    responseDelay = 0

    // Deliberately break a live image. The thumbnail falls back to a decoded local copy.
    rejectFirstPhoto = true
    await page.goto(origin + guide)
    await openAll(page)
    const first = page.locator('ol').first().locator('div.overflow-x-auto > :first-child img')
    await until(async () => first.evaluate((img) => {
      img.loading = 'eager'
      return img.complete && img.naturalWidth > 0 && /^(blob|data):/.test(img.src)
    }).catch(() => false), 'A broken live image should use saved bytes')
    assert(rejectedPhotos > 0)
    rejectFirstPhoto = false

    // Test deletion when the existing guide permission is refused or removed.
    for (const status of [401, 403, 204]) {
      policyStatus = 200
      await page.goto(origin + '/cleaner/profile')
      await checkedPhotos(page).waitFor()
      policyStatus = status
      await page.goto(origin + guide)
      await page.getByText('No guide yet', { exact: true }).waitFor()
      await until(async () => !(await idb(page, 'read')).some((item) => item.bytes || item.text), 'Denied guide must delete manifest and photos')
    }

    policyStatus = 200
    await page.goto(origin + '/cleaner/profile')
    await checkedPhotos(page).waitFor()
    await page.evaluate((auth) => localStorage.setItem('sb-127-auth-token', JSON.stringify(auth)), session(other))
    const priorDownloads = downloadRequests.length
    await page.goto(origin + guide)
    await page.getByRole('button', { name: /^Fixture entrance/ }).waitFor()
    await until(async () => (await idb(page, 'read')).length === 0, 'Another user must not retain the prior guide')
    await ctx.setOffline(true)
    await page.getByText(/Offline: showing the guide saved/).waitFor({ state: 'hidden' })
    assert.equal(downloadRequests.length, priorDownloads)
    await ctx.setOffline(false)

    await page.evaluate((auth) => localStorage.setItem('sb-127-auth-token', JSON.stringify(auth)), session(cleaner))
    await page.goto(origin + '/cleaner/profile')
    await checkedPhotos(page).waitFor()
    await page.goto(origin + home)
    await guideLink(page).waitFor()
    await ctx.setOffline(true)
    const signOut = page.getByRole('button', { name: 'Sign out', exact: true })
    await signOut.click()
    await page.getByText('Sign out of your account?', { exact: true }).waitFor()
    await signOut.last().click()
    await page.waitForURL('**/login')
    await until(async () => (await idb(page, 'read')).length === 0, 'Sign-out must delete the full offline guide')
    assert.equal(await page.evaluate(() => localStorage.getItem('sb-127-auth-token')), null)
    assert(await page.evaluate(() => Object.values(localStorage).every((value) => !value.includes('DEMO-000'))))
    assert(!warnings.some((line) => /DEMO-000|Check the fixture intercom/.test(line)))
    assert.deepEqual(backendErrors, [])
    console.log(name + ' passed live, saved, unavailable, slow upgrade, access deletion, account isolation and sign-out. Offline reload: ' + reloadedOffline)
  } finally {
    await ctx.close()
  }
}

async function signedIn(browser, id, viewport) {
  const ctx = await browser.newContext({ viewport, reducedMotion: 'reduce' })
  await ctx.route(/^(?!http:\/\/127\.0\.0\.1:4262(?:\/|$))https?:\/\//, (route) => route.abort())
  const page = await ctx.newPage()
  page.setDefaultTimeout(12_000)
  await page.goto(origin + '/login')
  await page.evaluate((auth) => {
    localStorage.setItem('sb-127-auth-token', JSON.stringify(auth))
    localStorage.setItem('mr_brush_lang', 'en')
  }, session(id))
  return { ctx, page }
}

async function verifyReports(browser) {
  reset()
  const { ctx, page } = await signedIn(browser, cleaner, { width: 390, height: 844 })
  const profile = '/cleaner/profile'
  const open = () => page.goto(origin + profile)
  const done = (count) => page.getByText(new RegExp('Site guide on this phone: ' + count + ' of 29 photos ready')).waitFor()
  try {
    rejectFirstPhoto = true
    await open()
    await done(28)
    assert.equal(reports.length, 0, 'Partial copy reported')
    rejectFirstPhoto = false
    corruptFirstPhoto = true
    await open()
    await until(() => downloadRequests.filter((name) => name === '1.jpg').length >= 2, 'Corrupt photo requested')
    await done(28)
    assert.equal(reports.length, 0, 'Failed decode reported')
    corruptFirstPhoto = false
    reportStatus = 503
    const failed = page.waitForEvent('console', (message) => message.text().startsWith('Could not report the offline guide save.'))
    await open()
    await done(29)
    await failed
    assert.equal(reports.length, 1, 'Verified copy did not attempt to report')
    assert.equal(await page.evaluate(() => Object.keys(localStorage).some((key) => key.startsWith('guide-readiness:'))), false)
    reportStatus = 200
    await open()
    await done(29)
    await until(() => reports.length === 2, 'Failed report did not retry on next open')
    await page.waitForFunction(() => Object.keys(localStorage).some((key) => key.startsWith('guide-readiness:')))
    await open()
    await done(29)
    await delay(350)
    assert.equal(reports.length, 2, 'Same content exceeded daily limit')
    const confirmedReport = () => page.evaluate(() => Object.entries(localStorage)
      .find(([key]) => key.startsWith('guide-readiness:'))?.[1])
    const previousReport = await confirmedReport()
    generation = 2
    await open()
    await until(() => reports.length === 3, 'Updated content did not reset throttle')
    await until(async () => await confirmedReport() !== previousReport, 'Updated report was not recorded')
    await page.evaluate(() => {
      const key = Object.keys(localStorage).find((entry) => entry.startsWith('guide-readiness:'))
      const attempt = JSON.parse(localStorage.getItem(key))
      localStorage.setItem(key, JSON.stringify({ ...attempt, at: Date.now() - 86_400_000 }))
    })
    await open()
    await until(() => reports.length === 4, 'Daily report did not resume')
    assert.deepEqual(backendErrors, [])
  } finally { await ctx.close() }

  const disabled = await signedIn(browser, other, { width: 390, height: 844 })
  try {
    await disabled.page.goto(origin + guide)
    await openAll(disabled.page)
    await checkImages(disabled.page, 29, origin)
    assert.equal(reports.length, 4, 'Cleaner outside rollout reported')
    assert.deepEqual(backendErrors, [])
  } finally { await disabled.ctx.close() }
  console.log('Guide readiness report checks passed')
}

async function verifySupervisor(browser) {
  await mkdir(readinessShots, { recursive: true })
  const dashboard = '/supervisor/dashboard'
  const workers = '/supervisor/workers/'
  const row = (id, saved) => ({
    profile_id: id, full_name: 'Fixture ' + id.slice(-2), facility_id: facility, facility_name: 'Fixture site',
    next_shift_date: londonTodayString(), guide_saved_at: saved ? new Date().toISOString() : null,
    guide_updated_at: new Date().toISOString(), up_to_date: saved, is_starting: true,
  })
  const states = [
    ['ready', [row(cleaner, true)], cleaner, /up to date/, /up to date/],
    ['needs-attention', [row(cleaner, true), row(secondCleaner, false)], secondCleaner, /Not saved yet/, /Not saved yet/],
    ['not-switched-on', [row(other, false)], other, /Offline guide not switched on yet/, /Offline guide not switched on yet/],
    ['loading', [], cleaner, /Loading/, /Loading/],
    ['error', [], cleaner, /Could not load guide readiness/, /Could not load guide readiness/],
    ['empty', [], cleaner, /No upcoming starts/, /No guide at your assigned sites/],
  ]
  for (const width of [390, 1440]) {
    const { ctx, page } = await signedIn(browser, supervisor, { width, height: 960 })
    try {
      for (const [state, rows, id, dashboardText, profileText] of states) {
        readiness = rows
        readinessStatus = state === 'error' ? 500 : 200
        let release
        readinessHold = state === 'loading' ? new Promise((resolve) => { release = resolve }) : undefined
        try {
          for (const [path, title, expected, screen] of [
            [dashboard, 'Ready to start?', dashboardText, 'dashboard'],
            [workers + id, 'Site guide on phone', profileText, 'profile'],
          ]) {
            await page.goto(origin + path)
            const card = page.getByRole('region', { name: title, exact: true })
            await card.getByText(expected).waitFor()
            if (state === 'not-switched-on') assert.equal(await card.getByText(/Not saved yet/).count(), 0)
            if (path === dashboard && state === 'needs-attention') {
              assert.match(await card.getByRole('listitem').first().innerText(), /Not saved yet/)
            }
            await card.screenshot({ path: join(readinessShots, [width, screen, state].join('-') + '.png'), animations: 'disabled' })
          }
        } finally { release?.() }
      }
    } finally { await ctx.close() }
  }
  console.log('Supervisor guide readiness screenshots: ' + readinessShots)
}
try {
  await mkdir(screenshots, { recursive: true })
  for (const [engine, browserType, profile, name] of [
    ['chromium', chromium, devices['Pixel 7'], 'pixel-7-chromium'],
    ['webkit', webkit, devices['iPhone 13'], 'iphone-13-webkit'],
  ]) {
    const browser = await browserType.launch(engine === 'chromium' ? { channel: 'chrome' } : {})
    try {
      if (engine === 'chromium') {
        await verifyReports(browser)
        await verifySupervisor(browser)
      }
      await verify(browser, profile, engine, name)
    } finally {
      await browser.close()
    }
  }
} finally {
  server.closeAllConnections()
  server.close()
}
