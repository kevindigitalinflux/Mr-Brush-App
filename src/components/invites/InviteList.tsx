import { useState } from 'react'
import { useTranslation } from '../../lib/useTranslation'
import { inviteRpc } from '../../lib/staffInvites'

export type InviteRow = { id: string; kind: string; label: string | null; state: string; uses: number; max_uses: number;
  expires_at: string; signups: string[]; phone_differs_from_pool: boolean; target_name?: string; target_display_id?: string }

export function InviteList({ rows, shared, onChanged }: { rows: InviteRow[]; shared: boolean; onChanged(): void }) {
  const t = useTranslation()
  const [busy, setBusy] = useState<string>()
  const [error, setError] = useState(false)
  if (!rows.length) return <p className="text-sm text-[#737874]">{t('invite_empty')}</p>
  return <div className="space-y-3">
    {[...rows].sort((a,b) => Number(b.state === 'active') - Number(a.state === 'active')).map(row => <div key={row.id} className="space-y-2 rounded-xl border border-[#D0CFCA] p-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="font-semibold">{row.label ?? row.target_name ?? t(row.kind === 'shared' ? 'invite_shared' : row.kind === 'reset' ? 'invite_reset' : 'invite_personal')}</p>
        <span className="rounded-full bg-[#E4EAE3] px-2 py-1 text-xs text-[#2F4A3D]">{t('invite_' + row.state)}</span>
      </div>
      <p className="text-sm text-[#434B4D]">{row.uses}/{row.max_uses} · {t('invite_expiry_label')} {new Date(row.expires_at).toLocaleString()}</p>
      {!!row.signups?.length && <p className="text-sm">{row.signups.join(', ')}</p>}
      {row.phone_differs_from_pool && <p className="text-sm text-[#434B4D]">{t('invite_pool_mismatch')}</p>}
      {row.state === 'active' && (row.kind !== 'shared' || shared) && <button className="min-h-12 rounded-xl border border-[#D0CFCA] px-3 text-sm font-semibold" type="button" disabled={!!busy} onClick={() => {
        setBusy(row.id); setError(false)
        void inviteRpc('supervisor_cancel_staff_invite', { p_invite_id: row.id })
          .then(onChanged).catch(() => setError(true)).finally(() => setBusy(undefined))
      }}>{t(row.kind === 'shared' ? 'invite_off' : 'invite_cancel')}</button>}
    </div>)}
    {error && <p role="alert">{t('invite_error')}</p>}
  </div>
}
