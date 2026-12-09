import { useEffect, useState } from 'react'
import { useApp } from '../../context/AppContext'
import { supabase } from '../../lib/supabase'
import { useTranslation } from '../../lib/useTranslation'
import { setupCard, setupTitle } from './styles'

const statuses = ['pending', 'sending', 'sent', 'dropped', 'failed'] as const
type Health = Record<(typeof statuses)[number], number> & {
  oldest_pending_seconds: number | null
  oldest_due_seconds: number | null
  last_tick_seconds: number | null
}

/** Shows aggregate queue health only when the server authorises this supervisor. */
export function NotificationQueueHealth({ id }: { id: string }) {
  const { isOnline, language } = useApp()
  const t = useTranslation()
  const [health, setHealth] = useState<Health | null>(null)

  useEffect(() => {
    if (!isOnline) return
    const controller = new AbortController()
    async function load() {
      const { data, error } = await supabase.rpc('notification_queue_health').abortSignal(controller.signal)
      if (!controller.signal.aborted) setHealth(error ? null : data as Health | null)
    }
    void load()
    const timer = window.setInterval(() => { void load() }, 60_000)
    return () => { controller.abort(); window.clearInterval(timer) }
  }, [id, isOnline])

  if (!health || !isOnline) return null
  const formatter = new Intl.NumberFormat(language)
  const age = (seconds: number | null) => seconds === null ? '—' : t('notification_queue_minutes')
    .replace('{n}', formatter.format(Math.max(0, Math.floor(seconds / 60))))
  return (
    <section className={setupCard}>
      <h2 className={setupTitle}>{t('notification_queue_title')}</h2>
      <dl className="grid grid-cols-2 gap-x-4 gap-y-2 text-sm">
        {statuses.map((status) => <div key={status} className="flex justify-between gap-2">
          <dt>{t('notification_queue_' + status)}</dt>
          <dd>{formatter.format(health[status])}</dd>
        </div>)}
      </dl>
      <p className="text-sm">{t('notification_queue_oldest').replace('{age}', age(health.oldest_pending_seconds))}</p>
      {health.oldest_due_seconds !== null && <p className="text-sm text-[#BA1A1A]">
        {t('notification_queue_overdue').replace('{age}', age(health.oldest_due_seconds))}
      </p>}
      {(health.last_tick_seconds === null || health.last_tick_seconds >= 300) && <p role="status" className="text-sm text-[#BA1A1A]">
        {t('notification_queue_schedule_stale')}
      </p>}
    </section>
  )
}
