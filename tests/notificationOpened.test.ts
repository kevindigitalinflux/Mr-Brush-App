import assert from 'node:assert/strict'
import test from 'node:test'
import { openedIdFromMessage, openedIdFromSearch, searchWithoutOpenedId } from '../src/lib/notificationOpened.ts'

const id = '11111111-2222-4333-8444-555555555555'

test('only a well-formed alert id is read from the address', () => {
  assert.equal(openedIdFromSearch('?n=' + id), id)
  assert.equal(openedIdFromSearch('?x=1&n=' + id), id)
  for (const search of ['', '?n=', '?n=abc', '?n=' + id + 'x', '?n=1;drop table', '?m=' + id]) {
    assert.equal(openedIdFromSearch(search), null)
  }
})

test('removing the alert id keeps the other parameters', () => {
  assert.equal(searchWithoutOpenedId('?n=' + id), '')
  assert.equal(searchWithoutOpenedId('?a=1&n=' + id + '&b=2'), '?a=1&b=2')
  assert.equal(searchWithoutOpenedId(''), '')
})

test('only the service worker message shape is accepted', () => {
  assert.equal(openedIdFromMessage({ type: 'MR_BRUSH_NOTIFICATION_OPENED', id }), id)
  for (const data of [null, undefined, 'x', {}, { type: 'OTHER', id }, { type: 'MR_BRUSH_NOTIFICATION_OPENED', id: 'bad' },
    { type: 'MR_BRUSH_NOTIFICATION_OPENED', id: 5 }]) {
    assert.equal(openedIdFromMessage(data), null)
  }
})
