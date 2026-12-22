import { useEffect, useRef, useState } from 'react'
import { useTranslation } from '../../lib/useTranslation'

type Widget = { render(node: HTMLElement, options: { sitekey: string; callback(token: string): void;
  'expired-callback'(): void; 'error-callback'(): void }): string; remove(id: string): void }
const siteKey = import.meta.env.VITE_TURNSTILE_SITE_KEY as string | undefined

let loader: Promise<Widget> | undefined

function loadWidget() {
  const win = window as Window & { turnstile?: Widget }
  if (win.turnstile) return Promise.resolve(win.turnstile)
  if (!loader) loader = new Promise<Widget>((resolve, reject) => {
    const script = document.createElement('script')
    script.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit'
    script.async = true
    script.onload = () => win.turnstile ? resolve(win.turnstile) : reject(new Error('widget_unavailable'))
    script.onerror = () => reject(new Error('widget_unavailable'))
    document.head.append(script)
  })
  return loader
}

export function TurnstileCheck({ onToken }: { onToken(token: string): void }) {
  const ref = useRef<HTMLDivElement>(null)
  const t = useTranslation()
  const [failed, setFailed] = useState(false)
  useEffect(() => {
    if (!siteKey) return
    let active = true
    let widget: Widget | undefined, id: string | undefined
    void loadWidget().then(api => {
      if (!active || !ref.current) return
      widget = api
      id = api.render(ref.current, { sitekey: siteKey, callback: onToken,
        'expired-callback': () => onToken(''), 'error-callback': () => { onToken(''); setFailed(true) } })
    }).catch(() => { if (active) setFailed(true) })
    return () => { active = false; if (widget && id) widget.remove(id) }
  }, [onToken])
  return <div className="min-w-0 overflow-hidden"><p>{t('invite_challenge')}</p><div ref={ref} />
    {(!siteKey || failed) && <p role="alert">{t('invite_no_shared')}</p>}</div>
}
