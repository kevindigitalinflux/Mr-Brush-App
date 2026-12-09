export function safePushEndpoint(input: unknown) {
  if (typeof input !== 'string' || input.length > 4096 || !input.startsWith('https://') || /[\s\\]/.test(input)) return null
  let url: URL
  try {
    url = new URL(input)
  } catch {
    return null
  }
  if (url.username || url.password || url.port || url.hash || url.pathname === '/') return null
  const allowed = url.hostname === 'fcm.googleapis.com' || /^(?:[a-z0-9-]+\.)+push\.apple\.com$/.test(url.hostname)
    || url.hostname === 'updates.push.services.mozilla.com' || /^[a-z0-9-]+\.notify\.windows\.com$/.test(url.hostname)
  return allowed ? input : null
}
