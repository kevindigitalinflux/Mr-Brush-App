import { isShiftKind, renderShiftAlert, type ShiftKind } from './shiftCopy.ts'

export type NotificationKind = 'complaint' | 'reclean' | 'evening' | 'payroll' | ShiftKind
export type NotificationParams = Record<string, unknown>

const copy = {
  en: {
    complaint: (facility: string, title: string) => ['New complaint: ' + title, `New complaint at ${facility}: ${title}`],
    reclean: (facility: string, zone: string) => ['Reclean requested at ' + zone, `Reclean needed: ${zone} at ${facility}. Open the app to see the note.`],
    recleanEmail: { title: "Reclean requested", body: "A reclean has been requested. Open the app to see what needs doing." },
    greeting: "Hi",
    testEmail: { title: "Test email from Mr Brush & Co", body: "This is the test email you requested. Open the app to manage your notifications." },
    evening: (facility: string) => ['Shift tomorrow', `You have a shift tomorrow at ${facility}. If you can't make it, tell your supervisor.`],
    payroll: (count: number, month: string) => ['Payroll reminder', `Payroll reminder: ${count} ${count === 1 ? 'shift' : 'shifts'} to confirm for ${month}.`],
    facility: 'your site',
    zone: 'your zone',
    complaintTitle: 'New issue',
  },
  es: {
    complaint: (facility: string, title: string) => ['Nueva queja: ' + title, `Nueva queja en ${facility}: ${title}`],
    reclean: (facility: string, zone: string) => ['Se pide volver a limpiar: ' + zone, `Vuelve a limpiar ${zone} en ${facility}. Abre la app para leer la nota.`],
    recleanEmail: { title: "Se pide volver a limpiar", body: "Se ha pedido volver a limpiar. Abre la app para ver qué hay que hacer." },
    greeting: "Hola",
    testEmail: { title: "Correo de prueba de Mr Brush & Co", body: "Este es el correo de prueba que pediste. Abre la app para gestionar tus notificaciones." },
    evening: (facility: string) => ['Turno mañana', `Mañana tienes un turno en ${facility}. Si no puedes ir, avisa a tu supervisor.`],
    payroll: (count: number, month: string) => ['Recordatorio de nómina', `Recordatorio de nómina: ${count} ${count === 1 ? 'turno por confirmar' : 'turnos por confirmar'} de ${month}.`],
    facility: 'tu centro',
    zone: 'tu zona',
    complaintTitle: 'Nuevo problema',
  },
  pt: {
    complaint: (facility: string, title: string) => ['Nova reclamação: ' + title, `Nova reclamação em ${facility}: ${title}`],
    reclean: (facility: string, zone: string) => ['Pedido de nova limpeza: ' + zone, `Volte a limpar ${zone} em ${facility}. Abra a app para ler a nota.`],
    recleanEmail: { title: "Pedido de nova limpeza", body: "Foi pedida uma nova limpeza. Abra a app para ver o que é preciso fazer." },
    greeting: "Olá",
    testEmail: { title: "E-mail de teste da Mr Brush & Co", body: "Este é o e-mail de teste que pediu. Abra a app para gerir as suas notificações." },
    evening: (facility: string) => ['Turno amanhã', `Amanhã tem um turno em ${facility}. Se não puder ir, avise o seu supervisor.`],
    payroll: (count: number, month: string) => ['Lembrete de folha de pagamento', `Lembrete de folha de pagamento: ${count} ${count === 1 ? 'turno para confirmar' : 'turnos para confirmar'} de ${month}.`],
    facility: 'o seu local',
    zone: 'a sua zona',
    complaintTitle: 'Novo problema',
  },
}

function shortText(value: unknown, limit: number, fallback: string) {
  const clean = typeof value === 'string' ? value.replace(/[\r\n\t]/g, ' ').trim() : ''
  return clean ? Array.from(clean).slice(0, limit).join('') : fallback
}

export function renderNotification(kind: NotificationKind, params: NotificationParams, preferred: string | null) {
  const language = preferred === 'es' || preferred === 'pt' ? preferred : 'en'
  if (isShiftKind(kind)) return renderShiftAlert(kind, params, language)
  const words = copy[language]
  const facility = shortText(params.facility, 180, words.facility)
  let text: string[]
  switch (kind) {
    case 'complaint': text = words.complaint(facility, shortText(params.title, 80, words.complaintTitle)); break
    case 'reclean': text = words.reclean(facility, shortText(params.zone, 100, words.zone)); break
    case 'evening': text = words.evening(facility); break
    case 'payroll': {
      const month = typeof params.month === 'string' && /^\d{4}-(0[1-9]|1[0-2])$/.test(params.month) ? params.month : null
      const count = params.count
      if (!month || typeof count !== 'number' || !Number.isSafeInteger(count) || count < 1) throw new Error('invalid_payroll_params')
      const label = new Intl.DateTimeFormat(language, { month: 'long', year: 'numeric', timeZone: 'UTC' })
        .format(new Date(month + '-01T00:00:00Z'))
      text = words.payroll(count, label)
      break
    }
  }
  const [title, body] = text
  return { title, body }
}

/** Renders a cleaner email without interpolating queue parameters. */
export function renderCleanerEmail(preferred: string | null, firstName?: string | null) {
  return renderPersonalEmail('recleanEmail', preferred, firstName)
}

/** Renders a plain staff test message addressed using the stored first name. */
export function renderTestEmail(preferred: string | null, firstName?: string | null) {
  return renderPersonalEmail('testEmail', preferred, firstName)
}

function renderPersonalEmail(kind: 'recleanEmail' | 'testEmail', preferred: string | null, firstName?: string | null) {
  const words = copy[preferred === 'es' || preferred === 'pt' ? preferred : 'en']
  const name = firstName?.trim().split(/\s+/)[0].replace(/\p{Cc}/gu, '').slice(0, 80)
  const message = words[kind]
  return name ? { ...message, body: words.greeting + ' ' + name + ',\n\n' + message.body } : message
}

export { renderAlertText, renderSms } from '../_shared/smsCopy.ts'
