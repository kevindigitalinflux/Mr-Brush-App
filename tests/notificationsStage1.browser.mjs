import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { createServer } from 'node:http'
import { mkdir, readFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { chromium, devices, webkit } from 'playwright'
import { londonTodayString } from '../src/lib/dateRange.ts'
import { exerciseNotificationPrompt } from './notificationPrompt.browser.mjs'

const origin = 'http://127.0.0.1:4263'
const site = 'dist/notification-fixture'
const screenshots = 'notifications-stage1-screenshots.local'
const promptOnly = process.argv.includes('--prompt')
const smsOnly = process.argv.includes('--sms-install')
let smsResult = 'queued', smsRequests = 0
const emailOnly = process.argv.includes('--test-email')
const cleanerContactOnly = process.argv.includes('--cleaner-contact')
const uid = (n) => '00000000-0000-4000-8000-' + String(n).padStart(12, '0')
const users = { [uid(1)]: 'cleaner', [uid(2)]: 'supervisor', [uid(3)]: 'client' }
const cleaner = uid(1), boss = uid(2), client = uid(3)
const endpoint = 'https://fcm.googleapis.com/fcm/send/synthetic-fixture'
const phone = '+447700900111', email = 'fixture@example.test'
const home = '/cleaner/home', profilePath = '/cleaner/profile'
const fakeKey = Buffer.alloc(65, 4).toString('base64url')
const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
const button = (page, name) => page.getByRole('button', { name, exact: true })

execFileSync(process.execPath, ['node_modules/vite/bin/vite.js', 'build', '--outDir', site], {
  env: { ...process.env, VITE_SUPABASE_URL: origin, VITE_SUPABASE_ANON_KEY: 'fixture-key',
    VITE_N8N_WEBHOOK_URL: origin + '/blocked-submit', VITE_N8N_SHIFT_COMPLETE_WEBHOOK: origin + '/blocked-shift',
    VITE_N8N_RECLEAN_ACK_WEBHOOK: origin + '/blocked-ack', VITE_N8N_RECURRING_SYNC_WEBHOOK: origin + '/blocked-sync' },
  stdio: 'inherit',
})

const csp = (await readFile(site + '/_headers', 'utf8')).match(/Content-Security-Policy: (.+)/)[1]
const fixtureWorker = `
globalThis.registration.showNotification = async (title, options) => {
  const windows = await globalThis.clients.matchAll({ type: 'window' });
  windows.forEach((client) => client.postMessage({ type: 'FIXTURE_NOTIFICATION', title, options }));
};
globalThis.registration.getNotifications = async () => [];
globalThis.addEventListener('message', (event) => {
  if (event.data === 'APPLY_APP_UPDATE') event.waitUntil(fetch('/fixture-worker-activated', { method: 'POST' }));
  if (event.data?.type !== 'FIXTURE_PUSH') return;
  event.waitUntil(presentStaffPush(event.data.payload).then(() => event.ports[0].postMessage(true)));
});
`

const updateId = 'stage1-test-next-build'
let contacts, subscriptions, failures, saveFailure, readFailure, testsSent, deletes, ignoredPersonalLogs, tutorialSeen, updateReady, activations
let pushSaves, pushSaveMode, deviceReadDelay
function reset() {
  contacts = { [cleaner]: { phone, contact_email: null, has_photo: false, setup_complete: false } }
  subscriptions = new Map()
  failures = []
  ignoredPersonalLogs = []
  testsSent = []
  deletes = []
  tutorialSeen = false
  updateReady = false
  activations = 0
  saveFailure = true
  readFailure = false
  pushSaves = []
  pushSaveMode = 'ok'
  deviceReadDelay = 0
}

function tokenOwner(req) {
  try {
    return JSON.parse(Buffer.from(req.headers.authorization.split('.')[1], 'base64url')).sub
  } catch {
    return null
  }
}

const http = createServer(async (req, res) => {
  const url = new URL(req.url, origin)
  const path = url.pathname
  const data = async () => {
    const chunks = []
    for await (const chunk of req) chunks.push(chunk)
    return JSON.parse(Buffer.concat(chunks))
  }
  const reply = (result, status = 200) => {
    res.writeHead(status, { 'content-type': 'application/json', 'cache-control': 'no-store' })
    res.end(JSON.stringify(result))
  }
  const unauthorized = () => reply({ code: '42501', message: 'Fixture denied' }, 403)
  try {
    const owner = tokenOwner(req)
    if (path === '/version.json' && updateReady) return reply({ id: updateId, critical: false })
    if (path === '/fixture-worker-activated' && req.method === 'POST') {
      activations++
      return reply(null)
    }
    if (req.method === 'HEAD') {
      res.writeHead(200, { 'content-range': '*/0' })
      return res.end()
    }
    if (path === '/rest/v1/rpc/send_install_link' && smsOnly) {
      assert.equal(owner, boss)
      assert.deepEqual(await data(), { p_cleaner: cleaner })
      smsRequests++
      return reply(smsResult)
    }
    if (path === '/rest/v1/profiles') {
      const id = url.searchParams.get('id')?.slice(3)
      const role = users[id]
      const row = { id, role, display_id: role === 'supervisor' ? 'S9000' : role === 'client' ? 'CL9000' : 'C9000',
        language_preference: smsOnly ? 'es' : 'en', full_name: 'Fixture ' + (role ?? 'Cleaner'), company_id: uid(10), is_active: true, tutorial_seen_at: tutorialSeen ? '2026-12-08T00:00:00Z' : null }
      return reply(id ? row : [row])
    }
    if (path === '/rest/v1/jobs') return reply(owner === cleaner && url.searchParams.has('scheduled_date') ? [{
      id: uid(12), scheduled_date: londonTodayString(), status: 'not_started', facilities: { name: 'Fixture shift', address: '' },
      job_zones: [{ id: uid(15), zone_name: 'Fixture task', status: 'not_started', priority: false }],
    }] : [])
    if (path === '/rest/v1/rpc/get_my_contact') {
      if (!owner || owner === client) return unauthorized()
      return readFailure ? reply({ message: 'Fixture read failed' }, 503) : reply(contacts[owner] ?? {
        phone: null, contact_email: null, has_photo: false, setup_complete: false,
      })
    }
    if (path === '/rest/v1/rpc/save_my_contact') {
      if (!owner || owner === client) return unauthorized()
      const input = await data()
      if (cleanerContactOnly) {
        assert.deepEqual(input, { p_phone: phone, p_email: null })
        assert.equal(owner, cleaner)
        contacts[owner] = { phone, contact_email: null, has_photo: false, setup_complete: true }
        return reply(null)
      }
      assert.deepEqual(input, { p_phone: phone, p_email: email })
      if (saveFailure) {
        saveFailure = false
        return reply({ code: 'XX000', message: 'Fixture save failed' }, 500)
      }
      contacts[owner] = { phone, contact_email: email, has_photo: false, setup_complete: true }
      return reply(null)
    }
    if (path === '/rest/v1/rpc/supervisor_team_setup') {
      if (owner !== boss) return unauthorized()
      if (cleanerContactOnly) return reply([{ id: cleaner, full_name: 'Fixture cleaner', ...contacts[cleaner], push_verified: false }])
      return reply([{ id: cleaner, full_name: 'Fixture cleaner', phone, contact_email: email,
        has_photo: false, setup_complete: false, push_verified: false }])
    }
    if (path === '/rest/v1/rpc/notification_queue_health') {
      return reply(owner === boss
        ? { pending: 1, sending: 0, sent: 2, dropped: 0, failed: 0,
          oldest_pending_seconds: 180, oldest_due_seconds: 120, last_tick_seconds: 360 }
        : null)
    }
    if (path === '/rest/v1/notifications' && owner === boss && req.method === 'GET') {
      return reply([{ id: uid(30), title: 'New complaint: Fixture', message: 'New complaint at Fixture site: Fixture',
        is_read: false, created_at: '2026-12-09T12:00:00Z',
        metadata: { type: 'complaint', url: '/supervisor/issues' } }])
    }
    if (path === '/rest/v1/rpc/save_push_subscription') {
      if (!owner || owner === client) return unauthorized()
      const input = await data()
      assert.equal(input.p_endpoint, endpoint)
      assert(input.p_p256dh && input.p_auth_key)
      pushSaves.push(owner)
      if (pushSaveMode === 'error') return reply({ code: '42501', message: 'Fixture push write failed' }, 403)
      if (pushSaveMode !== 'missing') subscriptions.set(endpoint, owner)
      return reply(null)
    }
    if (path === '/rest/v1/push_subscriptions') {
      assert.equal(url.searchParams.get('profile_id'), 'eq.' + owner)
      assert.equal(url.searchParams.get('endpoint'), 'eq.' + endpoint)
      if (req.method === 'DELETE') {
        if (subscriptions.get(endpoint) === owner) subscriptions.delete(endpoint)
        deletes.push(owner)
        return reply(null)
      }
      assert.equal(req.method, 'GET')
      if (deviceReadDelay) await delay(deviceReadDelay)
      return reply(subscriptions.get(endpoint) === owner ? [{ id: uid(17) }] : [])
    }
    if (path === '/functions/v1/send-test-notification') {
      const input = await data()
      if (emailOnly) {
        assert.deepEqual(input, { channel: 'email' })
        return reply({ code: 'not_configured' }, 503)
      }
      if (subscriptions.get(input.endpoint) !== owner) return unauthorized()
      assert.equal(input.language, 'en')
      testsSent.push(owner)
      return reply({ code: 'accepted' })
    }
    if (path === '/auth/v1/logout') {
      res.writeHead(204)
      return res.end()
    }
    if (path === '/rest/v1/rpc/mark_tutorial_seen') {
      tutorialSeen = true
      return reply(null)
    }
    if (path.startsWith('/rest/v1/rpc/')) return reply(null)
    if (path.startsWith('/rest/v1/')) {
      assert.equal(req.method, 'GET')
      return reply([])
    }
    const file = path === '/' || !path.split('/').at(-1).includes('.') ? '/index.html' : path
    const ext = file.split('.').at(-1)
    const types = { html: 'text/html', png: 'image/png', svg: 'image/svg+xml', js: 'text/javascript',
      css: 'text/css', json: 'application/json', webmanifest: 'application/manifest+json' }
    let bytes = await readFile(site + file)
    if (ext === 'html') bytes = bytes.toString().replace(/<link[^>]*fonts\.(?:googleapis|gstatic)\.com[^>]*>/g, '')
    if (ext === 'js') bytes = bytes.toString().replaceAll('REPLACE_WITH_VAPID_PUBLIC_KEY', fakeKey)
    if (path === '/offline-worker.js') bytes += fixtureWorker + (updateReady ? '\n// Fixture worker update\n' : '')
    res.writeHead(200, { 'content-type': types[ext] ?? 'application/octet-stream', 'content-security-policy': csp, 'cache-control': 'no-store' })
    res.end(bytes)
  } catch (error) {
    failures.push(error.message)
    if (!res.headersSent) res.writeHead(500)
    res.end()
  }
})
await new Promise((resolve, reject) => {
  http.once('error', reject)
  http.listen(4263, '127.0.0.1', resolve)
})

const encode = (data) => Buffer.from(JSON.stringify(data)).toString('base64url')
function fakeSession(id) {
  const exp = Math.floor(Date.now() / 1000) + 3600
  return {
    access_token: encode({ alg: 'HS256' }) + '.' + encode({ sub: id, exp }) + '.fixture',
    refresh_token: 'fixture', expires_at: exp, expires_in: 3600, token_type: 'bearer',
    user: { id, aud: 'authenticated', role: 'authenticated', app_metadata: {}, user_metadata: {} },
  }
}

async function setup(browser, device, id, initial = {}) {
  const ctx = await browser.newContext({ ...device, timezoneId: 'Europe/London' })
  await ctx.route(/^(?!http:\/\/127\.0\.0\.1:4263(?:\/|$))https?:\/\//, (route) => route.abort())
  await ctx.addInitScript(({ token, endpoint, initial }) => {
    if (!sessionStorage.getItem('fixture-initialized')) {
      if (token) localStorage.setItem('sb-127-auth-token', JSON.stringify(token))
      localStorage.setItem('mr_brush_lang', initial.language ?? 'en')
      if (initial.installed) localStorage.setItem('fixture-installed', '1')
      if (initial.permission) localStorage.setItem('fixture-permission', initial.permission)
      if (initial.browserSubscription) localStorage.setItem('fixture-subscription', '1')
      sessionStorage.setItem('fixture-initialized', '1')
    }
    window.fixturePromptCalls = 0
    window.fixturePermissionAnswer = 'granted'
    window.fixtureNotifications = []
    Object.defineProperty(navigator, 'standalone', { configurable: true, get: () => localStorage.getItem('fixture-installed') === '1' })
    Object.defineProperty(window, 'Notification', { configurable: true, value: class {
      static get permission() { return localStorage.getItem('fixture-permission') ?? 'default' }
      static async requestPermission() {
        window.fixturePromptCalls++
        localStorage.setItem('fixture-permission', window.fixturePermissionAnswer)
        return window.fixturePermissionAnswer
      }
    } })
    if (!window.PushManager) window.PushManager = class {}
    const subscription = {
      endpoint, toJSON: () => ({ endpoint, keys: { p256dh: 'B' + 'A'.repeat(86), auth: 'A'.repeat(22) } }),
      unsubscribe: async () => { localStorage.removeItem('fixture-subscription'); return true },
    }
    Object.defineProperty(ServiceWorkerRegistration.prototype, 'pushManager', { configurable: true, get: () => ({
      getSubscription: async () => localStorage.getItem('fixture-subscription') ? subscription : null,
      subscribe: async () => { localStorage.setItem('fixture-subscription', '1'); return subscription },
    }) })
    navigator.serviceWorker.addEventListener('message', (event) => {
      if (event.data?.type === 'FIXTURE_NOTIFICATION') window.fixtureNotifications.push(event.data)
    })
  }, { token: id ? fakeSession(id) : null, endpoint, initial })

  const page = await ctx.newPage()
  page.setDefaultTimeout(10_000)
  page.on('console', (message) => {
    if (message.text().includes(phone) || message.text().includes(email)) ignoredPersonalLogs.push(message.type())
  })
  return { ctx, page }
}

async function checkManifest(ctx) {
  const res = await ctx.request.get(origin + '/manifest.webmanifest')
  assert.equal(res.headers()['content-type'], 'application/manifest+json')
  const manifest = await res.json()
  assert.equal(manifest.display, 'standalone')
  assert.equal(manifest.start_url, '/')
  assert.equal(manifest.name, 'Mr Brush & Co')
  assert.equal(manifest.icons.length, 3)
  assert(manifest.icons.some((icon) => icon.purpose === 'maskable' && icon.sizes === '512x512'))
  for (const icon of [...manifest.icons, { src: '/apple-touch-icon.png', sizes: '180x180' }]) {
    const response = await ctx.request.get(origin + icon.src)
    assert(response.ok())
    const bytes = await response.body()
    assert.equal(bytes.subarray(1, 4).toString(), 'PNG')
    assert.equal(bytes.readUInt32BE(16) + 'x' + bytes.readUInt32BE(20), icon.sizes)
  }
}

async function fixturePush(page, owner) {
  await page.evaluate(async (owner) => {
    const worker = (await navigator.serviceWorker.ready).active
    await new Promise((resolve) => {
      const channel = new MessageChannel()
      channel.port1.onmessage = () => { channel.port1.close(); resolve() }
      worker.postMessage({ type: 'FIXTURE_PUSH', payload: {
        owner, kind: 'test', path: '/cleaner/profile', title: 'Test notification', body: 'Fixture notification',
      } }, [channel.port2])
    })
  }, owner)
}

async function snap(page, prefix, step) {
  const target = step === 'profile-received' ? page.getByText(/This device received a test/) : page.locator('#staff-setup-heading')
  await target.evaluate((element, block) => element.scrollIntoView({ block }), step === 'profile-received' ? 'center' : 'start')
  await delay(500)
  await page.screenshot({ path: screenshots + '/' + prefix + '-' + step + '.png', animations: 'disabled' })
}

async function exerciseCleaner(browser, device, engine, prefix) {
  reset()
  const { ctx, page } = await setup(browser, device, cleaner)
  try {
    await checkManifest(ctx)
    await page.goto(origin + home)
    await page.getByRole('heading', { name: 'Set up your account' }).waitFor()
    assert.equal(await page.getByLabel('Phone number').inputValue(), phone)
    assert.equal(await page.getByRole('dialog', { name: 'Welcome to Mr Brush' }).count(), 0)
    await page.getByText('Fixture shift', { exact: true }).waitFor()
    await button(page, 'Do this later').click()
    await page.getByRole('heading', { name: 'Set up your account' }).waitFor({ state: 'hidden' })
    await button(page.getByRole('dialog', { name: 'Notifications on this device' }), 'Not now').click()
    await Promise.all([
      page.waitForResponse((response) => response.url().endsWith('/rpc/mark_tutorial_seen') && response.ok()),
      button(page, 'Skip for now').click(),
    ])
    await page.reload()
    await page.getByText('Fixture shift', { exact: true }).waitFor()
    assert.equal(await page.getByRole('heading', { name: 'Set up your account' }).count(), 0)
    await page.evaluate((id) => localStorage.setItem('mr-brush-setup-later:' + id, '2000-01-01'), cleaner)
    await page.reload()
    await page.getByRole('heading', { name: 'Set up your account' }).waitFor()
    await page.getByLabel('Email address').fill(email)
    await snap(page, prefix, 'step-1-contact')
    await button(page, 'Continue').click()
    await page.getByText('Could not save your contact details. Try again.').waitFor()
    assert.equal(await page.getByLabel('Email address').inputValue(), email)
    await button(page, 'Continue').click()
    await page.getByRole('heading', { name: 'Add a profile photo' }).waitFor()
    await snap(page, prefix, 'step-2-photo')
    await button(page, 'Skip').click()
    await page.getByRole('heading', { name: 'Install the app' }).waitFor()

    if (engine === 'chromium') {
      await page.evaluate(() => {
        const event = Object.assign(new Event('beforeinstallprompt', { cancelable: true }), {
          prompt: async () => {}, userChoice: Promise.resolve({ outcome: 'accepted' }),
        })
        window.dispatchEvent(event)
      })
      await button(page, 'Install').waitFor()
      await snap(page, prefix, 'step-3-install')
      await button(page, 'Install').click()
    } else {
      await page.getByText(/In Safari, tap Share/).waitFor()
      await snap(page, prefix, 'step-3-install')
      await button(page, 'Skip').click()
    }
    await page.getByRole('heading', { name: 'Notifications on this device' }).waitFor()
    await snap(page, prefix, 'step-4-permission')
    await page.waitForFunction(() => !!navigator.serviceWorker.controller)
    if (engine === 'webkit') {
      await page.getByText(/On iPhone or iPad/).waitFor()
      assert.equal(await button(page, 'Allow notifications').count(), 0)
      assert.equal(await page.evaluate(() => window.fixturePromptCalls), 0)
      await button(page, 'Skip').click()
      assert.equal(await button(page, 'Send me a test notification').isDisabled(), true)
      await snap(page, prefix, 'step-5-test')
      await button(page, 'Done').click()
      await page.evaluate(() => localStorage.setItem('fixture-installed', '1'))
      await page.goto(origin + '/')
      await page.waitForURL('**/cleaner/home')
      await page.goto(origin + profilePath)
    }

    await page.evaluate(() => { window.fixturePermissionAnswer = 'denied' })
    await button(page, 'Allow notifications').click()
    await page.getByText(/Notifications are blocked/).waitFor()
    assert.equal(await page.evaluate(() => window.fixturePromptCalls), 1)
    await page.evaluate(() => {
      localStorage.removeItem('fixture-permission')
      window.fixturePermissionAnswer = 'granted'
      window.dispatchEvent(new Event('focus'))
    })
    await button(page, 'Allow notifications').click()
    await page.getByText(/Permission granted. Send a test/).waitFor()
    if (engine === 'chromium') await snap(page, prefix, 'step-5-test')
    await button(page, 'Send me a test notification').click()
    await page.getByText(/Test accepted by the notification service/).waitFor()
    assert.equal(await page.getByText(/This device received a test/).count(), 0)
    await fixturePush(page, boss)
    assert.equal(await page.evaluate(() => window.fixtureNotifications.length), 0)
    await fixturePush(page, cleaner)
    await page.getByText(/This device received a test/).waitFor()
    assert.equal(await page.evaluate(() => window.fixtureNotifications[0].options.data.path), profilePath)
    assert.deepEqual(testsSent, [cleaner])
    if (engine === 'chromium') await button(page, 'Done').click()
    await page.goto(origin + profilePath)
    await page.getByText(/This device received a test/).waitFor()
    await snap(page, prefix, 'profile-received')
    await button(page, 'Turn off on this device').click()
    await page.getByText('Notifications off', { exact: true }).waitFor()
    assert.equal(subscriptions.size, 0)
    await button(page, 'Allow notifications').click()
    await page.getByText(/Permission granted. Send a test/).waitFor()

    await page.goto(origin + home)
    await page.getByText('Fixture shift', { exact: true }).waitFor()
    await ctx.setOffline(true)
    let fullReload = true
    try {
      await page.reload({ timeout: 8500 })
      await page.getByText('Fixture shift', { exact: true }).waitFor()
    } catch (error) {
      if (engine !== 'webkit' || !/internal error/i.test(String(error))) throw error
      fullReload = false
      await ctx.setOffline(false)
      await page.goto(origin + home)
      await page.getByText('Fixture shift', { exact: true }).waitFor()
      await ctx.setOffline(true)
    }
    assert.equal(await page.getByRole('heading', { name: 'Set up your account' }).count(), 0)
    await ctx.setOffline(false)
    const signout = button(page, 'Sign out')
    await signout.click()
    await page.getByText('Sign out of your account?', { exact: true }).waitFor()
    await signout.last().click()
    await page.waitForURL('**/login')
    for (let count = 0; count < 40 && deletes.length < 2; count++) await delay(50)
    assert.deepEqual(deletes, [cleaner, cleaner])
    assert.equal(subscriptions.size, 0)
    await page.waitForFunction(() => !localStorage.getItem('fixture-subscription'))
    await fixturePush(page, cleaner)
    assert.equal(await page.evaluate(() => window.fixtureNotifications.length), 0)
    await page.evaluate(() => localStorage.setItem('fixture-installed', '1'))
    await page.goto(origin + '/')
    await page.waitForURL('**/language')
    await button(page, 'Continue').click()
    await page.waitForURL('**/login')
    assert.deepEqual(ignoredPersonalLogs, [])
    assert.deepEqual(failures, [])
    console.log(prefix + ' setup, deferral, failed save, install, permission, receipt, sign-out and offline Home. Full offline reload: ' + fullReload)
  } finally {
    await ctx.close()
  }
}

async function exerciseOtherRoles(browser) {
  reset()
  const supervisor = await setup(browser, devices['Pixel 7'], boss)
  try {
    const { page } = supervisor
    await page.goto(origin + '/supervisor/dashboard')
    await page.getByRole('heading', { name: 'Set up your account' }).waitFor()
    assert.equal(await button(page, 'Do this later').count(), 0)
    await page.waitForFunction(() => !!navigator.serviceWorker.controller)
    await page.evaluate(() => localStorage.setItem('fixture-installed', '1'))
    await page.goto(origin + '/')
    await page.waitForURL('**/supervisor/dashboard')
    readFailure = true
    await page.reload()
    await delay(3100)
    assert.equal(await page.getByRole('heading', { name: 'Set up your account' }).count(), 0)
    await page.goto(origin + '/supervisor/profile')
    await page.getByText('Could not load your contact details.').waitFor()
    await page.getByRole('heading', { name: 'Notification queue · last 24 hours' }).waitFor()
    await page.getByText('The notification scheduler has not run in the last 5 minutes.').waitFor()
    assert.equal(await page.getByRole('heading', { name: 'Set up your account' }).count(), 0)
    await page.goto(origin + '/supervisor/notifications')
    await page.getByText('New complaint: Fixture', { exact: true }).waitFor()
    assert.equal(await page.getByText('New complaint: Fixture', { exact: true }).count(), 1)
    await button(page, 'View complaint').click()
    await page.waitForURL('**/supervisor/issues')
    await page.goto(origin + '/supervisor/workers/' + cleaner)
    await page.getByText('Setup not finished', { exact: true }).waitFor()
    await page.getByText('Notifications off', { exact: true }).waitFor()
    await page.getByText(email, { exact: true }).waitFor()
    await page.getByText(phone, { exact: true }).waitFor()
    updateReady = true
    const reload = page.waitForEvent('load', { timeout: 16_000 })
    await page.evaluate(() => window.dispatchEvent(new Event('online')))
    await reload
    await page.waitForFunction((id) => sessionStorage.getItem('mr-brush-update:' + id) === '1', updateId)
    assert.equal(activations, 1)
    updateReady = false
  } finally {
    await supervisor.ctx.close()
  }
  const visitor = await setup(browser, devices['Pixel 7'], client)
  try {
    await visitor.page.goto(origin + '/client/profile')
    await visitor.page.getByRole('heading', { name: 'Profile' }).waitFor()
    assert.equal(await visitor.page.getByRole('heading', { name: 'Contact details' }).count(), 0)
    assert.equal(await visitor.page.getByRole('heading', { name: 'Notifications on this device' }).count(), 0)
    assert.equal(await visitor.page.getByRole('heading', { name: 'Notification queue · last 24 hours' }).count(), 0)
  } finally {
    await visitor.ctx.close()
  }
  assert.deepEqual(failures, [])
  console.log('Supervisor setup, worker registration and activation, installed launch, scoped team details and read failure; client Profile exclusion.')
}

async function exerciseCleanerContact(browser) {
  const directory = join(tmpdir(), 'mr-brush-cleaner-contact-screenshots')
  await mkdir(directory, { recursive: true })
  for (const width of [390, 1440]) {
    reset()
    tutorialSeen = true
    delete contacts[cleaner]
    const device = { viewport: { width, height: 900 }, reducedMotion: 'reduce' }
    const shot = (page, name) => page.screenshot({ path: join(directory, width + '-' + name + '.png'), animations: 'disabled' })
    const staff = await setup(browser, device, cleaner, { installed: true })
    try {
      const { page } = staff
      await page.goto(origin + home)
      const mail = page.getByLabel('Email address', { exact: true })
      await mail.waitFor()
      assert.equal(await mail.getAttribute('required'), null)
      await page.getByText('Add your phone number so the team can reach you about work.', { exact: true }).waitFor()
      await page.getByText('Optional: we will also email you important alerts', { exact: true }).waitFor()
      await shot(page, 'cleaner-step-1')
      await page.getByLabel('Phone number', { exact: true }).fill(phone)
      await button(page, 'Continue').click()
      await page.getByText('Step 2 of 5', { exact: true }).waitFor()
      assert.equal(contacts[cleaner].contact_email, null)
      await page.goto(origin + home)
      await button(page, 'Turn on notifications').waitFor()
      assert.equal(await page.getByRole('heading', { name: 'Set up your account' }).count(), 0)
      await shot(page, 'phone-only-popup')
      await page.goto(origin + profilePath)
      await button(page, 'Save contact details').click()
      await page.getByText('Contact details saved.', { exact: true }).waitFor()
    } finally { await staff.ctx.close() }

    const supervisor = await setup(browser, device, boss, { installed: true })
    try {
      const { page } = supervisor
      await page.goto(origin + '/supervisor/dashboard')
      const mail = page.getByLabel('Email address', { exact: true })
      await mail.waitFor()
      assert.notEqual(await mail.getAttribute('required'), null)
      await page.getByLabel('Phone number', { exact: true }).fill(phone)
      await button(page, 'Continue').click()
      await page.getByText('Enter a valid email address.', { exact: true }).waitFor()
      assert.equal(contacts[boss], undefined)
      await page.goto(origin + '/supervisor/workers/' + cleaner)
      const card = page.locator('section').filter({ has: page.getByRole('heading', { name: 'Contact details' }) })
      await card.getByText('Not added', { exact: true }).waitFor()
      assert.equal(await card.getByText('Setup not finished', { exact: true }).count(), 0)
      await shot(page, 'supervisor-contact-card')
    } finally { await supervisor.ctx.close() }
  }
  assert.deepEqual(failures, [])
  console.log('Cleaner contact screenshots: ' + directory)
}

async function exerciseSmsInstall(browser) {
  const out = join(tmpdir(), 'mr-brush-sms-install')
  await mkdir(out, { recursive: true })
  for (const language of ['en', 'es']) {
    reset()
    smsRequests = 0
    const { ctx, page } = await setup(browser, { viewport: { width: 390, height: 900 }, reducedMotion: 'reduce' }, boss, { language })
    const cases = language === 'en' ? {
      queued: 'Install text queued.', sms_disabled: 'Text messages are turned off.', test_mode: 'Test mode blocked this text.',
      no_phone: 'This cleaner has no valid UK phone number.', already_sent_today: 'An install text has already been requested today.',
      daily_cap: 'The daily text limit has been reached.', not_allowed: 'You cannot text this cleaner.',
    } : { queued: 'SMS de instalación en cola.' }
    try {
      await page.goto(origin + '/supervisor/workers/' + cleaner)
      const trigger = button(page, language === 'en' ? 'Text install link' : 'Enviar enlace por SMS')
      await trigger.waitFor()
      const card = page.locator('section').filter({ has: trigger }).last()
      await card.screenshot({ path: join(out, language + '-button.png'), animations: 'disabled' })
      for (const [code, result] of Object.entries(cases)) {
        smsResult = code
        const before = smsRequests
        await trigger.click()
        const preview = page.locator('blockquote').filter({ hasText: 'Tu ID de acceso es C9000.' })
        await preview.waitFor()
        assert.equal(await preview.textContent(), 'Mr Brush & Co: instala la app en tu telefono aqui: https://app.mrbrushandco.co.uk/install Tu ID de acceso es C9000.')
        assert.equal(smsRequests, before)
        await page.getByText(language === 'en' ? 'Estimated cost: about 5p.' : 'Coste aproximado: 5 peniques.', { exact: true }).waitFor()
        if (code === 'queued') await preview.locator('..').screenshot({ path: join(out, language + '-review.png'), animations: 'disabled' })
        await button(page, language === 'en' ? 'Send text' : 'Enviar SMS').click()
        const status = page.getByRole('status').filter({ hasText: result })
        await status.waitFor()
        assert.equal(smsRequests, before + 1)
        await status.locator('..').screenshot({ path: join(out, language + '-' + code + '.png'), animations: 'disabled' })
      }
    } finally { await ctx.close() }
    assert.deepEqual(failures, [])
  }
  console.log('SMS install screenshots: ' + out)
}

try {
  if (smsOnly) {
    const executablePath = process.argv.find((arg) => arg.startsWith('--chromium-executable='))?.slice('--chromium-executable='.length)
    const browser = await chromium.launch(executablePath ? { executablePath } : { channel: 'chrome' })
    try { await exerciseSmsInstall(browser) } finally { await browser.close() }
  } else if (emailOnly) {
    const out = join(tmpdir(), 'mr-brush-schedule-guardrails')
    await mkdir(out, { recursive: true })
    const executablePath = process.argv.find((arg) => arg.startsWith('--chromium-executable='))?.slice('--chromium-executable='.length)
    for (const [engine, type] of [['webkit', webkit], ['chromium', chromium]]) {
      const browser = await type.launch(engine === 'chromium' ? (executablePath ? { executablePath } : { channel: 'chrome' }) : {})
      try {
        for (const width of [390, 1440]) {
          const device = { viewport: { width, height: 940 }, reducedMotion: 'reduce' }
          for (const [id, path] of [[cleaner, home], [boss, '/supervisor/dashboard']]) {
            reset()
            tutorialSeen = true
            const { ctx, page } = await setup(browser, device, id)
            try {
              await page.goto(origin + path)
              await page.getByRole('heading', { name: 'Set up your account' }).waitFor()
              assert.equal(await button(page, 'Send me a test email').count(), 0)
              contacts[id] = { phone: null, contact_email: email, has_photo: false, setup_complete: false }
              await page.reload()
              const test = button(page, 'Send me a test email')
              await test.scrollIntoViewIfNeeded()
              await page.getByText(/drag it to Primary/).waitFor()
              await page.screenshot({ path: join(out, engine + '-' + width + '-test-email-' + users[id] + '.png'), animations: 'disabled' })
              await test.click()
              await page.getByText('Could not send the test email.', { exact: true }).waitFor()
              assert.deepEqual(failures, [])
            } finally { await ctx.close() }
          }
        }
      } finally { await browser.close() }
    }
    console.log('Test email screenshots: ' + out)
  } else if (cleanerContactOnly) {
    const executablePath = process.argv.find((arg) => arg.startsWith('--chromium-executable='))?.slice('--chromium-executable='.length)
    const browser = await chromium.launch(executablePath ? { executablePath } : { channel: 'chrome' })
    try { await exerciseCleanerContact(browser) } finally { await browser.close() }
  } else {
    await mkdir(screenshots, { recursive: true })
    const results = []
    for (const [engine, type, model, prefix] of [
      ['webkit', webkit, 'iPhone 13', 'iphone-13-webkit'],
      ['chromium', chromium, 'Pixel 7', 'pixel-7-chromium'],
    ]) {
      const browser = await type.launch(engine === 'chromium' ? { channel: 'chrome' } : {})
      try {
        if (promptOnly) {
          await exerciseNotificationPrompt(browser, devices[model], prefix, {
            origin, cleaner, boss, client, fakeSession, setup, reset, button,
            completeContact(id) {
              contacts[id] = { phone, contact_email: email, has_photo: false, setup_complete: true }
              tutorialSeen = true
            },
            saveMode(mode) { pushSaveMode = mode },
            readDelay(ms) { deviceReadDelay = ms },
            saves: () => [...pushSaves],
            clearServerRow() { subscriptions.delete(endpoint) },
            logs: () => [...failures],
          })
        } else {
          await exerciseCleaner(browser, devices[model], engine, prefix)
          if (engine === 'chromium') await exerciseOtherRoles(browser)
        }
      } catch (error) {
        console.error(prefix + ' fixture failed', error, failures)
        results.push(error)
      } finally {
        await browser.close()
      }
    }
    if (results.length) throw new AggregateError(results, 'Notification browser checks failed')
  }
} finally {
  http.closeAllConnections()
  http.close()
}
