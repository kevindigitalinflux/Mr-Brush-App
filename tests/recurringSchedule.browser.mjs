import assert from 'node:assert/strict'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { execFileSync } from 'node:child_process'
import { createServer } from 'node:http'
import { mkdir, readFile } from 'node:fs/promises'
import { chromium, devices, webkit } from 'playwright'
import { londonTodayString } from '../src/lib/dateRange.ts'
const origin = 'http://127.0.0.1:4254'
const site = 'dist/recurring-schedule-fixture'
// Build this fixture with loopback-only API and webhook endpoints before opening a browser.
execFileSync(process.execPath, ['node_modules/vite/bin/vite.js', 'build', '--outDir', site], {
  env: {
    ...process.env,
    VITE_SUPABASE_URL: origin,
    VITE_SUPABASE_ANON_KEY: 'fixture-key',
    VITE_N8N_WEBHOOK_URL: origin + '/blocked-fixture-submit',
    VITE_N8N_SHIFT_COMPLETE_WEBHOOK: origin + '/blocked-fixture-shift',
    VITE_N8N_RECLEAN_ACK_WEBHOOK: origin + '/blocked-fixture-ack',
    VITE_N8N_RECURRING_SYNC_WEBHOOK: origin + '/fixture-sync',
  },
  stdio: 'inherit',
})
const uid = (n) => '00000000-0000-4000-8000-' + String(n).padStart(12, '0')
const boss = uid(1), company = uid(2), facility = uid(3), cleaner = uid(4)
const primary = uid(5), paused = uid(6)
const jobRoute = '/supervisor/jobs?facility=' + facility
const route = jobRoute + '&action=recurring'
const job = uid(50)
const cleaners = [cleanerProfileFixture(cleaner, 'A'), cleanerProfileFixture(uid(51), 'B'), cleanerProfileFixture(uid(52), 'C')]
const initialJobZones = [
  [60, 'Entry', cleaner, 'completed'], [61, 'Kitchen', uid(51)], [62, 'Hall', cleaner],
  [63, 'Studio', uid(52), 'flagged_no_photo'], [64, 'Break room', uid(51)], [65, 'Stairs', cleaner],
  [66, 'Storage', null],
].map(([id, zone_name, cleaner_id, status = 'not_started']) => ({
  id: uid(id), zone_name, cleaner_id, status, notes: null,
}))
const screenshots = 'cleaner-block-photos-screenshots.local'
const jpeg = await readFile(new URL('./fixtures/cleaner-avatar.jpg', import.meta.url))
const photoPath = (id) => company + '/' + id + '.jpg'
const today = londonTodayString()
function inDays(days) {
  return londonTodayString(new Date(Date.now() + days * 86_400_000))
}
function cleanerProfileFixture(id, label) {
  return { id, display_id: 'C900' + label, full_name: 'Fixture Cleaner ' + label, role: 'cleaner', company_id: company }
}
const supervisorProfile = {
  id: boss,
  display_id: 'S9000',
  full_name: 'Fixture Supervisor',
  role: 'supervisor',
  company_id: company,
}
const csp = (await readFile(site + '/_headers', 'utf8')).match(/Content-Security-Policy: (.+)/)[1]
const manifest = JSON.parse(await readFile(site + '/version.json', 'utf8'))
let version, count, rows, jobZones, rejectOrder, forceCleanerError, requests, syncs, serverErrors
let photoReads, photoDownloads, rejectPhotoPaths
const delay = (ms) => new Promise((r) => setTimeout(r, ms))
function reset() {
  version = manifest
  count = 30
  jobZones = initialJobZones.slice()
  photoReads = []
  photoDownloads = []
  rejectPhotoPaths = false
  rejectOrder = false
  forceCleanerError = false
  requests = []
  syncs = 0
  serverErrors = []
  rows = [
    {
      id: primary,
      name: 'Fixture Day Schedule',
      active: true,
      recurring_zone_rules: [
        {
          id: uid(10),
          zone_name: 'Lobby',
          days_of_week: [1, 3],
          notes: 'Fixture entry instructions',
          active: true,
        },
        { id: uid(11), zone_name: 'Desk', days_of_week: [1], notes: null, active: true },
      ],
      recurring_schedule_assignments: [{
        id: uid(12),
        cleaner_id: cleaner,
        start_date: inDays(-1),
        end_date: inDays(1),
      }],
    },
    {
      id: paused,
      name: 'Fixture Paused Schedule',
      active: false,
      recurring_zone_rules: [],
      recurring_schedule_assignments: [],
    },
  ]
}
function intersects(a, b) {
  return (!a.end_date || !b.start_date || a.end_date >= b.start_date) &&
    (!b.end_date || !a.start_date || b.end_date >= a.start_date)
}
const server = createServer(async (req, res) => {
  try {
    const url = new URL(req.url, origin), path = url.pathname
    const send = (data, status = 200, extra = {}) => {
      res.writeHead(status, { 'content-type': 'application/json', ...extra })
      res.end(JSON.stringify(data))
    }
    const body = async () => {
      const payload = []
      for await (const bytes of req) payload.push(bytes)
      return JSON.parse(Buffer.concat(payload))
    }
    const search = (key) => url.searchParams.get(key)?.slice(3)
    if (path === '/version.json') {
      send(version, 200, { 'cache-control': 'no-store' })
      return
    }
    if (req.method === 'HEAD') {
      res.writeHead(200, { 'content-range': '*/0' })
      res.end()
      return
    }
    if (path === '/rest/v1/rpc/recurring_duplicate_check') {
      send([{ cleaner_id: uid(51), cleaner_name: 'Fixture Cleaner', extra_count: 9 }]); return
    }
    if (path === '/fixture-sync' && req.method === 'POST') {
      syncs++
      send({ ok: true })
      return
    }
    if (path === '/rest/v1/profiles') {
      send(search('id') ? supervisorProfile : cleaners)
      return
    }
    if (path === '/rest/v1/facilities') {
      send({ id: facility, name: 'Fixture Facility' })
      return
    }
    if (path === '/rest/v1/worker_details') {
      assert.equal(req.method, 'GET')
      assert.equal(url.searchParams.get('select'), 'profile_id,photo_path')
      const filter = url.searchParams.get('profile_id')
      assert.match(filter, /^in\.\(.+\)$/)
      const ids = filter.slice(4, -1).split(',')
      const assigned = new Set(jobZones.map((zone) => zone.cleaner_id).filter(Boolean))
      assert.equal(new Set(ids).size, ids.length)
      assert(ids.every((id) => assigned.has(id)))
      photoReads.push(ids)
      if (rejectPhotoPaths) send({ code: '42501', message: 'Fixture photo path read denied' }, 403)
      else send(ids.map((id) => ({ profile_id: id, photo_path: id === uid(51) ? null : photoPath(id) })))
      return
    }
    const photoPrefix = '/storage/v1/object/profile-photos/'
    if (path.startsWith(photoPrefix)) {
      const file = path.slice(photoPrefix.length)
      assert.equal(req.method, 'GET')
      assert(req.headers.authorization?.startsWith('Bearer '))
      photoDownloads.push(file)
      if (file === photoPath(cleaner)) {
        res.writeHead(200, { 'content-type': 'image/jpeg' })
        res.end(jpeg)
      } else {
        assert.equal(file, photoPath(uid(52)))
        send({ statusCode: '403', message: 'Fixture photo download denied' }, 403)
      }
      return
    }
    if (path === '/rest/v1/jobs') {
      assert.equal(req.method, 'GET')
      assert.equal(search('facility_id'), facility)
      assert.equal(url.searchParams.get('job_zones.order'), 'sort_order.asc,created_at.asc,zone_name.asc,id.asc')
      send([{ id: job, status: 'in_progress', job_zones: jobZones }])
      return
    }
    if (path === '/rest/v1/job_zones') {
      assert.equal(req.method, 'GET')
      assert.equal(search('job_id'), job)
      send(jobZones)
      return
    }
    if (path === '/rest/v1/recurring_schedules') {
      assert.equal(req.method, 'GET')
      assert.equal(search('facility_id'), facility)
      assert.match(
        url.searchParams.get('recurring_zone_rules.order'),
        /^sort_order\.asc,created_at\.asc,zone_name\.asc,id\.asc$/,
      )
      send(rows)
      return
    }
    if (path === '/rest/v1/recurring_zone_rules') {
      const b = req.method === 'DELETE' ? null : await body()
      requests.push([req.method, path, b])
      if (req.method === 'POST') {
        assert.equal(b.facility_id, facility)
        assert.equal(b.created_by, boss)
        assert(!Object.hasOwn(b, 'cleaner_id'))
        assert(!Object.hasOwn(b, 'status'))
        const schedule = rows.find((r) => r.id === b.schedule_id)
        assert(schedule)
        const rule = { ...b, id: uid(count++), active: true }
        schedule.recurring_zone_rules.push(rule)
        send({ id: rule.id }, 201)
        return
      }
      const schedule = rows.find((r) => r.id === search('schedule_id'))
      assert(schedule)
      const id = search('id')
      if (req.method === 'PATCH') {
        assert(!Object.hasOwn(b, 'cleaner_id'))
        Object.assign(schedule.recurring_zone_rules.find((rule) => rule.id === id), b)
      } else if (req.method === 'DELETE') {
        schedule.recurring_zone_rules = schedule.recurring_zone_rules.filter((rule) => rule.id !== id)
      } else assert.fail('Unexpected rule method')
      send({ id })
      return
    }
    if (path.startsWith('/rest/v1/rpc/') && req.method === 'POST') {
      const name = path.split('/').at(-1)
      if (name === 'staff_shift_alerts_enabled') {
        send(false)
        return
      }
      if (name === 'get_my_profile_photo') {
        send(null)
        return
      }
      const input = await body()
      requests.push([req.method, name, input])
      await delay(55)
      const schedule = rows.find((row) => row.id === input.p_schedule)
      if (name === 'create_recurring_schedule') {
        assert.equal(input.p_facility, facility)
        const id = uid(count++)
        rows.push({
          id,
          name: input.p_name,
          active: true,
          recurring_zone_rules: [],
          recurring_schedule_assignments: [],
        })
        send(id)
        return
      }
      if (name === 'rename_recurring_schedule') {
        schedule.name = input.p_name
        send(null)
        return
      }
      if (name === 'set_recurring_schedule_active') {
        schedule.active = input.p_active
        send(null)
        return
      }
      if (name === 'delete_recurring_schedule') {
        rows = rows.filter((row) => row.id !== input.p_schedule)
        send(null)
        return
      }
      if (name === 'add_schedule_assignment') {
        const assignment = {
          id: uid(count++),
          cleaner_id: input.p_cleaner,
          start_date: input.p_start,
          end_date: input.p_end,
        }
        if (forceCleanerError) {
          forceCleanerError = false
          send({ code: 'P1001', message: 'Fixture cleaner rejected' }, 400)
          return
        }
        if (schedule.recurring_schedule_assignments.some((current) => intersects(current, assignment))) {
          send({ code: '23P01', message: 'Fixture overlap' }, 409)
          return
        }
        schedule.recurring_schedule_assignments.push(assignment)
        send(assignment.id)
        return
      }
      if (name === 'end_schedule_assignment' || name === 'delete_schedule_assignment') {
        const owner = rows.find((row) => row.recurring_schedule_assignments.some((a) => a.id === input.p_id))
        const assignment = owner.recurring_schedule_assignments.find((a) => a.id === input.p_id)
        if (
          name === 'delete_schedule_assignment' ||
          (assignment.start_date && assignment.start_date > input.p_end)
        ) {
          owner.recurring_schedule_assignments = owner.recurring_schedule_assignments.filter((a) =>
            a.id !== input.p_id
          )
        } else {
          assert.equal(input.p_end, today)
          assignment.end_date = input.p_end
        }
        send(null)
        return
      }
      if (name === 'supervisor_reorder_job_zones') {
        assert.equal(input.p_job_id, job)
        assert.deepEqual(Object.keys(input).sort(), ['p_expected_zone_ids', 'p_job_id', 'p_zone_ids'])
        assert.deepEqual(input.p_expected_zone_ids, jobZones.map((zone) => zone.id))
        assert.equal(new Set(input.p_zone_ids).size, jobZones.length)
        const byId = new Map(jobZones.map((zone) => [zone.id, zone]))
        const next = input.p_zone_ids.map((id) => byId.get(id))
        assert.deepEqual(next.map((zone) => zone.cleaner_id), jobZones.map((zone) => zone.cleaner_id))
        if (rejectOrder) {
          rejectOrder = false
          send({ code: '40001', message: 'Fixture stale job order' }, 409)
          return
        }
        jobZones = next
        send(null)
        return
      }
      if (name === 'reorder_schedule_rules') {
        assert.deepEqual(input.p_expected, schedule.recurring_zone_rules.map((rule) => rule.id))
        assert.deepEqual(Object.keys(input).sort(), ['p_expected', 'p_ids', 'p_schedule'])
        if (rejectOrder) {
          rejectOrder = false
          send({ code: '40001', message: 'Fixture stale order' }, 409)
          return
        }
        schedule.recurring_zone_rules = input.p_ids.map((id) =>
          schedule.recurring_zone_rules.find((rule) => rule.id === id)
        )
        send(null)
        return
      }
      assert.fail('Unexpected RPC ' + name)
    }
    if (path.startsWith('/rest/v1/')) {
      assert.equal(req.method, 'GET', 'Unexpected backend mutation ' + path)
      send([])
      return
    }
    const file = path === '/' || !path.split('/').at(-1).includes('.') ? '/index.html' : path
    const ext = file.split('.').at(-1)
    const types = {
      html: 'text/html',
      js: 'text/javascript',
      css: 'text/css',
      svg: 'image/svg+xml',
      png: 'image/png',
    }
    let data = await readFile(site + file)
    if (ext === 'html') {
      data = data.toString().replace(/<link[^>]*fonts\.(?:googleapis|gstatic)\.com[^>]*>/g, '')
    }
    res.writeHead(200, {
      'content-type': types[ext] ?? 'application/octet-stream',
      'content-security-policy': csp,
    })
    res.end(data)
  } catch (error) {
    serverErrors.push(error.message)
    if (!res.headersSent) res.writeHead(500)
    res.end()
  }
})
await new Promise((resolve, reject) => {
  server.once('error', reject)
  server.listen(4254, '127.0.0.1', resolve)
})
const encode = (o) => Buffer.from(JSON.stringify(o)).toString('base64url')
const exp = Math.floor(Date.now() / 1000) + 3600
const auth = {
  access_token: encode({ alg: 'HS256' }) + '.' + encode({ sub: boss, exp, role: 'authenticated' }) +
    '.fixture',
  refresh_token: 'fixture',
  expires_at: exp,
  expires_in: 3600,
  token_type: 'bearer',
  user: { id: boss, aud: 'authenticated', role: 'authenticated', app_metadata: {}, user_metadata: {} },
}
async function setup(browser, profile) {
  const ctx = await browser.newContext({ ...profile, timezoneId: 'Europe/London' })
  await ctx.route(/^(?!http:\/\/127\.0\.0\.1:4254(?:\/|$))https?:\/\//, (r) => r.abort())
  await ctx.addInitScript((session) => {
    if (!localStorage.getItem('sb-127-auth-token')) {
      localStorage.setItem('sb-127-auth-token', JSON.stringify(session))
    }
    localStorage.setItem('mr_brush_lang', 'en')
    sessionStorage.setItem(
      'schedule-doc-loads',
      String(Number(sessionStorage.getItem('schedule-doc-loads')) + 1),
    )
  }, auth)
  const page = await ctx.newPage()
  page.setDefaultTimeout(8500)
  return { ctx, page }
}
const loads = (page) => page.evaluate(() => Number(sessionStorage.getItem('schedule-doc-loads')))
const button = (scope, name) => scope.getByRole('button', { name, exact: true })
const card = (page, name) => page.locator('article').filter({ has: button(page, name) })
const ruleNames = (card) => card.locator('ol > li > div:nth-child(2) > p:first-child')
async function drag(ctx, page, engine, source, target) {
  await source.scrollIntoViewIfNeeded()
  const s = await source.boundingBox(), t = await target.boundingBox()
  assert(s && t)
  const x = Math.round(s.x + s.width / 2),
    y = Math.round(s.y + s.height / 2),
    end = Math.round(t.y + t.height / 2)
  if (engine === 'chromium') {
    const cdp = await ctx.newCDPSession(page)
    const emit = (type, points) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: points })
    await emit('touchStart', [{ x, y }])
    await delay(230)
    for (let i = 1; i <= 8; i++) {
      await emit('touchMove', [{ x, y: y + (end - y) * i / 8 }])
      await delay(27)
    }
    await emit('touchEnd', [])
    await cdp.detach()
  } else {
    const emit = (type, pos) =>
      source.evaluate((node, { type, x, pos }) => {
        const point = { identifier: 1, target: node, clientX: x, clientY: pos, pageX: x, pageY: pos }
        const touches = type === 'touchend' ? [] : [point]
        const event = new Event(type, { bubbles: true, cancelable: true })
        Object.assign(event, {
          clientX: x,
          clientY: pos,
          touches,
          targetTouches: touches,
          changedTouches: [point],
        })
        node.dispatchEvent(event)
      }, { type, x, pos })
    await emit('touchstart', y)
    await delay(230)
    for (let i = 1; i <= 8; i++) {
      await emit('touchmove', y + (end - y) * i / 8)
      await delay(27)
    }
    await emit('touchend', end)
  }
}
async function noArrowButtons(scope) {
  assert.equal(await scope.getByRole('button', { name: /^Move .* (?:up|down)$/ }).count(), 0)
}

const cleanerBlock = (page, label) => page.getByRole('button', { name: new RegExp('^' + label + ' ') })
const jobOrders = () => requests.filter(([, name]) => name === 'supervisor_reorder_job_zones')

const avatarFallback = (block) => block.locator(':scope > span[aria-hidden="true"]')

async function waitForAvatar(page, block) {
  const image = block.locator('img[alt=""]')
  await image.waitFor()
  await page.waitForFunction((img) => img.complete && img.naturalWidth > 0, await image.elementHandle())
  const url = await image.getAttribute('src')
  assert(url.startsWith('blob:'))
  return url
}

function capturePhotoWarnings(page) {
  const warnings = []
  page.on('console', (message) => {
    if (message.type() === 'warning' && /Could not (read|download).*cleaner photo/.test(message.text())) {
      warnings.push(message.text())
    }
  })
  return warnings
}

async function waitForPhotoWarning(warnings, prefix) {
  for (let attempt = 0; attempt < 40; attempt++) {
    if (warnings.some((message) => message.startsWith(prefix))) return
    await delay(25)
  }
  assert.fail('Expected warning ' + prefix)
}

async function jobMobile(browser, profile, engine, screenshotPrefix) {
  reset()
  const { ctx, page } = await setup(browser, profile)
  const warnings = capturePhotoWarnings(page)
  let resumeReads
  const paused = new Promise((resolve) => { resumeReads = resolve })
  try {
    await ctx.addInitScript(() => {
      const revoke = URL.revokeObjectURL
      window.revokedStaffPhotoUrls = []
      URL.revokeObjectURL = (url) => {
        window.revokedStaffPhotoUrls.push(url)
        revoke.call(URL, url)
      }
    })
    await page.route('**/rest/v1/worker_details?**', async (route) => {
      await paused
      await route.continue()
    })
    await page.goto(origin + jobRoute)
    const recurring = button(page, 'Recurring Schedule')
    const reorder = button(page, 'Reorder zones')
    const a = cleanerBlock(page, 'Fixture Cleaner A')
    const others = ['Fixture Cleaner B', 'Fixture Cleaner C', 'Unassigned'].map((name) => cleanerBlock(page, name))
    await a.waitFor()
    const [recurringBox, reorderBox] = await Promise.all([recurring.boundingBox(), reorder.boundingBox()])
    assert.equal(recurringBox.height, 40)
    assert.equal(reorderBox.height, 40)
    assert.equal(recurringBox.y, reorderBox.y)
    assert.equal(await a.getAttribute('aria-expanded'), 'false')
    for (const block of others) assert.equal(await block.getAttribute('aria-expanded'), 'false')
    assert.match(await a.innerText(), /1 of 3 done/)
    assert.match(await others[1].innerText(), /1 of 1 done/)
    await others[0].click()
    await page.getByText('Kitchen', { exact: true }).waitFor()
    await others[0].click()
    await a.click()
    await page.getByText('Entry', { exact: true }).waitFor()
    await button(page, 'Mark Complete').waitFor()
    assert.equal(await avatarFallback(a).innerText(), 'FC')
    assert.deepEqual(photoReads, [])
    resumeReads()
    const originalPhoto = await waitForAvatar(page, a).catch((error) => {
      console.error('Mocked photo load failed', { warnings, photoReads, photoDownloads, serverErrors })
      throw error
    })
    await waitForPhotoWarning(warnings, 'Could not download a cleaner photo')
    assert.equal(await avatarFallback(others[0]).innerText(), 'FC')
    assert.equal(await avatarFallback(others[1]).innerText(), 'FC')
    assert.equal(await avatarFallback(others[2]).innerText(), '−')
    assert.deepEqual(photoReads, [[cleaner, uid(51), uid(52)]])
    assert.deepEqual([...photoDownloads].sort(), [photoPath(cleaner), photoPath(uid(52))])
    await a.click()
    await page.screenshot({ path: screenshots + '/' + screenshotPrefix + '-normal.png', animations: 'disabled' })
    await a.click()

    await reorder.click()
    await button(page, 'Drag Entry').waitFor()
    assert.equal(await waitForAvatar(page, a), originalPhoto)
    assert.equal(await a.getAttribute('aria-expanded'), 'true')
    assert.equal(await others[0].getAttribute('aria-expanded'), 'false')
    await noArrowButtons(page)
    const handle = await button(page, 'Drag Entry').boundingBox()
    assert(handle.width >= 40 && handle.height >= 40)
    await page.screenshot({ path: screenshots + '/' + screenshotPrefix + '-reorder.png', animations: 'disabled' })

    // Open another cleaner and drop there. It must not submit a reordered job.
    await others[0].click()
    await drag(ctx, page, engine, button(page, 'Drag Entry'), button(page, 'Drag Kitchen'))
    await delay(150)
    assert.equal(jobOrders().length, 0)
    await others[0].click()

    await drag(ctx, page, engine, button(page, 'Drag Stairs'), button(page, 'Drag Entry'))
    await page.getByText('Zone order saved.').waitFor()
    const initial = initialJobZones.map((z) => z.id)
    const saved = [65, 61, 60, 63, 64, 62, 66].map(uid)
    assert.deepEqual(jobOrders()[0][2].p_expected_zone_ids, initial)
    assert.deepEqual(jobOrders()[0][2].p_zone_ids, saved)
    assert.deepEqual(await page.locator('ol > li > div > p').allTextContents(),
      ['Stairs', 'Entry', 'Hall', 'Kitchen', 'Break room', 'Studio', 'Storage'])
    rejectOrder = true
    await drag(ctx, page, engine, button(page, 'Drag Hall'), button(page, 'Drag Stairs'))
    await page.getByRole('alert').filter({ hasText: 'previous order was restored' }).waitFor()
    assert.deepEqual(jobOrders()[1][2].p_expected_zone_ids, saved)
    assert.deepEqual(jobZones.map((z) => z.id), saved)
    assert.deepEqual(await page.locator('ol > li > div > p').allTextContents().then((names) => names.slice(0, 3)),
      ['Stairs', 'Entry', 'Hall'])
    await button(page, 'Done reordering').click()
    assert.equal(await a.getAttribute('aria-expanded'), 'true')
    await button(page, 'Mark Complete').waitFor()
    const viewport = page.viewportSize()
    await page.setViewportSize({ width: 320, height: viewport.height })
    for (const ctl of [recurring, reorder]) {
      const box = await ctl.boundingBox()
      assert.equal(box.height, 40)
      assert(box.x >= 0 && box.x + box.width <= 320)
    }
    for (const block of [a, ...others]) {
      const row = await block.boundingBox()
      const [avatar, name, progress, chevron] = await block.locator(':scope > *').all()
      assert.equal(row.height, 48)
      const [photoBox, nameBox, progressBox, chevronBox] = await Promise.all(
        [avatar, name, progress, chevron].map((part) => part.boundingBox()))
      assert.equal(photoBox.width, 28)
      assert.equal(photoBox.height, 28)
      assert(photoBox.x + photoBox.width < nameBox.x)
      assert(nameBox.x + nameBox.width < progressBox.x)
      assert(progressBox.x + progressBox.width < chevronBox.x)
      assert(chevronBox.x + chevronBox.width < row.x + row.width)
    }
    await page.setViewportSize(viewport)
    assert.deepEqual(photoReads, [[cleaner, uid(51), uid(52)]])
    assert.deepEqual([...photoDownloads].sort(), [photoPath(cleaner), photoPath(uid(52))])
    assert.equal(warnings.filter((message) => message.startsWith('Could not download')).length, 1)
    await recurring.click()
    await page.getByRole('heading', { name: 'Recurring Schedules', exact: true }).waitFor()
    assert.deepEqual(await page.evaluate(() => window.revokedStaffPhotoUrls), [originalPhoto])
    await button(page, 'Back to Jobs').click()
    await a.waitFor()
    assert.equal(await a.getAttribute('aria-expanded'), 'false')
    await button(page, 'Reorder zones').click()
    await a.click()
    assert.deepEqual(await page.locator('ol > li > div > p').allTextContents().then((names) => names.slice(0, 3)),
      ['Stairs', 'Entry', 'Hall'])

    await page.goto(origin + jobRoute + '&action=build')
    await page.evaluate((jobId) => history.replaceState({ ...history.state, usr: { jobId } }, ''), job)
    await page.reload()
    const unassigned = cleanerBlock(page, 'Unassigned')
    await unassigned.waitFor()
    await waitForAvatar(page, a)
    assert.equal(await avatarFallback(others[0]).innerText(), 'FC')
    assert.equal(await avatarFallback(unassigned).innerText(), '−')
    assert.equal(await a.getAttribute('aria-expanded'), 'false')
    await unassigned.click()
    await button(page, 'Remove Storage').waitFor()
    await noArrowButtons(page)
    assert.deepEqual(serverErrors, [])
    rejectPhotoPaths = true
    const beforeDeniedRead = photoReads.length
    const beforeDeniedDownload = photoDownloads.length
    await page.goto(origin + jobRoute)
    await a.waitFor()
    await a.click()
    await page.getByText('Entry', { exact: true }).waitFor()
    await waitForPhotoWarning(warnings, 'Could not read cleaner photo paths')
    assert.equal(await avatarFallback(a).innerText(), 'FC')
    assert.equal(photoReads.length, beforeDeniedRead + 1)
    assert.equal(photoDownloads.length, beforeDeniedDownload)
    assert.deepEqual(serverErrors, [])
    console.log(screenshotPrefix + ' photos passed loading, fallback, scoped batching, private downloads, no refetch, URL cleanup and 320 px layout.')
    console.log(screenshotPrefix + ' job groups, matching toolbar, drag, cross-group drop, rollback, reload and Shift Builder passed.')
  } finally {
    resumeReads()
    await ctx.close()
  }
}

async function jobDesktop(browser) {
  reset()
  jobZones = jobZones.filter((zone) => zone.cleaner_id === cleaner || zone.cleaner_id === null)
  const { ctx, page } = await setup(browser, { viewport: { width: 1440, height: 940 } })
  try {
    await page.goto(origin + jobRoute)
    const a = cleanerBlock(page, 'Fixture Cleaner A')
    await a.waitFor()
    assert.equal(await a.getAttribute('aria-expanded'), 'true')
    assert.equal(await cleanerBlock(page, 'Unassigned').getAttribute('aria-expanded'), 'false')
    await button(page, 'Reorder zones').click()
    const grip = button(page, 'Drag Hall')
    await grip.focus()
    await grip.press('Space')
    await delay(200)
    await page.keyboard.press('ArrowUp')
    await delay(200)
    await page.keyboard.press('Space')
    await page.getByText('Zone order saved.').waitFor()
    assert.deepEqual(jobZones.map((z) => z.zone_name), ['Hall', 'Entry', 'Stairs', 'Storage'])
    await noArrowButtons(page)
    assert.deepEqual(serverErrors, [])
    console.log('Desktop keyboard drag and default-open single cleaner passed.')
  } finally {
    await ctx.close()
  }
}

async function assignmentForm(card) {
  await button(card, 'Assign someone').click()
  const form = card.getByRole('form', { name: 'Assign someone' })
  await button(form, 'Choose a cleaner').click()
  await form.getByRole('button', { name: /Fixture Cleaner A/ }).click()
  return form
}
async function mobile(browser, profile, engine) {
  reset()
  const { ctx, page } = await setup(browser, profile)
  try {
    await page.goto(origin + route)
    const main = card(page, 'Fixture Day Schedule')
    const toggle = button(main, 'Fixture Day Schedule')
    await main.getByText('Covering today', { exact: true }).waitFor()
    assert.equal(await toggle.getAttribute('aria-expanded'), 'true')
    const idle = card(page, 'Fixture Paused Schedule')
    assert.equal(await button(idle, 'Fixture Paused Schedule').getAttribute('aria-expanded'), 'false')
    await idle.getByText('Paused', { exact: true }).waitFor()
    await toggle.click()
    assert.equal(await toggle.getAttribute('aria-expanded'), 'false')
    await toggle.click()
    await noArrowButtons(main)
    const syncBox = await button(page, "Sync Today's Zones Now").boundingBox()
    const addBox = await button(page, 'Add schedule').boundingBox()
    assert.equal(syncBox.height, addBox.height)
    rejectOrder = true
    await drag(ctx, page, engine, button(main, 'Drag Desk'), button(main, 'Drag Lobby'))
    await main.getByRole('alert').filter({ hasText: 'previous order was restored' }).waitFor()
    assert.deepEqual(await ruleNames(main).allTextContents(), ['Lobby', 'Desk'])
    await drag(ctx, page, engine, button(main, 'Drag Desk'), button(main, 'Drag Lobby'))
    await main.getByText('Zone order saved.').waitFor()
    assert.deepEqual(await ruleNames(main).allTextContents(), ['Desk', 'Lobby'])
    await page.reload()
    await main.getByText('Covering today', { exact: true }).waitFor()
    assert.deepEqual(await ruleNames(main).allTextContents(), ['Desk', 'Lobby'])
    console.log(
      engine +
        ' phone passed coverage chips, collapse/expand, drag handle, save rollback and reload persistence.',
    )
    await button(page, 'Add schedule').click()
    const create = page.getByRole('form', { name: 'Add schedule' })
    await create.getByLabel('Schedule name').fill('Fixture New Schedule')
    await button(create, 'Save').click()
    const added = card(page, 'Fixture New Schedule')
    await added.getByText('Not running today: no one assigned', { exact: true }).waitFor()
    assert.equal(await button(added, 'Fixture New Schedule').getAttribute('aria-expanded'), 'false')
    await button(added, 'Fixture New Schedule').click()
    await added.getByText('No zones in this schedule yet.').waitFor()
    await button(added, 'Add zone').click()
    const zone = added.getByRole('form', { name: 'Add zone' })
    await zone.getByLabel('Zone name').fill('Fixture Kitchen')
    await button(zone, 'Wed').click()
    await zone.getByLabel('Notes').fill('Fixture zone note')
    await button(zone, 'Save').click()
    await added.getByText('Fixture Kitchen', { exact: true }).waitFor()
    assert.deepEqual(
      rows.find((row) => row.name === 'Fixture New Schedule').recurring_zone_rules[0].days_of_week,
      [3],
    )
    let assignment = await assignmentForm(added)
    await button(assignment, 'Save').click()
    await added.getByText('Covering today', { exact: true }).waitFor()
    await added.getByText('open-ended', { exact: true }).waitFor()
    assignment = await assignmentForm(added)
    await assignment.getByLabel('From (optional)').fill(inDays(1))
    await assignment.getByLabel('Until (optional)').fill(inDays(2))
    await button(assignment, 'Save').click()
    await assignment.getByRole('alert').filter({ hasText: 'overlap another assignment' }).waitFor()
    assert.equal(await assignment.getByLabel('From (optional)').inputValue(), inDays(1))
    await button(assignment, 'Cancel').click()
    await button(added, 'End now').click()
    await button(added, 'Confirm end').click()
    await button(added, 'Confirm end').waitFor({ state: 'hidden' })
    const created = rows.find((row) => row.name === 'Fixture New Schedule')
    assert.equal(created.recurring_schedule_assignments[0].end_date, today)
    await added.getByText('Covering today', { exact: true }).waitFor()
    assignment = await assignmentForm(added)
    await assignment.getByLabel('From (optional)').fill(inDays(1))
    await assignment.getByLabel('Until (optional)').fill(inDays(2))
    forceCleanerError = true
    await button(assignment, 'Save').click()
    await assignment.getByRole('alert').filter({ hasText: 'company' }).waitFor()
    await button(assignment, 'Save').click()
    await assignment.waitFor({ state: 'hidden' })
    assert.equal(created.recurring_schedule_assignments.length, 2)
    await button(added, 'End now').click()
    await added.getByText('This assignment has not started. Cancel it?').waitFor()
    await button(added, 'Confirm end').click()
    await button(added, 'Confirm end').waitFor({ state: 'hidden' })
    assert.equal(created.recurring_schedule_assignments.length, 1)
    await button(added, 'Pause schedule').click()
    await added.getByText('Paused', { exact: true }).waitFor()
    await button(added, 'Resume schedule').click()
    await added.getByText('Covering today', { exact: true }).waitFor()
    await button(added, 'Edit zone').click()
    const edit = added.getByRole('form', { name: 'Edit zone' })
    await edit.getByLabel('Notes').fill('Unsaved fixture draft')
    const before = await loads(page)
    version = { id: 'fixture-schedule-update-v2', critical: false }
    await page.evaluate(() => window.dispatchEvent(new Event('online')))
    await page.getByText('App update available', { exact: true }).waitFor()
    assert(await button(page, 'Update now').isDisabled())
    assert.equal(await loads(page), before)
    await button(added, 'Fixture New Schedule').click()
    await button(added, 'Fixture New Schedule').click()
    assert.equal(await edit.getByLabel('Notes').inputValue(), 'Unsaved fixture draft')
    assert.equal(await loads(page), before)
    await button(edit, 'Cancel').click()
    await page.waitForFunction((n) => Number(sessionStorage.getItem('schedule-doc-loads')) === n, before + 1)
    assert.deepEqual(serverErrors, [])
    console.log(
      engine +
        ' phone passed schedule/zone creation, open and dated assignments, overlap and cleaner errors, end now, pause/resume and draft update protection.',
    )
  } finally {
    await ctx.close()
  }
}
async function desktop(browser) {
  reset()
  const { ctx, page } = await setup(browser, { viewport: { width: 1440, height: 940 } })
  try {
    await page.goto(origin + route)
    await page.getByRole('heading', { name: 'Recurring Schedules', exact: true }).waitFor()
    const schedule = card(page, 'Fixture Day Schedule')
    await schedule.getByText('Covering today', { exact: true }).waitFor()
    await button(schedule, 'Rename schedule').click()
    const rename = schedule.getByRole('form', { name: 'Rename schedule' })
    await rename.getByLabel('Schedule name').fill('Fixture Renamed Schedule')
    await button(rename, 'Save').click()
    const renamed = card(page, 'Fixture Renamed Schedule')
    await button(renamed, 'Fixture Renamed Schedule').waitFor()
    await button(renamed, 'Edit zone').first().click()
    const edit = renamed.getByRole('form', { name: 'Edit zone' })
    await edit.getByLabel('Notes').fill('Fixture saved edit')
    await button(edit, 'Save').click()
    await renamed.getByText(/Fixture saved edit/).waitFor()
    await button(renamed, 'Delete zone').first().click()
    await button(renamed, 'Confirm deletion').click()
    await renamed.getByText('Lobby', { exact: true }).waitFor({ state: 'hidden' })
    await button(renamed, 'Delete assignment').click()
    await button(renamed, 'Confirm deletion').click()
    await renamed.getByText('No assignments yet.').waitFor()
    await button(page, "Sync Today's Zones Now").click()
    await page.getByText('This creates today’s tasks for everyone who is due and never duplicates tasks that already exist.').waitFor()
    await button(page, "Sync Today's Zones Now").click()
    await page.getByText('Synced — check zones for today.').waitFor()
    assert.equal(syncs, 1)
    await button(renamed, 'Delete schedule').click()
    await button(renamed, 'Confirm deletion').click()
    await button(page, 'Fixture Renamed Schedule').waitFor({ state: 'hidden' })
    assert.deepEqual(serverErrors, [])
    console.log(
      'Desktop layout, rename, saved zone edit, all three deletes and unchanged Sync wiring passed.',
    )
  } finally {
    await ctx.close()
  }
}
async function guardrails(browser, engine) {
  const out = join(tmpdir(), 'mr-brush-schedule-guardrails')
  await mkdir(out, { recursive: true })
  for (const width of [390, 1440]) {
    reset()
    const { ctx, page } = await setup(browser, { viewport: { width, height: 940 }, reducedMotion: 'reduce' })
    const shot = (name) => page.screenshot({ path: join(out, engine + '-' + width + '-' + name + '.png'), animations: 'disabled' })
    try {
      await page.goto(origin + route)
      await page.getByText('Fixture Cleaner has 9 more tasks than the schedule calls for today. Check for duplicates.').waitFor()
      await shot('duplicate-note')
      await button(page, "Sync Today's Zones Now").click()
      await page.getByText('This creates today’s tasks for everyone who is due and never duplicates tasks that already exist.').waitFor()
      await shot('sync-confirm')
      await button(page, 'Cancel').click()
      const schedule = button(page, 'Fixture Day Schedule')
      await schedule.waitFor()
      if (await schedule.getAttribute('aria-expanded') === 'false') await schedule.click()
      await button(page, 'Edit zone').first().click()
      await page.getByRole('form', { name: 'Edit zone' }).getByLabel('Zone name').fill('Updated fixture name')
      const warning = page.getByText('Today’s and future tasks that have not been started will be renamed too. Tasks already started keep the old name.')
      await warning.scrollIntoViewIfNeeded()
      await shot('rename-warning')
    } finally { await ctx.close() }
  }
  console.log(engine + ' schedule guardrails screenshots: ' + out)
}
const guardrailsOnly = process.argv.includes('--guardrails')
const chromePath = process.argv.find((arg) => arg.startsWith('--chromium-executable='))?.split('=').slice(1).join('=')
try {
  await mkdir(screenshots, { recursive: true })
  const wk = await webkit.launch()
  try {
    if (guardrailsOnly) await guardrails(wk, 'webkit')
    else {
      await mobile(wk, devices['iPhone 13'], 'webkit')
      await jobMobile(wk, devices['iPhone 13'], 'webkit', 'iphone-13-webkit')
    }
  } finally {
    await wk.close()
  }
  const chrome = await chromium.launch(chromePath ? { executablePath: chromePath } : { channel: 'chrome' })
  try {
    if (guardrailsOnly) await guardrails(chrome, 'chromium')
    else {
      await mobile(chrome, devices['Pixel 7'], 'chromium')
      await jobMobile(chrome, devices['Pixel 7'], 'chromium', 'pixel-7-chromium')
      await jobDesktop(chrome)
      await desktop(chrome)
    }
  } finally {
    await chrome.close()
  }
} finally {
  server.closeAllConnections()
  server.close()
}
