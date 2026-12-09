export { safePushEndpoint } from '../_shared/pushEndpoint.ts'

const text = {
  en: { title: 'Test notification', body: 'This is a test from Mr Brush & Co.' },
  es: { title: 'Notificación de prueba', body: 'Esta es una prueba de Mr Brush & Co.' },
  pt: { title: 'Notificação de teste', body: 'Esta é uma notificação de teste da Mr Brush & Co.' },
}

export function testPushCopy(language: string, role: string, owner: string) {
  const locale = language === 'es' || language === 'pt' ? language : 'en'
  return { ...text[locale], owner, kind: 'test', path: role === 'supervisor' ? '/supervisor/profile' : '/cleaner/profile' }
}
