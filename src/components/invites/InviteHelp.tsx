import { useState } from 'react'
import { useApp } from '../../context/AppContext'
import { useTranslation } from '../../lib/useTranslation'

export function InviteHelp({ kind }: { kind: 'personal' | 'shared' | 'reset' }) {
  const { user } = useApp()
  const t = useTranslation()
  const key = 'mr-brush-invite-help:' + user?.id + ':' + kind
  const [open, setOpen] = useState(() => {
    try { return localStorage.getItem(key) === 'true' } catch { return false }
  })
  return <details className="rounded-xl border border-[#D0CFCA] bg-[#F4F4EE] p-3" open={open}>
    <summary className="min-h-12 cursor-pointer py-3 font-semibold" onClick={event => {
      event.preventDefault()
      const next = !open
      setOpen(next)
      try { localStorage.setItem(key, String(next)) } catch { /* storage unavailable */ }
    }}>{t('invite_how')}</summary>
    <div className="space-y-2 text-sm">
      <h3 className="font-bold">{t('invite_how_for')}</h3><p>{t('invite_how_' + kind)}</p>
      <h3 className="font-bold">{t('invite_how_steps')}</h3><ol className="list-decimal pl-5"><li>{t('invite_how_copy')}</li></ol>
      <h3 className="font-bold">{t('invite_how_when')}</h3><p>{t('invite_how_safe')}</p>
      <h3 className="font-bold">{t('invite_how_next')}</h3><p>{t(kind === 'reset' ? 'invite_how_after_reset' : 'invite_how_after')}</p>
    </div>
  </details>
}
