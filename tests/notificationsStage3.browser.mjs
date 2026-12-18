import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdir, readFile } from 'node:fs/promises'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { chromium, devices, webkit } from 'playwright'

const port = 4266
const origin = 'http://127.0.0.1:' + port
const site = 'dist/shift-fixture'
const screenshots = join(tmpdir(), 'mr-brush-notifications-stage3')
const chromeExecutable = process.argv.find(arg => arg.startsWith('--chromium-executable='))?.slice('--chromium-executable='.length)
const uid = (n) => '00000000-0000-4000-8000-' + String(n).padStart(12, '0')
const cleaner = uid(1), boss = uid(2), company = uid(3), facility = uid(4), job = uid(5), schedule = uid(6)
const jobPath = '/supervisor/jobs?facility=' + facility
const day = '2027-03-28'
const fixedNow = day + 'T05:34:00Z'
const baseShift = { schedule_id: schedule, facility_name: 'Fixture Site', shift_date: day,
  start_at: day + 'T05:30:00Z', end_at: day + 'T13:30:00Z', can_start: true }
const zone = { id: uid(7), zone_name: 'Fixture Zone', cleaner_id: cleaner, status: 'not_started', notes: null }
const warnings = []
let requestLog, times, started, failStart, showShift
let upcoming, alertsEnabled, flagCalls

execFileSync(process.execPath, ['node_modules/vite/bin/vite.js', 'build', '--outDir', site], {
  env: { ...process.env, VITE_SUPABASE_URL: origin, VITE_SUPABASE_ANON_KEY: 'fixture-key',
    VITE_N8N_WEBHOOK_URL: origin + '/blocked-submit', VITE_N8N_SHIFT_COMPLETE_WEBHOOK: origin + '/blocked-complete',
    VITE_N8N_RECURRING_SYNC_WEBHOOK: origin + '/blocked-sync', VITE_N8N_RECLEAN_ACK_WEBHOOK: origin + '/blocked-ack' },
  stdio: 'inherit',
})

function reset() {
  requestLog = []
  times = { start_time: null, end_time: null }
  started = { started_at: null, reported_at: null }
  failStart = false
  showShift = true
  alertsEnabled = true
  flagCalls = 0
  upcoming = []
}

const csp = (await readFile(site + '/_headers', 'utf8')).match(/Content-Security-Policy: (.+)/)[1]
const server = createServer(async (req, res) => {
  const path = new URL(req.url, origin)
  const json = (value, code = 200) => {
    res.writeHead(code, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' })
    res.end(JSON.stringify(value))
  }
  const body = async () => {
    const chunks = []
    for await (const chunk of req) chunks.push(chunk)
    return JSON.parse(Buffer.concat(chunks).toString())
  }
  try {
    if (req.method === 'HEAD') { res.writeHead(200, { 'content-range': '*/0' }); return res.end() }
    const claims = req.headers.authorization?.split('.')[1]
    const owner = claims ? JSON.parse(Buffer.from(claims, 'base64url')).sub : null
    const role = owner === boss ? 'supervisor' : 'cleaner'
    const profile = { id: owner, display_id: owner === boss ? 'S9000' : 'C9000', role, company_id: company,
      full_name: owner === boss ? 'Fixture Supervisor' : 'Fixture Cleaner', tutorial_seen_at: fixedNow }
    if (path.pathname === '/rest/v1/profiles') {
      const select = path.searchParams.get('select') ?? ''
      if (select === 'tutorial_seen_at') return json(profile)
      if (path.searchParams.has('role') || !path.searchParams.has('id')) return json([
        { ...profile, id: cleaner, role: 'cleaner', full_name: 'Fixture Cleaner', display_id: 'C9000' },
      ])
      if (req.headers.accept?.includes('object')) return json(profile)
      return json([profile])
    }
    if (path.pathname === '/rest/v1/rpc/get_my_contact') return json({ setup_complete: true })
    if (path.pathname === '/rest/v1/rpc/get_my_profile_photo') return json(null)
    if (path.pathname === '/rest/v1/rpc/staff_shift_alerts_enabled') { flagCalls++; return json(alertsEnabled) }
    if (path.pathname === '/rest/v1/rpc/my_shifts_today') {
      assert.equal(owner, cleaner)
      return json(alertsEnabled && showShift ? [{ ...baseShift, ...started }] : [])
    }
    if (path.pathname === '/rest/v1/rpc/my_upcoming_shifts') {
      assert.equal(owner, cleaner)
      return json(upcoming)
    }
    if (path.pathname === '/rest/v1/rpc/start_my_shift') {
      assert.equal(owner, cleaner)
      const tap = await body()
      assert.equal(tap.p_schedule, schedule)
      assert.equal(tap.p_shift_date, day)
      assert(tap.p_reported_at === null || Date.parse(tap.p_reported_at) === Date.parse(fixedNow))
      requestLog.push(tap)
      if (failStart) return json({ code: 'XX000', message: 'Fixture refused the start' }, 500)
      if (!started.started_at) started = { started_at: fixedNow, reported_at: tap.p_reported_at }
      return json(started)
    }
    if (path.pathname === '/rest/v1/rpc/supervisor_job_shift_starts') {
      assert.equal(owner, boss)
      assert.equal((await body()).p_job_id, job)
      return json(alertsEnabled ? [{ cleaner_id: cleaner, schedule_id: schedule, start_at: baseShift.start_at, started_at: started.started_at }] : [])
    }
    if (path.pathname === '/rest/v1/jobs') {
      const row = { id: job, scheduled_date: day, status: 'in_progress', facilities: { name: 'Fixture Site', address: '' },
        job_zones: [zone] }
      return json(req.headers.accept?.includes('object') ? row : [row])
    }
    if (path.pathname === '/rest/v1/job_zones') return json([zone])
    if (path.pathname === '/rest/v1/facilities') return json({ id: facility, name: 'Fixture Site' })
    if (path.pathname === '/rest/v1/recurring_schedules') {
      assert.equal(owner, boss)
      if (req.method === 'PATCH') {
        times = await body()
        assert.equal(path.searchParams.get('id'), 'eq.' + schedule)
        return json({ id: schedule })
      }
      return json([{ id: schedule, name: 'Fixture schedule', active: true, ...times, recurring_zone_rules: [],
        recurring_schedule_assignments: [{ id: uid(8), cleaner_id: cleaner, start_date: day, end_date: day }] }])
    }
    if (path.pathname.startsWith('/rest/v1/')) {
      assert(req.method === 'GET' || path.pathname.startsWith('/rest/v1/rpc/'), 'Unexpected write ' + path.pathname)
      return json([])
    }
    assert(!path.pathname.startsWith('/blocked-'))
    const file = !path.pathname.split('/').at(-1).includes('.') ? '/index.html' : path.pathname
    const extension = file.split('.').at(-1)
    const types = { html: 'text/html', js: 'text/javascript', css: 'text/css', svg: 'image/svg+xml', png: 'image/png', json: 'application/json' }
    let bytes = await readFile(site + file)
    if (extension === 'html') bytes = bytes.toString().replace(/<link[^>]*fonts\.(?:googleapis|gstatic)\.com[^>]*>/g, '')
    res.writeHead(200, { 'Content-Type': types[extension] ?? 'application/octet-stream', 'Content-Security-Policy': csp,
      'Cache-Control': 'no-store' })
    res.end(bytes)
  } catch (error) {
    warnings.push(String(error))
    if (!res.headersSent) res.writeHead(500)
    res.end()
  }
})

await new Promise((resolve, reject) => {
  server.once('error', reject)
  server.listen(port, '127.0.0.1', resolve)
})
await mkdir(screenshots, { recursive: true })
const encode = (value) => Buffer.from(JSON.stringify(value)).toString('base64url')

async function open(browser, device, role, language = 'en', now = fixedNow) {
  const ctx = await browser.newContext({ ...device, locale: 'en-GB', timezoneId: 'Europe/London' })
  await ctx.route(/^(?!http:\/\/127\.0\.0\.1:4266(?:\/|$))https?:\/\//, (route) => route.abort())
  const owner = role === 'cleaner' ? cleaner : boss
  const exp = 2_000_000_000
  const token = { access_token: encode({ alg: 'HS256' }) + '.' + encode({ sub: owner, exp }) + '.fixture',
    refresh_token: 'fixture', expires_at: exp, user: { id: owner, aud: 'authenticated', role: 'authenticated' } }
  await ctx.addInitScript(({ token, language, owner, now }) => {
    if (sessionStorage.getItem('fixture')) return
    localStorage.setItem('sb-127-auth-token', JSON.stringify(token))
    localStorage.setItem('mr_brush_lang', language)
    localStorage.setItem('mr-brush-notification-prompt:' + owner + ':daily', String(Date.parse(now)))
    localStorage.setItem('mr-brush-notification-prompt:' + owner + ':blocked', String(Date.parse(now)))
    sessionStorage.setItem('fixture', '1')
    Object.defineProperty(window, 'Notification', { configurable: true, value: undefined })
  }, { token, language, owner, now })
  const page = await ctx.newPage()
  await page.clock.setFixedTime(new Date(now))
  page.setDefaultTimeout(10_000)
  return { page, ctx }
}

const words = {
  en: { tap: 'Start my shift', heading: 'Your shift today 06:30 to 14:30', done: 'Shift started at 06:34',
    error: 'Could not start your shift. Try again.' },
  es: { tap: 'Empezar mi turno', heading: 'Tu turno de hoy, de 06:30 a 14:30', done: 'Turno iniciado a las 06:34',
    error: 'No se pudo iniciar tu turno. Inténtalo de nuevo.' },
  pt: { tap: 'Iniciar o meu turno', heading: 'O seu turno hoje, das 06:30 às 14:30', done: 'Turno iniciado às 06:34',
    error: 'Não foi possível iniciar o turno. Tente novamente.' },
}

const button = (page, name) => page.getByRole('button', { name, exact: true })
async function capture(locator, path) {
  await locator.waitFor()
  await locator.evaluate((element) => element.scrollIntoView({ block: 'center' }))
  await locator.screenshot({ path: screenshots + '/' + path + '.png', animations: 'disabled' })
}

async function flagPolling(browser, device, enabled) {
  reset()
  alertsEnabled = enabled
  const { page, ctx } = await open(browser, device, 'cleaner')
  try {
    await page.clock.install({ time: new Date(fixedNow) })
    const checked = page.waitForResponse(response => response.url().endsWith('/rpc/staff_shift_alerts_enabled'))
    await page.goto(origin + '/cleaner/home')
    await checked
    assert.equal(flagCalls, 1)
    for (let i = 0; i < 4; i++) {
      await page.clock.runFor(15_000)
      await new Promise(resolve => setTimeout(resolve, 150))
    }
    assert.equal(flagCalls, enabled ? 5 : 1)
  } finally { await ctx.close() }
}

async function cleanOnline(browser, device, prefix, language) {
  reset()
  const { page, ctx } = await open(browser, device, 'cleaner', language)
  const localized = words[language]
  try {
    await page.goto(origin + '/cleaner/home')
    const card = page.locator('section').filter({ has: page.getByRole('heading', { name: localized.heading }) })
    await capture(card, prefix + '-' + language + '-ready')
    failStart = true
    await button(page, localized.tap).click()
    await card.getByText(localized.error).waitFor()
    await capture(card, prefix + '-' + language + '-retry')
    assert.equal(started.started_at, null)
    failStart = false
    await button(page, localized.tap).click()
    await card.getByText(localized.done).waitFor()
    await capture(card, prefix + '-' + language + '-started')
    assert.equal(requestLog.length, 2)
    assert.equal(requestLog[1].p_reported_at, null)
  } finally {
    await ctx.close()
  }
}

async function cleanOffline(browser, device, prefix) {
  reset()
  const { page, ctx } = await open(browser, device, 'cleaner')
  try {
    await page.goto(origin + '/cleaner/home')
    await button(page, words.en.tap).waitFor()
    await page.waitForFunction(async () => {
      const dbs = await indexedDB.databases()
      return dbs.some(({ name }) => name === 'mr_brush_cleaner_work')
    })
    await ctx.setOffline(true)
    await page.waitForFunction(() => !navigator.onLine)
    await button(page, words.en.tap).click()
    await capture(page.getByText('Saved, it will be sent when you are online.', { exact: true }).locator('..').locator('..'),
      prefix + '-offline-queued')
    assert.equal(requestLog.length, 0)
    if (prefix.startsWith('pixel')) {
      await page.reload()
      await page.getByText('Saved, it will be sent when you are online.').waitFor()
    }
    await ctx.setOffline(false)
    await page.getByText(words.en.done).waitFor()
    assert.equal(requestLog.length, 1)
    assert.equal(Date.parse(requestLog[0].p_reported_at), Date.parse(fixedNow))
  } finally {
    await ctx.close()
  }
}

async function cleanOutsideWindow(browser, device, prefix) {
  reset()
  const { page, ctx } = await open(browser, device, 'cleaner', 'en', day + 'T04:29:00Z')
  try {
    await page.goto(origin + '/cleaner/home')
    const target = button(page, words.en.tap)
    await target.waitFor()
    assert(await target.isDisabled())
    await capture(target.locator('..'), prefix + '-outside-window')
    alertsEnabled = false
    await page.reload()
    await page.getByRole('heading', { name: 'Fixture Site', exact: true }).first().waitFor()
    await page.getByRole('heading', { name: words.en.heading }).waitFor({ state: 'detached' })
  } finally {
    await ctx.close()
  }
}

async function cleanLateReconnect(browser, device) {
  reset()
  const { page, ctx } = await open(browser, device, 'cleaner')
  try {
    await page.goto(origin + '/cleaner/home')
    await button(page, words.en.tap).waitFor()
    await ctx.setOffline(true)
    await page.waitForFunction(() => !navigator.onLine)
    await button(page, words.en.tap).click()
    await page.getByText('Saved, it will be sent when you are online.').waitFor()
    await page.clock.setFixedTime(new Date('2027-03-29T05:34:00Z'))
    await ctx.setOffline(false)
    await page.getByText('A saved start could not be sent. Tell your supervisor when you started.').waitFor()
    assert.deepEqual(requestLog, [])
  } finally {
    await ctx.close()
  }
}

async function cleanOfflineMorning(browser, device) {
  reset()
  showShift = false
  upcoming = [{ ...baseShift, ...started, can_start: false }]
  const { page, ctx } = await open(browser, device, 'cleaner', 'en', '2027-03-27T18:00:00Z')
  try {
    const preview = page.waitForResponse((response) => response.url().endsWith('/rpc/my_upcoming_shifts') && response.ok())
    await page.goto(origin + '/cleaner/home')
    await preview
    await page.waitForFunction(({ owner, date }) => new Promise((resolve) => {
      const open = indexedDB.open('mr_brush_cleaner_work')
      open.onupgradeneeded = () => open.transaction.abort()
      open.onerror = () => resolve(false)
      open.onsuccess = () => {
        const db = open.result
        if (!db.objectStoreNames.contains('work')) { db.close(); resolve(false); return }
        const request = db.transaction('work').objectStore('work').get('timed-shifts/' + owner + '/' + date)
        request.onsuccess = () => { db.close(); resolve(request.result?.length === 1) }
        request.onerror = () => { db.close(); resolve(false) }
      }
    }), { owner: cleaner, date: day }, { polling: 100 })
    await page.waitForFunction(() => !!navigator.serviceWorker.controller)
    await ctx.setOffline(true)
    await page.clock.setFixedTime(new Date(fixedNow))
    await page.reload()
    await button(page, words.en.tap).waitFor()
    assert(await button(page, words.en.tap).isEnabled())
  } finally {
    await ctx.close()
  }
}

async function supervisor(browser, device, prefix) {
  reset()
  const { page, ctx } = await open(browser, device, 'supervisor')
  try {
    await page.goto(origin + jobPath)
    const block = page.getByRole('button', { name: /Fixture Cleaner.*not started yet/i })
    await capture(block, prefix + '-supervisor-not-started')
    started = { started_at: fixedNow, reported_at: null }
    await page.reload()
    await capture(page.getByRole('button', { name: /Fixture Cleaner.*Started 06:34/i }), prefix + '-supervisor-started')
    alertsEnabled = false
    await page.reload()
    await page.getByRole('button', { name: /^Fixture Cleaner/ }).first().waitFor()
    assert.equal(await page.getByText('Started 06:34', { exact: true }).count(), 0)
    await page.goto(origin + jobPath + '&action=recurring')
    const start = page.getByLabel('Start time', { exact: true })
    const end = page.getByLabel('End time', { exact: true })
    await start.waitFor()
    await page.getByText('Shift alerts are not switched on yet.', { exact: true }).waitFor()
    assert.equal(await start.getAttribute('step'), '300')
    await start.fill('06:30')
    await end.fill('06:25')
    assert(await button(page, 'Save shift times').isDisabled())
    await end.fill('14:30')
    await capture(start.locator('..').locator('..').locator('..'), prefix + '-schedule-editor')
    await button(page, 'Save shift times').click()
    await page.getByText('06:30 to 14:30', { exact: true }).waitFor()
    assert.deepEqual(times, { start_time: '06:30', end_time: '14:30' })
    await start.fill('')
    await end.fill('')
    await button(page, 'Save shift times').click()
    await page.getByText('06:30 to 14:30', { exact: true }).waitFor({ state: 'detached' })
    assert.deepEqual(times, { start_time: null, end_time: null })
  } finally {
    await ctx.close()
  }
}

const failures = []
try {
  for (const [type, device, prefix, options] of [
    [webkit, devices['iPhone 13'], 'iphone-webkit', {}],
    [chromium, devices['Pixel 7'], 'pixel-chromium', chromeExecutable ? { executablePath: chromeExecutable } : { channel: 'chrome' }],
  ]) {
    const browser = await type.launch(options)
    try {
      await flagPolling(browser, device, false)
      await flagPolling(browser, device, true)
      for (const language of Object.keys(words)) await cleanOnline(browser, device, prefix, language)
      await cleanOutsideWindow(browser, device, prefix)
      await cleanOffline(browser, device, prefix)
      await cleanLateReconnect(browser, device)
      if (type === chromium) await cleanOfflineMorning(browser, device)
      await supervisor(browser, device, prefix)
      assert.deepEqual(warnings, [])
      console.log(prefix + ' passed timings, online failure and retry, offline reconnect, supervisor states, time editor and all three languages')
    } catch (error) {
      failures.push(error)
      console.error(prefix, error, warnings)
    } finally {
      await browser.close()
    }
  }
  if (failures.length) throw new AggregateError(failures)
} finally {
  server.closeAllConnections()
  server.close()
}
