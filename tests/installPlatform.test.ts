import assert from 'node:assert/strict'
import test from 'node:test'
import { detectPlatform, inAppBrowser } from '../src/lib/installPlatform.ts'

const apple = 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko)'
const mobile = ' Mobile/15E148'
const mac = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Safari/605.1.15'
const pixel = 'Mozilla/5.0 (Linux; Android 14; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/125.0.0.0 Mobile Safari/537.36'

test('identifies install platforms and embedded browsers from representative device UAs', () => {
  const cases = [
    ['Pixel Chrome', pixel, 'Linux armv8l', 5, 'android', null],
    ['Samsung Internet', pixel.replace('Chrome/', 'SamsungBrowser/25.0 Chrome/'), 'Linux armv8l', 5, 'android', null],
    ['Android Firefox', 'Mozilla/5.0 (Android 14; Mobile; rv:126.0) Gecko/126.0 Firefox/126.0', 'Linux armv8l', 5, 'android', null],
    ['iPhone Safari', apple + ' Version/17.5' + mobile + ' Safari/604.1', 'iPhone', 5, 'ios', null],
    ['iPhone Chrome', apple + ' CriOS/125.0.6422.51' + mobile + ' Safari/604.1', 'iPhone', 5, 'ios', null],
    ['iPhone Firefox', apple + ' FxiOS/126.0' + mobile, 'iPhone', 5, 'ios', null],
    ['iPhone Instagram', apple + mobile + ' Instagram 336.0.0.0.77', 'iPhone', 5, 'ios', 'ios-webview'],
    ['iPhone Facebook', apple + mobile + ' Safari/604.1 [FBAN/FBIOS;FBAV/465.0.0.32.104;]', 'iPhone', 5, 'ios', 'ios-webview'],
    ['iPhone embedded WebKit', apple + mobile, 'iPhone', 5, 'ios', 'ios-webview'],
    ['iPadOS desktop mode', mac, 'MacIntel', 5, 'ios', null],
    ['Windows Chrome', 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/125.0.0.0 Safari/537.36', 'Win32', 0, 'desktop', null],
    ['Mac Safari', mac, 'MacIntel', 0, 'desktop', null],
    ['Android WebView', pixel.replace('Pixel 7)', 'Pixel 7; wv)'), 'Linux armv8l', 5, 'android', 'android-webview'],
  ] as const
  for (const [name, ua, platform, touches, expectedPlatform, expectedBrowser] of cases) {
    assert.equal(detectPlatform(ua, platform, touches), expectedPlatform, name)
    assert.equal(inAppBrowser(ua), expectedBrowser, name)
  }
  for (const marker of ['FBAN', 'FBAV', 'Instagram', 'TikTok', 'musical_ly', 'Snapchat', 'Line/']) {
    assert.equal(inAppBrowser(pixel + ' ' + marker), 'android-webview', marker)
    assert.equal(inAppBrowser(apple + ' Safari/604.1 ' + marker), 'ios-webview', marker)
  }
})
