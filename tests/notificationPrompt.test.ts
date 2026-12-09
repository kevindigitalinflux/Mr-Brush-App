import assert from 'node:assert/strict'
import test from 'node:test'
import { day, notificationPromptPolicy } from '../src/lib/notificationPromptPolicy.ts'

const now = 1_900_000_000_000
const eligible = {
  role: 'cleaner', home: true, online: true, setupReady: true, task: false,
  availability: 'ready', state: 'off', now,
} as const

test('a new cleaner or supervisor can use the prompt on Home, even when working today', () => {
  assert.equal(notificationPromptPolicy(eligible), 'enable')
  assert.equal(notificationPromptPolicy({ ...eligible, role: 'supervisor' }), 'enable')
  const cleanerWorkingToday = { ...eligible, shiftToday: true }
  assert.equal(notificationPromptPolicy(cleanerWorkingToday), 'enable')
})

test('disconnected device is prompted again at exactly 24 hours', () => {
  assert.equal(notificationPromptPolicy({ ...eligible, daily: now - day + 1 }), null)
  assert.equal(notificationPromptPolicy({ ...eligible, daily: now - day }), 'enable')
  assert.equal(notificationPromptPolicy({ ...eligible, daily: now - 2 * day }), 'enable')
})

test('browser permission denial shows guidance only, at most once per week', () => {
  assert.equal(notificationPromptPolicy({ ...eligible, availability: 'blocked' }), 'blocked')
  assert.equal(notificationPromptPolicy({ ...eligible, availability: 'blocked', blocked: now - 7 * day + 1 }), null)
  assert.equal(notificationPromptPolicy({ ...eligible, availability: 'blocked', blocked: now - 7 * day }), 'blocked')
})

test('a regular iPhone tab routes to install help', () => {
  assert.equal(notificationPromptPolicy({ ...eligible, availability: 'install' }), 'install')
})

test('connected, offline, unsupported, signed-out, client, setup, deep link, task and check failure stay hidden', () => {
  for (const input of [
    { ...eligible, state: 'unverified' as const }, { ...eligible, state: 'received' as const },
    { ...eligible, state: undefined }, { ...eligible, online: false }, { ...eligible, task: true },
    { ...eligible, home: false }, { ...eligible, setupReady: false },
    { ...eligible, availability: 'unsupported' as const }, { ...eligible, role: 'client' }, { ...eligible, role: undefined },
  ]) assert.equal(notificationPromptPolicy(input), null)
})
