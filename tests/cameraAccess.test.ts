import assert from 'node:assert/strict'
import { test } from 'node:test'
import { cameraHelpKind, problemFromError } from '../src/lib/cameraAccess.ts'

const SAFARI_IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1'
const CHROME_IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/126.0.6478.153 Mobile/15E148 Safari/604.1'
const CHROME_PIXEL = 'Mozilla/5.0 (Linux; Android 14; Pixel 8 Pro) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Mobile Safari/537.36'
const IPAD_DESKTOP_MODE = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Safari/605.1.15'

test('camera errors map to the problem the cleaner sees', () => {
  assert.equal(problemFromError('NotAllowedError'), 'blocked')
  assert.equal(problemFromError('SecurityError'), 'blocked')
  assert.equal(problemFromError('NotReadableError'), 'busy')
  assert.equal(problemFromError('NotFoundError'), 'missing')
  assert.equal(problemFromError('SomethingNew'), 'unknown')
})

test('the right browser steps are chosen', () => {
  assert.equal(cameraHelpKind(SAFARI_IPHONE), 'ios-safari')
  assert.equal(cameraHelpKind(CHROME_IPHONE), 'ios-chrome')
  assert.equal(cameraHelpKind(CHROME_PIXEL), 'android')
  assert.equal(cameraHelpKind(IPAD_DESKTOP_MODE, 5), 'ios-safari')
  assert.equal(cameraHelpKind(IPAD_DESKTOP_MODE, 0), 'other')
})
