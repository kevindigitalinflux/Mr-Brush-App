const text = {
  en: { title: 'Test notification', body: 'This is a test from Mr Brush & Co.' },
  es: { title: 'Notificación de prueba', body: 'Esta es una prueba de Mr Brush & Co.' },
  pt: { title: 'Notificação de teste', body: 'Esta é uma notificação de teste da Mr Brush & Co.' },
}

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

export function testPushCopy(language: string, role: string, owner: string) {
  const locale = language === 'es' || language === 'pt' ? language : 'en'
  return { ...text[locale], owner, kind: 'test', path: role === 'supervisor' ? '/supervisor/profile' : '/cleaner/profile' }
}
