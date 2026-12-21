const installLink = 'https://app.mrbrushandco.co.uk/install'
const smsCopy = {
  install_link: {
    en: 'Mr Brush & Co: install the app on your phone here: {link} Your sign-in ID is {id}.',
    es: 'Mr Brush & Co: instala la app en tu telefono aqui: {link} Tu ID de acceso es {id}.',
    pt: 'Mr Brush & Co: instale a app no seu telefone aqui: {link} O seu ID de acesso e {id}.',
  },
}

/** Renders the same text for review and delivery. */
export function renderSms(kind: keyof typeof smsCopy, params: { display_id: string }, language?: string | null) {
  const locale = language === 'es' || language === 'pt' ? language : 'en'
  return smsCopy[kind][locale].replace('{link}', installLink).replace('{id}', () => params.display_id)
}

export const basicGsm = new Set(Array.from(
  "@£$¥èéùìòÇ\nØø\rÅåΔ_ΦΓΛΩΠΨΣΘΞÆæßÉ !\"#¤%&'()*+,-./0123456789:;<=>?¡ABCDEFGHIJKLMNOPQRSTUVWXYZÄÖÑÜ§¿abcdefghijklmnopqrstuvwxyzäöñüà",
))

/** Rejects content that cannot fit in one basic GSM 03.38 segment. */
export function smsText(content: string): 'sms_not_gsm7' | 'sms_too_long' | null {
  if (!content || Array.from(content).some((character) => !basicGsm.has(character))) return 'sms_not_gsm7'
  return content.length > 160 ? 'sms_too_long' : null
}

type AlertSource = 'complaint' | 'shift_not_started' | 'shift_finished' | 'shift_unfinished'
type AlertLanguage = 'en' | 'es' | 'pt'
type AlertWords = { named: string; plain: string }

const alertCopy: Record<AlertSource, Record<AlertLanguage, AlertWords>> = {
  shift_not_started: {
    en: { named: 'Mr Brush: {name} has not started the {time} shift at {site}. Open the app.',
      plain: 'Mr Brush: a cleaner has not started their shift. Open the app.' },
    es: { named: 'Mr Brush: {name} no ha empezado el turno de las {time} en {site}. Abre la app.',
      plain: 'Mr Brush: una persona no ha empezado su turno. Abre la app.' },
    pt: { named: 'Mr Brush: {name} ainda nao iniciou o turno das {time} em {site}. Abra a app.',
      plain: 'Mr Brush: uma pessoa ainda nao iniciou o turno. Abra a app.' },
  },
  shift_finished: {
    en: { named: 'Mr Brush: {name} finished all zones at {site}. Open the app to review.',
      plain: 'Mr Brush: a cleaner finished all zones. Open the app to review.' },
    es: { named: 'Mr Brush: {name} termino todas las zonas en {site}. Abre la app para revisar.',
      plain: 'Mr Brush: una persona termino todas las zonas. Abre la app para revisar.' },
    pt: { named: 'Mr Brush: {name} terminou todas as zonas em {site}. Abra a app para rever.',
      plain: 'Mr Brush: uma pessoa terminou todas as zonas. Abra a app para rever.' },
  },
  shift_unfinished: {
    en: { named: 'Mr Brush: {name} still has zones open at {site}. Open the app.',
      plain: 'Mr Brush: a cleaner still has zones open. Open the app.' },
    es: { named: 'Mr Brush: {name} aun tiene zonas pendientes en {site}. Abre la app.',
      plain: 'Mr Brush: una persona aun tiene zonas pendientes. Abre la app.' },
    pt: { named: 'Mr Brush: {name} ainda tem zonas por concluir em {site}. Abra a app.',
      plain: 'Mr Brush: uma pessoa ainda tem zonas por concluir. Abra a app.' },
  },
  complaint: {
    en: { named: 'Mr Brush: new client complaint at {site}. Open the app.',
      plain: 'Mr Brush: new client complaint. Open the app.' },
    es: { named: 'Mr Brush: nueva queja de un cliente en {site}. Abre la app.',
      plain: 'Mr Brush: nueva queja de un cliente. Abre la app.' },
    pt: { named: 'Mr Brush: nova reclamacao de um cliente em {site}. Abra a app.',
      plain: 'Mr Brush: nova reclamacao de um cliente. Abra a app.' },
  },
}

/** Keeps a character the basic GSM set can carry; otherwise tries its unaccented letter; otherwise drops it. */
function gsmSafe(value: unknown, limit: number) {
  if (typeof value !== 'string') return ''
  const kept = Array.from(value.replace(/[\r\n\t]+/g, ' ').normalize('NFC')).map((character) => {
    if (basicGsm.has(character)) return character
    const base = character.normalize('NFD').replace(/\p{M}/gu, '')
    return base !== character && Array.from(base).every((letter) => basicGsm.has(letter)) ? base : ''
  })
  return kept.join('').replace(/\s+/g, ' ').trim().slice(0, limit).trim()
}

/** Renders the single-segment text sent when a supervisor missed a complaint or shift alert. Returns null if the data is unusable. */
export function renderAlertText(params: Record<string, unknown>, language?: string | null): string | null {
  const source = params.source_kind
  if (source !== 'complaint' && source !== 'shift_not_started' && source !== 'shift_finished' && source !== 'shift_unfinished') return null
  const alert = params.alert && typeof params.alert === 'object' ? params.alert as Record<string, unknown> : {}
  const locale: AlertLanguage = language === 'es' || language === 'pt' ? language : 'en'
  const words = alertCopy[source][locale]
  const site = gsmSafe(alert.facility, 40)
  const name = gsmSafe(typeof alert.cleaner === 'string' ? alert.cleaner.trim().split(/\s+/)[0] : '', 20)
  const time = typeof alert.start === 'string' && /^\d{2}:\d{2}$/.test(alert.start) ? alert.start : ''
  const needsName = source !== 'complaint'
  const complete = Boolean(site) && (!needsName || Boolean(name)) && (source !== 'shift_not_started' || Boolean(time))
  const text = complete
    ? words.named.replace('{name}', () => name).replace('{site}', () => site).replace('{time}', () => time)
    : words.plain
  return smsText(text) ? words.plain : text
}
