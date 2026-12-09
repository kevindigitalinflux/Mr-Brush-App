import assert from 'node:assert/strict'
import { mkdir } from 'node:fs/promises'
import { day } from '../src/lib/notificationPromptPolicy.ts'

const home = '/cleaner/home'
const bossHome = '/supervisor/dashboard'
const directory = 'notification-prompt-screenshots.local'
const labels = {
  en: { turn: 'Turn on notifications', later: 'Not now', done: 'You’re all set', install: 'Show me how to install' },
  es: { turn: 'Activar notificaciones', later: 'Ahora no', done: 'Todo listo', install: 'Mostrar cómo instalar' },
  pt: { turn: 'Ativar notificações', later: 'Agora não', done: 'Tudo pronto', install: 'Mostrar como instalar' },
}
const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
const popup = (page) => page.getByRole('dialog', {
  name: /Notifications on this device|Notificaciones en este dispositivo|Notificações neste dispositivo|You’re all set|Todo listo|Tudo pronto|Notifications are blocked/,
})
const storageKey = (id) => 'mr-brush-notification-prompt:' + id + ':daily'

async function delayFirstWorkerActivation(page) {
  await page.evaluate(async () => {
    const workers = navigator.serviceWorker
    const actual = await workers.ready
    const get = workers.getRegistration.bind(workers)
    const readyAt = Date.now() + 4500
    const pending = new Promise((resolve) => setTimeout(() => resolve(actual), 4500))
    Object.defineProperty(workers, 'ready', { configurable: true, get: () => pending })
    workers.getRegistration = (...args) => Date.now() < readyAt ? Promise.resolve({ active: null }) : get(...args)
    // The previous implementation failed here before the subscription write.
    window.fixtureLegacyWait = Promise.race([
      pending.then(() => 'ready'),
      new Promise((resolve) => setTimeout(() => resolve('timed_out'), 4000)),
    ])
  })
}

export async function exerciseNotificationPrompt(browser, device, engine, fixture) {
  const { setup, reset, origin, cleaner, boss, client, button, completeContact, saves } = fixture
  const apple = engine.includes('webkit')
  await mkdir(directory, { recursive: true })
  const shot = async (page, name) => {
    await pause(500)
    await page.screenshot({ path: directory + '/' + engine + '-' + name + '.png' })
  }

  for (const [language, words] of Object.entries(labels)) {
    reset()
    completeContact(cleaner)
    const { ctx, page } = await setup(browser, device, cleaner, {
      installed: true, language, permission: language === 'en' ? 'granted' : 'default',
    })
    try {
      await page.goto(origin + home)
      await button(page, words.turn).waitFor()
      assert.equal(await popup(page).count(), 1)
      await shot(page, language + '-prompt')
      await button(page, words.turn).focus()
      await page.keyboard.press('Shift+Tab')
      assert.equal(await button(page, words.later).evaluate((el) => el === document.activeElement), true)
      await page.keyboard.press('Tab')
      assert.equal(await button(page, words.turn).evaluate((el) => el === document.activeElement), true)
      await button(page, words.later).click()
      await popup(page).waitFor({ state: 'hidden' })
      await page.reload()
      await pause(450)
      assert.equal(await popup(page).count(), 0)
      await shot(page, language + '-deferred')
      await page.evaluate((key) => localStorage.setItem(key, String(Date.now() - 86_400_001)), storageKey(cleaner))
      await page.evaluate(() => window.dispatchEvent(new Event('focus')))
      await button(page, words.turn).waitFor()
      if (language === 'en' && !apple) await delayFirstWorkerActivation(page)
      await button(page, words.turn).click()
      if (language === 'en' && !apple) {
        assert.equal(await page.evaluate(() => window.fixtureLegacyWait), 'timed_out')
        assert.deepEqual(saves(), [])
      }
      await popup(page).getByRole('heading', { name: words.done }).waitFor()
      assert.deepEqual(saves(), [cleaner])
      assert.equal(await page.evaluate(() => window.fixturePromptCalls), language === 'en' ? 0 : 1)
      assert.equal(await page.evaluate((key) => localStorage.getItem(key), storageKey(cleaner)), null)
      await shot(page, language + '-connected')
      if (language === 'en') {
        await button(page, 'Send me a test').click()
        // Once the test is on its way the prompt closes by itself so it cannot confuse anyone.
        await popup(page).waitFor({ state: 'detached' })
      }
      await page.reload()
      await pause(450)
      assert.equal(await popup(page).count(), 0)
      assert.deepEqual(saves(), [cleaner])
      if (language === 'en') {
        fixture.clearServerRow()
        await page.reload()
        for (let attempt = 0; saves().length < 2 && attempt < 100; attempt++) await pause(30)
        assert.deepEqual(saves(), [cleaner, cleaner])
        assert.equal(await popup(page).count(), 0)
        assert.equal(await page.evaluate(() => window.fixturePromptCalls), 0)
      }
      assert.deepEqual(fixture.logs(), [])
    } finally { await ctx.close() }
  }

  if (apple) {
    for (const [language, words] of Object.entries(labels)) {
      reset()
      completeContact(cleaner)
      const { ctx, page } = await setup(browser, device, cleaner, { language })
      try {
        await page.goto(origin + home)
        await button(page, words.install).click()
        await popup(page).locator('ol li').last().waitFor()
        assert.equal(await popup(page).locator('li').count(), 3)
        assert.equal(await page.evaluate(() => window.fixturePromptCalls), 0)
        assert.deepEqual(saves(), [])
        await shot(page, language + '-install')
      } finally { await ctx.close() }
    }
  }

  reset()
  completeContact(boss)
  const blocked = await setup(browser, device, boss, { installed: true, permission: 'denied' })
  try {
    const { page } = blocked
    await page.goto(origin + bossHome)
    await popup(page).getByRole('heading', { name: 'Notifications are blocked' }).waitFor()
    await popup(page).getByText(apple ? /open Settings/ : /site controls/).waitFor()
    await shot(page, 'en-denied')
    await button(page, 'Got it').click()
    await page.reload()
    await pause(450)
    assert.equal(await popup(page).count(), 0)
    assert.equal(await page.evaluate(() => window.fixturePromptCalls), 0)
    await page.evaluate(({ boss, day }) => {
      localStorage.setItem('mr-brush-notification-prompt:' + boss + ':blocked', String(Date.now() - 7 * day - 1))
    }, { boss, day })
    await page.reload()
    await popup(page).getByRole('heading', { name: 'Notifications are blocked' }).waitFor()
    assert.deepEqual(saves(), [])
  } finally { await blocked.ctx.close() }

  reset()
  completeContact(boss)
  const failure = await setup(browser, device, boss, { installed: true, permission: 'granted' })
  try {
    const { page } = failure
    await page.goto(origin + bossHome)
    await popup(page).getByText(/Get alerts when a client files a complaint/).waitFor()
    fixture.saveMode('missing')
    await button(page, 'Turn on notifications').click()
    await popup(page).getByRole('alert').filter({ hasText: /couldn’t confirm/ }).waitFor()
    assert.equal(await popup(page).getByRole('heading', { name: labels.en.done }).count(), 0)
    await shot(page, 'en-failure')
    fixture.saveMode('error')
    await button(page, 'Try again').click()
    await popup(page).getByRole('alert').waitFor()
    fixture.saveMode('ok')
    await button(page, 'Try again').click()
    await popup(page).getByRole('heading', { name: labels.en.done }).waitFor()
    assert.deepEqual(saves(), [boss, boss, boss])
    await page.evaluate(({ boss, token, cleaner }) => {
      localStorage.setItem('sb-127-auth-token', JSON.stringify(token))
      localStorage.removeItem('mr-brush-notification-prompt:' + cleaner + ':daily')
      localStorage.removeItem('mr-brush-notification-prompt:' + boss + ':daily')
    }, { boss, token: fixture.fakeSession(cleaner), cleaner })
    fixture.clearServerRow()
    completeContact(cleaner)
    await page.goto(origin + home)
    await button(page, 'Turn on notifications').waitFor()
    assert.deepEqual(saves(), [boss, boss, boss], 'A different account must not repair the prior binding')
  } finally { await failure.ctx.close() }

  reset()
  completeContact(cleaner)
  const profile = await setup(browser, device, cleaner, { installed: true, permission: 'granted' })
  try {
    const { page } = profile
    await page.goto(origin + home)
    await button(page, 'Not now').focus()
    await page.keyboard.press('Escape')
    await popup(page).waitFor({ state: 'hidden' })
    await page.goto(origin + '/cleaner/profile')
    await button(page, 'Allow notifications').click()
    await button(page, 'Turn off on this device').waitFor()
    assert.equal(await page.evaluate((key) => localStorage.getItem(key), storageKey(cleaner)), null)
    fixture.clearServerRow()
    await page.reload()
    for (let attempt = 0; saves().length < 2 && attempt < 100; attempt++) await pause(30)
    assert.deepEqual(saves(), [cleaner, cleaner], 'A restored sign-in repairs even on Profile')
    await button(page, 'Turn off on this device').waitFor()
  } finally { await profile.ctx.close() }

  reset()
  const setupFirst = await setup(browser, device, cleaner, { installed: true })
  try {
    const { page } = setupFirst
    await page.goto(origin + home)
    await page.locator('#staff-setup-heading').waitFor()
    assert.equal(await popup(page).count(), 0)
    await button(page, 'Do this later').click()
    await button(page, 'Turn on notifications').waitFor()
  } finally { await setupFirst.ctx.close() }

  reset()
  completeContact(cleaner)
  fixture.readDelay(3500)
  const timed = await setup(browser, device, cleaner, { installed: true, permission: 'granted', browserSubscription: true })
  try {
    await timed.page.goto(origin + home)
    await pause(3600)
    assert.equal(await popup(timed.page).count(), 0)
    assert.deepEqual(saves(), [])
    await timed.page.goto(origin + home + '?fixture=deep-link')
    assert.equal(await popup(timed.page).count(), 0)
  } finally { await timed.ctx.close() }

  reset()
  const customer = await setup(browser, device, client, { installed: true })
  try {
    await customer.page.goto(origin + '/client/overview')
    assert.equal(await popup(customer.page).count(), 0)
    assert.deepEqual(saves(), [])
  } finally { await customer.ctx.close() }
  console.log(engine + ' notification prompt, retry, repair, expiry, keyboard and account scope passed.')
}
