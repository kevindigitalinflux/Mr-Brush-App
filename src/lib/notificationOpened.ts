const queueId = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/** Reads the alert id the service worker added to the address when a phone notification was tapped. */
export function openedIdFromSearch(search: string): string | null {
  const id = new URLSearchParams(search).get('n')
  return id && queueId.test(id) ? id : null
}

/** Returns the query string without the alert id, keeping any other parameters. */
export function searchWithoutOpenedId(search: string): string {
  const params = new URLSearchParams(search)
  params.delete('n')
  const rest = params.toString()
  return rest ? '?' + rest : ''
}

/** Recognises the message the service worker sends to an already-open window. */
export function openedIdFromMessage(data: unknown): string | null {
  if (!data || typeof data !== 'object') return null
  const message = data as { type?: unknown; id?: unknown }
  return message.type === 'MR_BRUSH_NOTIFICATION_OPENED' && typeof message.id === 'string' && queueId.test(message.id)
    ? message.id : null
}
