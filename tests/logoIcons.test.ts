import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import test from 'node:test'

const file = (path: string) => new URL('../' + path, import.meta.url)

test('branded favicon dimensions, HTML links and shell precache agree', () => {
  const html = readFileSync(file('index.html'), 'utf8')
  const config = readFileSync(file('vite.config.ts'), 'utf8')
  for (const size of [32, 48]) {
    const png = readFileSync(file('public/favicon-' + size + '.png'))
    assert.equal(png.toString('ascii', 12, 16), 'IHDR')
    assert.equal(png.readUInt32BE(16), size)
    assert.equal(png.readUInt32BE(20), size)
    assert.ok(html.includes('sizes="' + size + 'x' + size + '" href="/favicon-' + size + '.png"'))
    assert.ok(config.includes("'/favicon-" + size + ".png'"))
  }
  const ico = readFileSync(file('public/favicon.ico'))
  assert.equal(ico.readUInt16LE(2), 1)
  assert.equal(ico.readUInt16LE(4), 3)
  assert.deepEqual([6, 22, 38].map((offset) => [ico[offset], ico[offset + 1]]), [[16, 16], [32, 32], [48, 48]])
  assert.ok(html.includes('rel="shortcut icon" href="/favicon.ico"'))
  assert.ok(config.includes("'/favicon.ico'"))
  assert.doesNotMatch(html + config, /favicon\.svg/)
  assert.equal(existsSync(file('public/favicon.svg')), false)
})

test('manifest uses the new maskable icon and preserves both regular icon entries', () => {
  const manifest = JSON.parse(readFileSync(file('public/manifest.webmanifest'), 'utf8'))
  assert.deepEqual(manifest.icons, [
    { src: '/icon-192.png', type: 'image/png', sizes: '192x192', purpose: 'any' },
    { src: '/icon-512.png', type: 'image/png', sizes: '512x512', purpose: 'any' },
    { src: '/icon-maskable-512-v2.png', type: 'image/png', sizes: '512x512', purpose: 'maskable' },
  ])
  assert.equal(existsSync(file('public/icon-maskable-512-v2.png')), true)
  assert.equal(existsSync(file('public/icon-maskable-512.png')), false)
})
