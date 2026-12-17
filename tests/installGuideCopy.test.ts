import assert from 'node:assert/strict'
import test from 'node:test'
import { strings } from '../src/lib/i18n/index.ts'

test('Spanish and Portuguese install guide copy contains no English placeholders', () => {
  const sharedPlatformNames = new Set(['install_visual_iphone', 'install_visual_android'])
  for (const locale of ['es', 'pt'] as const) {
    for (const [key, english] of Object.entries(strings.en)) {
      if (!key.startsWith('install_')) continue
      const translation = strings[locale][key]
      assert.ok(translation?.trim(), `${locale} is missing ${key}`)
      assert.doesNotMatch(translation, /\[[^\]]*\]/u, `${locale} contains a placeholder in ${key}`)
      if (!sharedPlatformNames.has(key)) assert.notEqual(translation, english, `${locale} still uses English in ${key}`)
    }
  }
})
