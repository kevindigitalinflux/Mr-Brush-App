export const shiftKinds = ['shift_summary', 'shift_nudge', 'shift_not_started', 'shift_finished', 'shift_unfinished'] as const
export type ShiftKind = typeof shiftKinds[number]
type Language = 'en' | 'es' | 'pt'

const copy = {
  en: {
    today: 'Today’s shifts',
    start: 'Time to start your shift',
    nudge: (site: string, time: string) => `Your shift at ${site} starts at ${time}. Open the app and tap Start my shift.`,
    late: 'Shift not started',
    notStarted: (name: string, site: string, time: string) => `${name} has not started the ${time} shift at ${site}.`,
    finished: 'Shift ready for review',
    done: (name: string, site: string, n: number) => `${name} finished all ${n} zones at ${site}. Review and mark the shift complete.`,
    unfinished: 'Zones still open',
    open: (name: string, site: string, open: number, total: number) => `${name} at ${site}: ${open} of ${total} zones are still open.`,
    timing: (start: string, end: string) => `${start} to ${end}`,
    timedSite: (site: string, time: string) => `${site} at ${time}`,
  },
  es: {
    today: 'Turnos de hoy',
    start: 'Es hora de empezar tu turno',
    nudge: (site: string, time: string) => `Tu turno en ${site} empieza a las ${time}. Abre la app y toca Empezar mi turno.`,
    late: 'Turno sin empezar',
    notStarted: (name: string, site: string, time: string) => `${name} aún no ha empezado el turno de las ${time} en ${site}.`,
    finished: 'Turno listo para revisar',
    done: (name: string, site: string, n: number) => `${name} terminó las ${n} zonas en ${site}. Revisa y marca el turno como completo.`,
    unfinished: 'Zonas pendientes',
    open: (name: string, site: string, open: number, total: number) => `${name} en ${site}: quedan ${open} de ${total} zonas pendientes.`,
    timing: (start: string, end: string) => `${start} a ${end}`,
    timedSite: (site: string, time: string) => `${site} a las ${time}`,
  },
  pt: {
    today: 'Turnos de hoje',
    start: 'Está na hora de iniciar o turno',
    nudge: (site: string, time: string) => `O seu turno em ${site} começa às ${time}. Abra a app e toque em Iniciar o meu turno.`,
    late: 'Turno por iniciar',
    notStarted: (name: string, site: string, time: string) => `${name} ainda não iniciou o turno das ${time} em ${site}.`,
    finished: 'Turno pronto para revisão',
    done: (name: string, site: string, n: number) => `${name} terminou as ${n} zonas em ${site}. Reveja e marque o turno como concluído.`,
    unfinished: 'Zonas por concluir',
    open: (name: string, site: string, open: number, total: number) => `${name} em ${site}: faltam concluir ${open} de ${total} zonas.`,
    timing: (start: string, end: string) => `${start} a ${end}`,
    timedSite: (site: string, time: string) => `${site} às ${time}`,
  },
} satisfies Record<Language, object>

/** Identifies shift-day alerts without changing Stage 2 reminder kinds. */
export function isShiftKind(kind: string): kind is ShiftKind {
  return shiftKinds.some((shiftKind) => shiftKind === kind)
}

function field(value: unknown, limit: number) {
  return typeof value === 'string' ? Array.from(value.replace(/[\r\n\t]/g, ' ').trim()).slice(0, limit).join('') : ''
}

function fields(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' ? value as Record<string, unknown> : {}
}

function count(value: unknown) {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 ? value : 0
}

/** Lists each site and its start time, with a bounded push payload. */
export function eveningShiftSites(language: Language, value: unknown, fallback: string) {
  if (!Array.isArray(value) || !value.length) return fallback
  const sites = value.slice(0, 8).map((row) => {
    const item = fields(row)
    const area = field(item.facility, 50)
    const start = field(item.start, 5)
    return start ? copy[language].timedSite(area, start) : area
  }).join(', ')
  return value.length > 8 ? `${sites} (+${value.length - 8})` : sites
}

/** Formats a short, bounded push and bell message using only scoped SQL data. */
export function renderShiftAlert(kind: ShiftKind, params: Record<string, unknown>, language: Language) {
  const words = copy[language]
  const site = field(params.facility, 100)
  const name = field(params.cleaner, 100)
  const start = field(params.start, 5)
  switch (kind) {
    case 'shift_summary': {
      const shifts = Array.isArray(params.shifts) ? params.shifts : []
      const lines = shifts.slice(0, 8).map((row) => {
        const shift = fields(row)
        return `${field(shift.cleaner, 45)} ${words.timing(field(shift.start, 5), field(shift.end, 5))}, ${field(shift.facility, 45)}`
      })
      if (shifts.length > 8) lines.push(`+${shifts.length - 8}`)
      return { title: words.today, body: lines.join('\n') }
    }
    case 'shift_nudge': return { title: words.start, body: words.nudge(site, start) }
    case 'shift_not_started': return { title: words.late, body: words.notStarted(name, site, start) }
    case 'shift_finished': return { title: words.finished, body: words.done(name, site, count(params.total)) }
    case 'shift_unfinished': return { title: words.unfinished, body: words.open(name, site, count(params.remaining), count(params.total)) }
  }
}
