import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdir, readFile } from 'node:fs/promises'
import { createServer } from 'node:http'
import { chromium, devices, webkit } from 'playwright'

const origin = 'http://127.0.0.1:4256'
const output = 'dist/approvals-browser'
const screenshots = 'approvals-by-cleaner-screenshots.local'
execFileSync(process.execPath, ['node_modules/vite/bin/vite.js', 'build', '--outDir', output], {
  env: {
    ...process.env,
    VITE_SUPABASE_URL: origin,
    VITE_SUPABASE_ANON_KEY: 'fixture-key',
    VITE_N8N_WEBHOOK_URL: origin + '/blocked-submit',
    VITE_N8N_SHIFT_COMPLETE_WEBHOOK: origin + '/blocked-shift',
    VITE_N8N_RECLEAN_ACK_WEBHOOK: origin + '/blocked-ack',
    VITE_N8N_RECURRING_SYNC_WEBHOOK: origin + '/blocked-sync',
  },
  stdio: 'inherit',
})
await mkdir(screenshots, { recursive: true })
const jpeg = await readFile(new URL('./fixtures/cleaner-avatar.jpg', import.meta.url))
const header = (await readFile(output + '/_headers', 'utf8')).match(/Content-Security-Policy: (.+)/)[1]
const server = createServer(async (request, response) => {
  const { pathname } = new URL(request.url, origin)
  const file = pathname.split('/').at(-1).includes('.') ? pathname : '/index.html'
  const types = { html: 'text/html', js: 'text/javascript', css: 'text/css', json: 'application/json', svg: 'image/svg+xml' }
  try {
    const body = await readFile(output + file)
    response.writeHead(200, {
      'content-type': types[file.split('.').at(-1)] ?? 'application/octet-stream',
      'content-security-policy': header,
    })
    response.end(body)
  } catch {
    response.writeHead(404).end()
  }
})
await new Promise((resolve, reject) => {
  server.once('error', reject)
  server.listen(4256, '127.0.0.1', resolve)
})

const uid = (id) => '00000000-0000-4000-8000-' + String(id).padStart(12, '0')
const [boss, company, job, a, b, c] = [1, 2, 3, 4, 5, 6].map(uid)
const names = { [a]: 'Fixture Alpha', [b]: 'Fixture Bravo', [c]: 'Fixture Charlie' }
const approver = { id: boss, display_id: 'S9000', role: 'supervisor', full_name: 'Fixture Supervisor', company_id: company }
const logTime = Date.now()
const media = [{ public_url: origin + '/fixture.jpg', file_type: 'image/jpeg', purged_at: null }]
const row = (id, cleaner, minutes, label, extra = {}) => ({
  id: uid(id), job_id: job, cleaner_id: cleaner, status: 'pending',
  created_at: new Date(logTime - minutes * 60_000).toISOString(),
  jobs: { company_id: company },
  profiles: { full_name: names[cleaner], display_id: 'C9000' },
  job_zones: { zone_name: label, status: 'completed' },
  evidence_files: media, feedback_comments: [], note: null, note_translated: null, ...extra,
})
const flagged = (label) => ({
  status: 'needs_attention', job_zones: { zone_name: label, status: 'flagged_no_photo' },
  evidence_files: [], note: 'Fixture reason. The area was unavailable.',
})
const initial = () => [
  ...Array.from({ length: 6 }, (_, i) => row(10 + i, a, 25 + i * 21, 'Alpha zone ' + (i + 1))),
  ...Array.from({ length: 6 }, (_, i) => row(20 + i, b, 15 + i * 10, 'Bravo zone ' + (i + 1))),
  row(30, c, 1, 'No-photo zone', flagged('No-photo zone')),
  row(31, c, 140, 'Already reviewed report', {
    ...flagged('Already reviewed report'), feedback_comments: [{ status: 'approved', comment: null }],
  }),
  row(32, c, 150, 'Reclean request', { status: 'reclean_requested' }),
  row(33, c, 160, 'Another attention log', { ...flagged('Another attention log'), job_zones: { status: 'completed' } }),
]
const encode = (value) => Buffer.from(JSON.stringify(value)).toString('base64url')
const exp = Math.floor(Date.now() / 1000) + 3600
const session = {
  access_token: encode({ alg: 'HS256' }) + '.' + encode({ sub: boss, exp, role: 'authenticated' }) + '.fixture',
  refresh_token: 'fixture', expires_at: exp, expires_in: 3600, token_type: 'bearer',
  user: { id: boss, aud: 'authenticated', role: 'authenticated', app_metadata: {}, user_metadata: {} },
}
const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

async function setup(browser, profile) {
  const context = await browser.newContext({ ...profile, serviceWorkers: 'block', timezoneId: 'Europe/London' })
  const state = { rows: initial(), fail: false, feedback: [], patches: [], photoReads: [], errors: [] }
  const realtime = new Map()
  await context.routeWebSocket('**/*', (socket) => {
    if (!socket.url().startsWith('ws://127.0.0.1:4256/')) return socket.close()
    socket.onMessage((message) => {
      const decoded = JSON.parse(String(message))
      const array = Array.isArray(decoded)
      const [joinRef, ref, topic, event, payload] = array
        ? decoded : [decoded.join_ref, decoded.ref, decoded.topic, decoded.event, decoded.payload]
      const send = (eventName, body, requestRef = ref) => socket.send(JSON.stringify(array
        ? [joinRef, requestRef, topic, eventName, body]
        : { join_ref: joinRef, ref: requestRef, topic, event: eventName, payload: body }))
      if (event === 'phx_join') {
        const filters = (payload.config.postgres_changes ?? []).map((filter, id) => ({ ...filter, id: id + 1 }))
        realtime.set(topic, { send, filters })
        send('phx_reply', { status: 'ok', response: { postgres_changes: filters } })
      } else if (event === 'heartbeat' || event === 'phx_leave') {
        if (event === 'phx_leave') realtime.delete(topic)
        send('phx_reply', { status: 'ok', response: {} })
      }
    })
  })
  const evidenceTopic = 'realtime:supervisor-evidence'
  function change(table, type, record) {
    const channel = realtime.get(evidenceTopic)
    const ids = channel?.filters.filter((filter) => filter.table === table).map((filter) => filter.id)
    assert.ok(ids?.length, 'Missing realtime subscription for ' + table)
    channel.send('postgres_changes', {
      ids, data: {
        type, table, schema: 'public', commit_timestamp: new Date().toISOString(),
        columns: Object.keys(record).map((name) => ({ name, type: 'text' })), record,
      },
    }, null)
  }
  await context.route('**/*', async (route) => {
    const request = route.request()
    const url = new URL(request.url())
    if (url.origin !== origin) return route.abort()
    const { pathname: path, searchParams: params } = url
    const json = (body, status = 200) => route.fulfill({ status, json: body })
    try {
      if (request.method() === 'HEAD' && path !== '/rest/v1/cleaning_logs') {
        return route.fulfill({ status: 200, headers: { 'content-range': '*/0' } })
      }
      if (path === '/fixture.jpg' || path.startsWith('/storage/v1/object/profile-photos/')) {
        return route.fulfill({ status: 200, contentType: 'image/jpeg', body: jpeg })
      }
      if (path === '/rest/v1/profiles') return json(params.has('id') ? approver : [])
      if (path === '/rest/v1/worker_details') {
        const ids = params.get('profile_id').slice(4, -1).split(',')
        state.photoReads.push(ids)
        return json(ids.map((id) => ({ profile_id: id, photo_path: id === a ? company + '/' + id + '.jpg' : null })))
      }
      if (path === '/rest/v1/job_zones') return json([{ id: uid(90), status: 'completed', cleaner_id: a }])
      if (path === '/rest/v1/pay_records') return json([{ cleaner_id: a }])
      if (path === '/rest/v1/rpc/get_my_profile_photo') return json(null)
      if (path === '/rest/v1/rpc/get_my_contact') return json({ setup_complete: true })
      if (path === '/rest/v1/feedback_comments' && request.method() === 'POST') {
        const value = request.postDataJSON()
        assert.equal(value.supervisor_id, boss)
        assert.equal(value.company_id, company)
        state.feedback.push(value)
        state.rows.find(({ id }) => id === value.cleaning_log_id).feedback_comments.push(value)
        return route.fulfill({ status: 201 })
      }
      if (path === '/rest/v1/cleaning_logs' && request.method() === 'PATCH') {
        const id = params.get('id').slice(3)
        const value = request.postDataJSON()
        state.patches.push({ id, ...value })
        Object.assign(state.rows.find((entry) => entry.id === id), value)
        return route.fulfill({ status: 204 })
      }
      if (path === '/rest/v1/cleaning_logs') {
        const head = request.method() === 'HEAD'
        if (head) assert.equal(params.get('select'), 'id,feedback_comments(),evidence_files(),flagged_zone:job_zones()')
        else assert.match(params.get('select'), /id,cleaner_id,/)
        if (state.fail) return json({ code: 'fixture', message: 'Fixture read failure' }, 400)
        let rows = state.rows.filter(({ job_id }) => job_id === job)
        if (params.has('job_id')) {
          assert.equal(params.get('job_id'), 'eq.' + job)
        } else {
          assert.equal(params.get('flagged_zone.status'), 'eq.flagged_no_photo')
          assert.equal(params.get('or'), '(status.eq.pending,and(status.eq.needs_attention,flagged_zone.not.is.null,feedback_comments.is.null,evidence_files.is.null))')
          rows = rows.filter((item) => item.status === 'pending' || (item.status === 'needs_attention' &&
            item.job_zones.status === 'flagged_no_photo' && !item.feedback_comments.length && !item.evidence_files.length))
        }
        return head
          ? route.fulfill({ status: 200, headers: { 'content-range': '*/' + rows.length } })
          : json(rows)
      }
      if (path.startsWith('/rest/v1/')) {
        assert.equal(request.method(), 'GET', 'Unexpected backend mutation ' + path)
        return json([])
      }
      assert.ok(!path.startsWith('/blocked-'), 'Unexpected webhook request')
      return route.continue()
    } catch (error) {
      state.errors.push(error.message)
      return route.abort()
    }
  })
  await context.addInitScript((auth) => {
    localStorage.setItem('sb-127-auth-token', JSON.stringify(auth))
    localStorage.setItem('mr_brush_lang', 'en')
  }, session)
  const page = await context.newPage()
  page.setDefaultTimeout(9000)
  page.on('pageerror', (error) => state.errors.push(error.stack ?? error.message))
  const requests = new Set()
  page.on('request', (request) => {
    if (request.url().startsWith(origin + '/') && ['fetch', 'xhr'].includes(request.resourceType())) {
      requests.add(request)
    }
  })
  page.on('requestfinished', (request) => requests.delete(request))
  page.on('requestfailed', (request) => requests.delete(request))
  async function settleRequests() {
    // Let a document finish its mocked reads before tearing it down in WebKit.
    for (let attempt = 0; attempt < 100; attempt++) {
      await delay(25)
      if (!requests.size) return
    }
    assert.equal(requests.size, 0, 'Fixture requests did not settle')
  }
  return { context, page, state, realtime, change, settleRequests }
}

const group = (page, cleaner) => page.locator('section').filter({
  has: page.getByRole('button', { name: new RegExp(names[cleaner]) }),
})
const toggle = (page, cleaner) => group(page, cleaner).getByRole('button', { name: new RegExp(names[cleaner]) })
const cards = (page, cleaner) => group(page, cleaner).locator('.evidence-ticket:visible')
const headerText = (page, text) => page.getByRole('button', { name: text })
async function expectExpanded(page, cleaner, open) {
  await page.locator(`button[aria-expanded="${open}"]`).filter({ hasText: names[cleaner] }).waitFor()
}

async function exercise(browser, profile, label) {
  const { context, page, state, realtime, change, settleRequests } = await setup(browser, profile)
  try {
    const pending = origin + '/supervisor/evidence'
    await page.goto(pending)
    await headerText(page, /Fixture Charlie 1 waiting/).waitFor()
    assert.deepEqual(await page.locator('button[aria-expanded]').allTextContents().then((headers) =>
      headers.map((text) => Object.values(names).find((name) => text.includes(name)))), Object.values(names))
    for (const cleaner of [a, b, c]) await expectExpanded(page, cleaner, false)
    await toggle(page, a).locator('img').waitFor()
    assert.ok(await toggle(page, a).locator('img').evaluate((img) => img.decode().then(() => img.naturalWidth > 0)))
    assert.match(await toggle(page, b).textContent(), /FB/)
    assert.deepEqual(state.photoReads, [[a, b, c]])
    await page.waitForFunction(() => getComputedStyle(document.querySelector('[data-evidence-scroll] > div')).opacity === '1')
    await page.screenshot({ path: screenshots + '/' + label + '-collapsed.png' })

    await toggle(page, a).tap()
    await expectExpanded(page, a, true)
    await cards(page, a).last().waitFor()
    assert.equal(await cards(page, a).count(), 5)
    assert.equal(await cards(page, a).first().locator('h3').textContent(), 'Alpha zone 1')
    await cards(page, a).first().scrollIntoViewIfNeeded()
    await page.screenshot({ path: screenshots + '/' + label + '-alpha-open.png' })
    await cards(page, a).first().getByRole('button', { name: 'Zone evidence 1' }).tap()
    const lightbox = page.getByRole('dialog', { name: 'Image viewer' })
    await lightbox.waitFor()
    await lightbox.getByRole('button', { name: 'Close' }).tap()
    await lightbox.waitFor({ state: 'detached' })
    await toggle(page, a).tap()
    await expectExpanded(page, a, false)
    await toggle(page, b).tap()
    await group(page, b).getByRole('button', { name: 'Next page' }).tap()
    await cards(page, b).getByRole('heading', { name: 'Bravo zone 6' }).waitFor()
    assert.equal(await cards(page, b).count(), 1)
    await toggle(page, a).tap()
    await group(page, a).getByRole('button', { name: 'Next page' }).tap()
    await cards(page, a).getByRole('heading', { name: 'Alpha zone 6' }).waitFor()
    for (let attempt = 0; !realtime.has('realtime:supervisor-evidence') && attempt < 50; attempt++) await delay(50)

    const arrival = row(40, a, 0, 'New Alpha zone')
    state.rows.push(arrival)
    change('cleaning_logs', 'INSERT', { id: arrival.id, status: arrival.status })
    await headerText(page, /Fixture Alpha 7 waiting/).waitFor()
    await cards(page, a).getByRole('heading', { name: 'New Alpha zone' }).waitFor()
    await expectExpanded(page, a, true)
    await expectExpanded(page, b, true)
    assert.equal(await cards(page, a).count(), 5)
    assert.equal(await cards(page, b).first().locator('h3').textContent(), 'Bravo zone 6')

    // Move a closed group above the visible card without scrolling the reviewer away.
    const anchor = cards(page, a).filter({
      has: page.getByRole('heading', { name: 'Alpha zone 2', exact: true }),
    }).locator('..')
    await anchor.evaluate((element) => element.scrollIntoView({ block: 'start' }))
    const before = await anchor.boundingBox()
    const older = row(41, c, 500, 'Older no-photo zone', flagged('Older no-photo zone'))
    older.job_zones.status = 'not_started'
    state.rows.push(older)
    change('cleaning_logs', 'INSERT', { id: older.id, status: older.status })
    await delay(100)
    older.job_zones.status = 'flagged_no_photo'
    change('job_zones', 'UPDATE', { status: 'flagged_no_photo' })
    await headerText(page, /Fixture Charlie 2 waiting/).waitFor()
    assert.match(await page.locator('button[aria-expanded]').first().textContent(), /Fixture Charlie/)
    const after = await anchor.boundingBox()
    assert.ok(Math.abs(after.y - before.y) <= 2, `Realtime moved the visible card from ${before.y} to ${after.y}`)
    assert.equal(state.photoReads.length, 1)

    await toggle(page, c).tap()
    await group(page, c).getByRole('heading', { name: 'No-photo zone', exact: true }).waitFor()
    assert.equal(await cards(page, c).count(), 2)
    assert.equal(await group(page, c).getByText('Fixture reason. The area was unavailable.').count(), 2)
    const action = cards(page, c).filter({ has: page.getByRole('heading', { name: 'No-photo zone', exact: true }) })
    await action.getByRole('textbox').fill('Fixture review')
    const secondArrival = row(42, c, 0, 'Another Charlie zone')
    state.rows.push(secondArrival)
    change('cleaning_logs', 'INSERT', { id: secondArrival.id, status: secondArrival.status })
    assert.equal(await action.getByRole('textbox').inputValue(), 'Fixture review')
    await action.getByRole('button', { name: 'Approve', exact: true }).tap()
    await action.getByRole('button', { name: 'Submit Feedback', exact: true }).tap()
    await action.waitFor({ state: 'detached' })
    await group(page, c).getByRole('heading', { name: 'Another Charlie zone' }).waitFor()
    assert.equal(state.feedback[0].cleaning_log_id, uid(30))
    assert.equal(state.feedback[0].comment, 'Fixture review')
    assert.deepEqual(state.patches, [{ id: uid(30), status: 'approved' }])

    state.rows = [row(50, b, 35, 'Only cleaner')]
    await settleRequests()
    await page.reload()
    await expectExpanded(page, b, true)
    await cards(page, b).getByRole('heading', { name: 'Only cleaner' }).waitFor()
    const newCleaner = row(51, c, 5, 'New cleaner')
    state.rows.push(newCleaner)
    change('cleaning_logs', 'INSERT', { id: newCleaner.id, status: newCleaner.status })
    await expectExpanded(page, c, false)
    await expectExpanded(page, b, true)
    await group(page, b).getByRole('button', { name: 'Approve', exact: true }).tap()
    await group(page, b).getByRole('button', { name: 'Submit Feedback', exact: true }).tap()
    await toggle(page, b).waitFor({ state: 'detached' })
    await expectExpanded(page, c, false)

    const delayedFlag = row(53, c, 30, 'Flagged after the log insert', flagged('Flagged after the log insert'))
    delayedFlag.job_zones.status = 'not_started'
    state.rows.push(delayedFlag)
    change('cleaning_logs', 'INSERT', { id: delayedFlag.id, status: delayedFlag.status })
    await delay(100)
    delayedFlag.job_zones.status = 'flagged_no_photo'
    await headerText(page, /Fixture Charlie 2 waiting/).waitFor()
    await expectExpanded(page, c, false)

    state.rows = initial()
    await settleRequests()
    await page.goto(pending + '/' + job)
    await page.getByRole('heading', { name: 'Job Evidence' }).waitFor()
    await headerText(page, /Fixture Charlie 4 submissions/).waitFor()
    await toggle(page, c).tap()
    await group(page, c).getByRole('heading', { name: 'Already reviewed report' }).waitFor()
    await group(page, c).getByRole('heading', { name: 'Reclean request' }).waitFor()

    state.rows = [row(52, c, 14, 'Only no-photo report', flagged('Only no-photo report'))]
    await settleRequests()
    await page.goto(origin + '/supervisor/dashboard')
    const pendingCard = page.getByRole('button', { name: /Pending approvals/i })
    await pendingCard.getByText('1', { exact: true }).waitFor()
    await pendingCard.tap()
    await page.waitForURL(pending)
    await group(page, c).getByRole('heading', { name: 'Only no-photo report' }).waitFor()

    state.rows = []
    state.fail = true
    await settleRequests()
    await page.goto(pending)
    await page.getByRole('alert').getByText('Could not load evidence. Please try again.').waitFor()
    assert.equal(await page.getByText('No submissions yet').count(), 0)
    state.fail = false
    await page.getByRole('button', { name: 'Retry', exact: true }).tap()
    await page.getByText('No submissions yet').waitFor()
    await settleRequests()
    assert.deepEqual(state.errors, [])
    console.log(label + ' passed')
  } finally {
    await context.close()
  }
}

try {
  for (const [engine, device, label] of [
    [webkit, devices['iPhone 13'], 'iphone-13-webkit'],
    [chromium, devices['Pixel 7'], 'pixel-7-chromium'],
  ]) {
    if (process.argv[2] && label !== process.argv[2]) continue
    const browser = await engine.launch(engine === chromium ? { channel: 'chrome' } : {})
    try {
      await exercise(browser, device, label)
    } finally {
      await browser.close()
    }
  }
} finally {
  server.close()
}
