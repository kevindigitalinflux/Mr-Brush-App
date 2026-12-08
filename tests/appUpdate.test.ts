import assert from 'node:assert/strict'
import test from 'node:test'
import { appUpdatePolicy, parseAppVersion, shouldCheckOnReturn, versionCheckInterval } from '../src/lib/appUpdatePolicy.ts'
import { getAppUpdateWork, holdAppUpdate, subscribeAppUpdateWork } from '../src/lib/appUpdateWork.ts'

const ready = {
  version: { id: 'new-release', critical: false }, runningId: 'old-release', attempted: false,
  online: true, visible: true, blocked: false, quiet: false,
}

test('safe screens and blank forms apply updates without a prompt', () => {
  for (const screen of ['cleaner Home', 'supervisor Dashboard', 'client Overview', 'login', 'jobs list',
    'empty zone form', 'empty no-photo form', 'clean supervisor form', 'history', 'pay', 'profile', 'guide',
    'evidence viewer', 'persisted offline queue with no active send']) {
    assert.equal(appUpdatePolicy(ready), 'apply', screen)
  }
})

test('unsafe forms defer and media or typing suppresses the notice', () => {
  for (const draft of ['zone note after blur', 'no-photo reason after blur', 'dirty supervisor form',
    'uploading offline queue', 'supervisor save']) {
    assert.equal(appUpdatePolicy({ ...ready, blocked: true }), 'notice', draft)
  }
  for (const draft of ['typing a note', 'typing a reason', 'photo taken', 'video taken', 'camera open',
    'recorder open', 'zone submitting', 'no-photo submitting']) {
    assert.equal(appUpdatePolicy({ ...ready, blocked: true, quiet: true }), 'defer', draft)
  }
})

test('critical updates only strengthen the notice and keep protecting work', () => {
  const critical = { ...ready, version: { ...ready.version, critical: true } }
  assert.equal(appUpdatePolicy(critical), 'apply')
  assert.equal(appUpdatePolicy({ ...critical, blocked: true }), 'critical-notice')
  assert.equal(appUpdatePolicy({ ...critical, blocked: true, quiet: true }), 'defer')
})

test('does nothing offline, hidden, on the current build, or after an attempt for that build', () => {
  assert.equal(appUpdatePolicy({ ...ready, online: false }), 'idle')
  assert.equal(appUpdatePolicy({ ...ready, visible: false }), 'idle')
  assert.equal(appUpdatePolicy({ ...ready, attempted: true }), 'idle')
  assert.equal(appUpdatePolicy({ ...ready, runningId: ready.version.id }), 'idle')
  assert.equal(appUpdatePolicy({ ...ready, version: null }), 'idle')
})

test('a long return triggers a fresh check without overriding a still-open draft', () => {
  assert.equal(versionCheckInterval, 600_000)
  assert(!shouldCheckOnReturn(300_000, 1_000))
  assert(shouldCheckOnReturn(300_001, 1_000))
  assert(shouldCheckOnReturn(1_000, 900_001))
  assert.equal(appUpdatePolicy({ ...ready, visible: false }), 'idle')
  assert.equal(appUpdatePolicy(ready), 'apply')
  assert.equal(appUpdatePolicy({ ...ready, blocked: true }), 'notice')
})

test('only accepts a well-formed build marker', () => {
  const version = { id: '2026-12-08T13:00:00.000Z', critical: false }
  assert.deepEqual(parseAppVersion(version), version)
  for (const value of [null, {}, { id: '', critical: false }, { id: 'a b', critical: false },
    { id: 'build', critical: 'true' }]) assert.equal(parseAppVersion(value), null)
})

test('a draft or upload remains protected when another hold finishes', () => {
  const states: number[] = []
  const unsubscribe = subscribeAppUpdateWork(() => states.push(getAppUpdateWork()))
  const releaseSave = holdAppUpdate()
  const releasePhoto = holdAppUpdate(true)
  releaseSave()
  releasePhoto()
  releasePhoto()
  unsubscribe()
  assert.deepEqual(states, [1, 2, 2, 0])
})
