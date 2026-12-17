import assert from 'node:assert/strict'
import { execFileSync, spawn } from 'node:child_process'
import { mkdir } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { chromium, webkit, devices } from 'playwright'

const origin = 'http://127.0.0.1:4271'
const out = join(tmpdir(), 'mr-brush-install-steps-screenshots')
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
  const ctx = await browser.newContext({ viewport: { width, height: width === 360 ? 780 : 980 }, userAgent: ua, locale,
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
async function scenario(browser, options, check) {
  const { ctx, page } = await visit(browser, { width: 360, ...options })
  try { await check(page) }
  finally { await ctx.close() }
}

async function dispatchPrompt(page) {
  await page.evaluate(() => {
    window.fixturePromptCalls = 0
    const event = new Event('beforeinstallprompt', { cancelable: true })
    Object.assign(event, { prompt: async () => { window.fixturePromptCalls++ }, userChoice: Promise.resolve({ outcome: 'dismissed' }) })
    window.dispatchEvent(event)
    if (!event.defaultPrevented) throw new Error('The install hook did not capture the prompt')
  })
}

async function keyboardToggle(page, name, key, expanded) {
  const control = button(page, name)
  await control.focus()
  await page.keyboard.press(key)
  assert.equal(await control.getAttribute('aria-expanded'), String(expanded))
}

async function loginScenarios(browser) {
  await scenario(browser, { ua: android, touch: true }, async page => {
    assert.equal(await button(page, 'Android').getAttribute('aria-expanded'), 'true')
    await dispatchPrompt(page)
    await button(page, 'Install on Android').click()
    await page.waitForFunction(() => window.fixturePromptCalls === 1)
  })
  await scenario(browser, { ua: android, touch: true }, async page => {
    await button(page, 'Install on Android').click()
    assert.notEqual(await page.locator('details').filter({ hasText: 'Use the Chrome menu' }).getAttribute('open'), null)
    await page.getByText('Install app and create shortcut', { exact: true }).first().waitFor()
    await keyboardToggle(page, 'iPhone', 'Enter', true)
  })
  await scenario(browser, { ua: android.replace(') AppleWebKit', '; wv) AppleWebKit'), touch: true }, async page => {
    await page.getByText('Open this page in Chrome first.').waitFor()
  })
  await scenario(browser, { ua: iphoneApp, touch: true }, async page => {
    await page.getByText('Open this page in Safari first.').waitFor()
    await page.getByText(appAddress, { exact: true }).waitFor()
  })
  await scenario(browser, { ua: desktop, width: 1440 }, async page => {
    const first = button(page, 'Android'), second = button(page, 'iPhone')
    assert.equal(await first.getAttribute('aria-expanded'), 'false')
    assert.equal(await second.getAttribute('aria-expanded'), 'false')
    const firstBox = await first.boundingBox(), secondBox = await second.boundingBox()
    assert.equal(Math.round(firstBox.width), Math.round(secondBox.width))
    assert.ok(firstBox.height >= 48 && secondBox.height >= 48)
    const form = await page.locator('form').boundingBox()
    assert.ok(form.y + form.height <= (await card(page).boundingBox()).y)
    assert.equal(await qr(page).getAttribute('src'), '/install-qr.svg')
    await dispatchPrompt(page)
    await keyboardToggle(page, 'Android', 'Enter', true)
    assert.equal(await page.evaluate(() => window.fixturePromptCalls), 0)
    assert.equal(await button(page, 'Install on Android').count(), 0)
  })
  await scenario(browser, { ua: desktop, width: 1440, path: '/install' }, async page => {
    assert.equal(await qr(page).isVisible(), true)
    assert.equal(await page.getByRole('link', { name: 'Sign In', exact: true }).getAttribute('href'), '/login')
    assert.equal(await button(page, 'Android').getAttribute('aria-expanded'), 'false')
    assert.equal(await button(page, 'iPhone').getAttribute('aria-expanded'), 'false')
  })
  await scenario(browser, { ua: desktop, installed: true }, async page => {
    await page.locator('form').waitFor()
    assert.equal(await card(page).count(), 0)
  })
  await scenario(browser, { ua: desktop, installed: true, path: '/install' }, async page => {
    await page.getByText('The app is already installed.').waitFor()
    assert.equal(await card(page).count(), 0)
  })
}

const languages = [
  { locale: 'en-GB', share: 'Share', home: 'Add to Home Screen', toggle: 'Open as Web App', add: 'Add', edit: 'Edit Actions',
    menu: 'Use the Chrome menu', row: 'Install app and create shortcut', title: 'Install app', install: 'Install', cancel: 'Cancel' },
  { locale: 'es-ES', share: 'Compartir', home: 'Añadir a pantalla de inicio', toggle: 'Abrir como app web', add: 'Añadir', edit: 'Editar acciones',
    menu: 'Usar el menú de Chrome', row: 'Instalar y crear acceso directo', title: '[Install app]', install: 'Instalar', cancel: 'Cancelar' },
  { locale: 'pt-PT', share: 'Partilhar', home: 'Adicionar ao ecrã principal', toggle: 'Abrir como aplicação web', add: 'Adicionar', edit: 'Editar ações',
    menu: 'Usar o menu do Chrome', row: '[Install app and create shortcut]', title: '[Install app]', install: 'Instalar', cancel: 'Cancelar' },
]

async function checkPictures(panel, count) {
  const pictures = panel.getByRole('img')
  assert.equal(await pictures.count(), count)
  for (const picture of await pictures.all()) {
    assert.ok((await picture.getAttribute('aria-label'))?.trim())
    assert.ok(await picture.evaluate(svg => Array.from(svg.querySelectorAll('text')).every(text => {
      const box = text.getBoundingClientRect(), frame = svg.getBoundingClientRect()
      return box.left >= frame.left && box.right <= frame.right
        && box.top >= frame.top && box.bottom <= frame.bottom
        && Number(text.getAttribute('font-size')) >= 12
    })), 'SVG text must fit in its frame: ' + await picture.getAttribute('aria-label') + ' ' + JSON.stringify(await picture.evaluate(svg => [...svg.querySelectorAll('text')].map(text => [text.textContent, text.getBoundingClientRect().toJSON(), svg.getBoundingClientRect().toJSON()]))))
  }
  assert.ok(await panel.evaluate(element => element.scrollWidth <= element.clientWidth))
}

async function visualScenarios(browser, engine) {
  for (const words of languages) {
    for (const [name, ua, other, count] of [['iPhone', ios, 'Android', 6], ['Android', android, 'iPhone', 3]]) {
      await scenario(browser, { ua, path: '/install', locale: words.locale, touch: true, mobile: true }, async page => {
        const phone = button(page, name)
        assert.equal(await phone.getAttribute('aria-expanded'), 'true')
        assert.equal(await button(page, other).getAttribute('aria-expanded'), 'false')
        assert.ok((await phone.boundingBox()).height >= 48)
        const panel = page.getByRole('region', { name, exact: true })
        await checkPictures(panel, count)
        const artwork = await panel.getByRole('img').allTextContents()
        for (const word of name === 'iPhone'
          ? [words.share, words.home, words.toggle, words.add]
          : [words.title, words.cancel, words.install]) {
          assert.ok(artwork.some(text => text.includes(word.replaceAll(' ', '')) || text.includes(word)
            || text.replaceAll(' ', '').includes(word.replaceAll(' ', ''))), word)
        }
        const details = panel.locator('details')
        assert.equal(await details.getAttribute('open'), null)
        const filename = `${engine}-${name.toLowerCase()}-${words.locale}`
        await page.screenshot({ path: join(out, filename + '-viewport.png'), animations: 'disabled' })
        await page.screenshot({ path: join(out, filename + '-full.png'), fullPage: true, animations: 'disabled' })
        await details.locator('summary').focus()
        await page.keyboard.press('Space')
        assert.notEqual(await details.getAttribute('open'), null)
        if (name === 'iPhone') await details.getByText(words.edit, { exact: true }).waitFor()
        else {
          await checkPictures(panel, 7)
          assert.equal(await details.getByRole('img', { name: words.row, exact: true }).count(), 1)
        }
        await page.evaluate(() => window.scrollTo(0, 0))
        await page.screenshot({ path: join(out, filename + '-help.png'), fullPage: true, animations: 'disabled' })
        await keyboardToggle(page, other, 'Enter', true)
        assert.equal(await phone.getAttribute('aria-expanded'), 'false')
        await keyboardToggle(page, name, 'Space', true)
        assert.equal(await button(page, other).getAttribute('aria-expanded'), 'false')
      })
    }
  }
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
    await loginScenarios(chrome)
    await visualScenarios(chrome, 'chromium')
  } finally { await chrome.close() }
  const safari = await webkit.launch()
  try { await visualScenarios(safari, 'webkit') }
  finally { await safari.close() }
  console.log('8 login/public regression cases and 12 illustrated guide cases passed. Screenshots: ' + out)
} finally { server.kill() }
