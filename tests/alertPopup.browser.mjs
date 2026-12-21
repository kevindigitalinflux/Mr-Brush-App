import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdir, readFile } from 'node:fs/promises'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { chromium, devices, webkit } from 'playwright'

const port = 4267
const origin = 'http://127.0.0.1:' + port
const site = 'dist/alert-fixture'
const screenshots = join(tmpdir(), 'mr-brush-alert-popup')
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
let rows, patches, failPatch

execFileSync(process.execPath, ['node_modules/vite/bin/vite.js', 'build', '--outDir', site], {
  env: { ...process.env, VITE_SUPABASE_URL: origin, VITE_SUPABASE_ANON_KEY: 'fixture-key',
    VITE_N8N_WEBHOOK_URL: origin + '/blocked-submit', VITE_N8N_SHIFT_COMPLETE_WEBHOOK: origin + '/blocked-complete',
    VITE_N8N_RECURRING_SYNC_WEBHOOK: origin + '/blocked-sync', VITE_N8N_RECLEAN_ACK_WEBHOOK: origin + '/blocked-ack' },
  stdio: 'inherit',
})

function reset() { rows = []; patches = []; failPatch = false }
const ago = (hours) => new Date(Date.parse(fixedNow) - hours * 3_600_000).toISOString()
const note = (id, type, title, message, hours = 1) => ({ id, title, message, is_read: false, created_at: ago(hours),
  user_id: 'x', metadata: JSON.stringify({ type, url: type === 'complaint' ? '/supervisor/issues' : undefined }) })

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
    if (path.pathname === '/rest/v1/rpc/staff_shift_alerts_enabled') return json(false)
    if (path.pathname === '/rest/v1/notifications') {
      if (req.method === 'PATCH') {
        const id = path.searchParams.get('id')?.replace('eq.', '')
        patches.push(id)
        if (failPatch) return json({ message: 'Fixture refused' }, 500)
        const hit = rows.find((row) => row.id === id)
        if (hit) hit.is_read = true
        return json([])
      }
      return json(rows.filter((row) => !row.is_read))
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
  await ctx.route(/^(?!http:\/\/127\.0\.0\.1:4267(?:\/|$))https?:\/\//, (route) => route.abort())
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


const popup = (page) => page.getByTestId('alert-popup')
const button = (page, name) => page.getByRole('button', { name, exact: true })
const text = { en: { got: 'Got it', open: 'Open', retry: 'Try again', count: '1 of 2 waiting' },
  es: { got: 'Entendido', open: 'Abrir', retry: 'Reintentar', count: '1 de 2 pendientes' },
  pt: { got: 'Entendido', open: 'Abrir', retry: 'Tentar novamente', count: '1 de 2 pendentes' } }

async function cleanerFlow(browser, device, prefix, language) {
  const words = text[language]
  reset()
  rows = [note('n-old', 'reclean', 'Old reclean', 'Too old', 13), note('n-eve', 'evening', 'Evening', 'Not important'),
    note('n-a', 'reclean', 'Reclean A', 'Kitchen again', 2), note('n-b', 'reclean', 'Reclean B', 'Desk again', 1)]
  const { page, ctx } = await open(browser, device, 'cleaner', language)
  try {
    await page.goto(origin + '/cleaner/home')
    await popup(page).waitFor()
    await popup(page).getByText(words.count).waitFor()
    await popup(page).getByRole('heading', { name: 'Reclean B' }).waitFor()
    assert.equal(await page.getByText('Old reclean').count() + await page.getByText('Not important').count(), 0)
    await popup(page).screenshot({ path: screenshots + '/' + prefix + '-' + language + '-two.png' })
    failPatch = true
    await button(page, words.got).click()
    await popup(page).getByRole('alert').waitFor()
    await button(page, words.retry).waitFor()
    failPatch = false
    await button(page, words.retry).click()
    await popup(page).getByRole('heading', { name: 'Reclean A' }).waitFor()
    assert.equal(await popup(page).getByText(words.count).count(), 0)
    await button(page, words.got).click()
    await popup(page).waitFor({ state: 'detached' })
    assert.deepEqual(patches, ['n-b', 'n-b', 'n-a'])
    await page.reload()
    await page.getByText('Fixture Cleaner', { exact: false }).first().waitFor().catch(() => {})
    await new Promise((resolve) => setTimeout(resolve, 400))
    assert.equal(await popup(page).count(), 0, 'acknowledged alerts must not return')
  } finally { await ctx.close() }
}

async function cleanerExtras(browser, device) {
  reset()
  rows = [note('n-a', 'reclean', 'Reclean A', 'Kitchen again', 1)]
  const { page, ctx } = await open(browser, device, 'cleaner')
  try {
    await page.goto(origin + '/cleaner/history')
    await new Promise((resolve) => setTimeout(resolve, 600))
    assert.equal(await popup(page).count(), 0, 'no pop-up away from Home')
    await page.goto(origin + '/cleaner/home')
    await popup(page).waitFor()
    await button(page, 'Open').click()
    await page.waitForURL('**/cleaner/notifications/n-a')
    assert.deepEqual(patches, ['n-a'])
  } finally { await ctx.close() }
  reset()
  const second = await open(browser, device, 'cleaner')
  try {
    await second.page.goto(origin + '/cleaner/home')
    await new Promise((resolve) => setTimeout(resolve, 600))
    assert.equal(await popup(second.page).count(), 0)
    rows = [note('n-late', 'reclean', 'Late alert', 'Arrived while open', 0.1)]
    await second.page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')))
    await popup(second.page).getByRole('heading', { name: 'Late alert' }).waitFor()
  } finally { await second.ctx.close() }
}

async function supervisorFlow(browser, device, language) {
  const words = text[language]
  reset()
  rows = [note('s-c', 'complaint', 'New complaint: Smell', 'New complaint at Fixture Site', 1),
    note('s-sum', 'shift_summary', 'Today shifts', 'Not important', 1)]
  const { page, ctx } = await open(browser, device, 'supervisor', language)
  try {
    await page.goto(origin + '/supervisor/dashboard')
    await popup(page).waitFor()
    await popup(page).getByRole('heading', { name: 'New complaint: Smell' }).waitFor()
    await button(page, words.open).click()
    await page.waitForURL('**/supervisor/issues')
    assert.deepEqual(patches, ['s-c'])
  } finally { await ctx.close() }
}

const executablePath = chromeExecutable
const runs = [
  ['webkit', await webkit.launch(), devices['iPhone 13']],
  ['chromium', await chromium.launch(executablePath ? { executablePath } : {}), devices['Pixel 7']],
]
try {
  for (const [name, browser, device] of runs) {
    for (const language of ['en', 'es', 'pt']) await cleanerFlow(browser, device, name, language)
    await cleanerExtras(browser, device)
    await supervisorFlow(browser, device, 'en')
    await supervisorFlow(browser, device, 'es')
    console.log('PASS ' + name)
  }
  assert.deepEqual(warnings, [])
  console.log('alert popup browser tests passed; screenshots in ' + screenshots)
} finally {
  await Promise.all(runs.map(([, browser]) => browser.close()))
  server.close()
}
