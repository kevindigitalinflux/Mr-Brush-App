import assert from 'node:assert/strict'
import { execFileSync, spawn } from 'node:child_process'
import { mkdir } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { chromium, webkit, devices } from 'playwright'

const origin = 'http://127.0.0.1:4271'
const out = join(tmpdir(), 'mr-brush-install')
const site = 'dist/install-fixture'
const vite = 'node_modules/vite/bin/vite.js'
const appAddress = 'https://app.mrbrushandco.co.uk/install'
const chromePath = process.argv.find((arg) => arg.startsWith('--chromium-executable='))?.slice('--chromium-executable='.length)
const android = devices['Pixel 7'].userAgent
const ios = devices['iPhone 13'].userAgent
const desktop = devices['Desktop Chrome'].userAgent
const iphoneApp = ios.replace(/ Safari\/\S+/, '') + ' Instagram 336.0.0.0.77'
const timeout = 10_000

await mkdir(out, { recursive: true })
execFileSync(process.execPath, [vite, 'build', '--outDir', site], { stdio: 'inherit',
  env: { ...process.env, VITE_SUPABASE_URL: origin, VITE_SUPABASE_ANON_KEY: 'fixture-key' } })
const server = spawn(process.execPath, [vite, 'preview', '--host', '127.0.0.1', '--port', '4271', '--strictPort', '--outDir', site],
  { stdio: 'inherit', windowsHide: true })

async function visit(browser, { width, ua, locale = 'en-GB', stored, installed = false, touch = false, mobile = false, path = '/login' }) {
  const ctx = await browser.newContext({ viewport: { width, height: 980 }, userAgent: ua, locale,
    hasTouch: touch, isMobile: mobile, serviceWorkers: 'block' })
  try {
    await ctx.route(/^(?!http:\/\/127\.0\.0\.1:4271(?:\/|$))https?:\/\//, (route) => route.abort())
    await ctx.addInitScript(({ stored, installed }) => {
      if (stored) localStorage.setItem('mr_brush_lang', stored)
      if (installed) {
        const match = window.matchMedia.bind(window)
        window.matchMedia = (query) => {
          const result = match(query)
          if (query === '(display-mode: standalone)') Object.defineProperty(result, 'matches', { value: true })
          return result
        }
      }
    }, { stored, installed })
    const page = await ctx.newPage()
    page.setDefaultTimeout(timeout)
    const response = await page.goto(origin + path)
    assert.equal(response.status(), 200)
    assert.equal(new URL(page.url()).pathname, path)
    return { ctx, page }
  } catch (error) {
    await ctx.close()
    throw error
  }
}

const button = (page, name) => page.getByRole('button', { name, exact: true })
const card = (page) => page.getByRole('region', { name: 'Get the app' })
const qr = (page) => page.getByAltText('Scan to open the Mr Brush install page on your phone.')
async function screenshot(locator, name) {
  await locator.page().waitForFunction(() => [...document.querySelectorAll('.dl-card, .login-card, .login-install')]
    .every((element) => getComputedStyle(element).opacity === '1'))
  await locator.screenshot({ path: join(out, name + '.png'), animations: 'disabled' })
}

async function scenario(browser, width, state, options, check) {
  const { ctx, page } = await visit(browser, { width, ...options })
  try { await check(page, (target = card(page)) => screenshot(target, width + '-' + state)) }
  finally { await ctx.close() }
}

async function chromiumScenarios(browser, width) {
  await scenario(browser, width, 'android-prompt', { ua: android, touch: true }, async (page, shot) => {
    const install = button(page, 'Install on Android')
    await install.waitFor()
    await page.evaluate(() => {
      window.fixturePromptCalls = 0
      const event = new Event('beforeinstallprompt', { cancelable: true })
      Object.assign(event, { prompt: async () => { window.fixturePromptCalls++ }, userChoice: Promise.resolve({ outcome: 'dismissed' }) })
      window.dispatchEvent(event)
      if (!event.defaultPrevented) throw new Error('The install hook did not capture the prompt')
    })
    assert.equal(await button(page, 'Add to iPhone').count(), 0)
    await shot()
    await install.click()
    await page.waitForFunction(() => window.fixturePromptCalls === 1)
  })
  await scenario(browser, width, 'android-menu', { ua: android, touch: true }, async (page, shot) => {
    await button(page, 'Install on Android').click()
    await page.getByText('Open the browser menu and look for Install app or Add to home screen.').waitFor()
    await shot()
    await button(page, 'On a different phone?').click()
    assert.equal(await button(page, 'Add to iPhone').getAttribute('aria-expanded'), 'true')
  })
  await scenario(browser, width, 'android-webview', { ua: android.replace(') AppleWebKit', '; wv) AppleWebKit'), touch: true }, async (page, shot) => {
    await page.getByText('Open this page in Chrome first.').waitFor()
    await shot()
  })
  await scenario(browser, width, 'desktop-login', { ua: desktop }, async (page, shot) => {
    const first = button(page, 'Install on Android'), second = button(page, 'Add to iPhone')
    await first.waitFor()
    await second.waitFor()
    const firstBox = await first.boundingBox(), secondBox = await second.boundingBox()
    assert.equal(Math.round(firstBox.width), Math.round(secondBox.width))
    assert.equal(Math.round(firstBox.height), 56)
    assert.equal(Math.round(secondBox.height), 56)
    assert.equal(await qr(page).isVisible(), width >= 1024)
    const form = await page.locator('form').boundingBox()
    assert.ok(form.y + form.height <= (await card(page).boundingBox()).y)
    if (width >= 1024) assert.equal(await qr(page).getAttribute('src'), '/install-qr.svg')
    await shot()
    await page.evaluate(() => {
      window.fixturePromptCalls = 0
      const event = new Event('beforeinstallprompt', { cancelable: true })
      Object.assign(event, { prompt: async () => { window.fixturePromptCalls++ }, userChoice: Promise.resolve({ outcome: 'dismissed' }) })
      window.dispatchEvent(event)
      if (!event.defaultPrevented) throw new Error('The install hook did not capture the desktop prompt')
    })
    await first.click()
    await page.getByText('Open the browser menu and look for Install app or Add to home screen.').waitFor()
    assert.equal(await first.getAttribute('aria-expanded'), 'true')
    assert.equal(await page.evaluate(() => window.fixturePromptCalls), 0)
  })
  await scenario(browser, width, 'public-install', { ua: desktop, path: '/install' }, async (page, shot) => {
    await page.getByRole('heading', { name: 'Get the app' }).waitFor()
    await page.getByText('Open the browser menu and look for Install app or Add to home screen.').waitFor()
    await page.getByText(/In Safari, tap Share/).waitFor()
    assert.equal(await page.getByRole('link', { name: 'Sign In', exact: true }).getAttribute('href'), '/login')
    assert.equal(await qr(page).isVisible(), width >= 1024)
    if (width >= 1024) {
      await page.getByText(appAddress, { exact: true }).waitFor()
      await screenshot(qr(page), 'qr-rendered-at-104px')
    }
    await shot(page.getByRole('main'))
  })
  await scenario(browser, width, 'installed-login', { ua: desktop, installed: true }, async (page, shot) => {
    await page.locator('form').waitFor()
    assert.equal(await card(page).count(), 0)
    await shot(page.locator('body'))
  })
  await scenario(browser, width, 'installed-page', { ua: desktop, installed: true, path: '/install' }, async (page, shot) => {
    await page.getByText('The app is already installed.').waitFor()
    assert.equal(await card(page).count(), 0)
    await shot(page.getByRole('main'))
  })
}

async function iphoneScenarios(browser, width) {
  const touch = { touch: true, mobile: width === 390 }
  await scenario(browser, width, 'iphone-steps', { ...touch, ua: ios }, async (page, shot) => {
    const add = button(page, 'Add to iPhone')
    await add.click()
    assert.equal(await add.getAttribute('aria-expanded'), 'true')
    await page.getByText(/In Safari, tap Share/).waitFor()
    await shot()
    await add.click()
    assert.equal(await add.getAttribute('aria-expanded'), 'false')
  })
  await scenario(browser, width, 'iphone-webview', { ...touch, ua: iphoneApp }, async (page, shot) => {
    await button(page, 'Add to iPhone').click()
    await page.getByText('Open this page in Safari first.').waitFor()
    await page.getByText(appAddress, { exact: true }).waitFor()
    await shot()
  })
}

try {
  for (let attempt = 0; ; attempt++) {
    const ready = await fetch(origin + '/install', { headers: { Accept: 'text/html' } }).then((r) => r.ok, () => false)
    if (ready) break
    if (attempt === 50 || server.exitCode !== null) throw new Error('Vite preview did not start')
    await new Promise((resolve) => setTimeout(resolve, 100))
  }
  const chrome = await chromium.launch(chromePath ? { executablePath: chromePath } : { channel: 'chrome' })
  try {
    for (const width of [390, 1440]) await chromiumScenarios(chrome, width)
    await scenario(chrome, 390, 'spanish', { ua: android, locale: 'es-ES', path: '/install' }, async (page, shot) => {
      await page.getByRole('heading', { name: 'Descarga la app' }).waitFor()
      await shot(page.getByRole('main'))
    })
    await scenario(chrome, 1440, 'portuguese', { ua: desktop, locale: 'es-ES', stored: 'pt', path: '/install' }, async (page, shot) => {
      await page.getByRole('heading', { name: 'Obter a app' }).waitFor()
      await shot(page.getByRole('main'))
    })
  } finally { await chrome.close() }
  const safari = await webkit.launch()
  try { for (const width of [390, 1440]) await iphoneScenarios(safari, width) }
  finally { await safari.close() }
  console.log('Install fixtures passed. Screenshots: ' + out)
} finally { server.kill() }
