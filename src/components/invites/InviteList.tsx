import { useState } from 'react'
import { useTranslation } from '../../lib/useTranslation'
import { inviteRpc } from '../../lib/staffInvites'
import { invitePrimary } from './styles'

export type InviteRow = { id: string; kind: string; label: string | null; state: string; uses: number; max_uses: number;
  expires_at: string; signups: string[]; phone_differs_from_pool: boolean; target_name?: string; target_display_id?: string }

function canDelete(row: InviteRow, shared: boolean) {
  return ['cancelled', 'expired'].includes(row.state) && !row.signups?.length && (row.kind !== 'shared' || shared)
}

export function InviteList({ rows, shared, onChanged, allRows }: { rows: InviteRow[]; shared: boolean; onChanged(): void; allRows?: InviteRow[] }) {
  const t = useTranslation()
  const [busy, setBusy] = useState<string>()
  const [confirm, setConfirm] = useState<string>()
  const [error, setError] = useState<"cancel" | "delete" | "clear">()
  const [message, setMessage] = useState('')
  const eligibleCount = allRows?.filter(row => canDelete(row, shared)).length ?? 0
  async function action(id: string, mode: 'cancel' | 'delete' | 'clear') {
    setBusy(id); setError(undefined); setMessage('')
    try {
      if (mode === 'clear') {
        const removed = await inviteRpc<number>('supervisor_clear_staff_invites')
        setMessage(t('invite_cleared').replace('{count}', String(removed)))
      } else {
        await inviteRpc(mode === 'delete' ? 'supervisor_delete_staff_invite' : 'supervisor_cancel_staff_invite', { p_invite_id: id })
        if (mode === 'delete') setMessage(t('invite_deleted'))
      }
      setConfirm(undefined)
      onChanged()
    } catch (err) { console.error('Invite action failed', mode, err); setError(mode); onChanged() }
    finally { setBusy(undefined) }
  }
  const secondary = 'min-h-12 rounded-xl border border-[#D0CFCA] px-3 text-sm font-semibold'
  return <div className="space-y-3">
    {!rows.length && <p className="text-sm text-[#737874]">{t('invite_empty')}</p>}
    {[...rows].sort((a,b) => Number(b.state === 'active') - Number(a.state === 'active')).map(row => <div key={row.id} className="space-y-2 rounded-xl border border-[#D0CFCA] p-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="font-semibold">{row.label ?? row.target_name ?? t(row.kind === 'shared' ? 'invite_shared' : row.kind === 'reset' ? 'invite_reset' : 'invite_personal')}</p>
        <span className="rounded-full bg-[#E4EAE3] px-2 py-1 text-xs text-[#2F4A3D]">{t('invite_' + row.state)}</span>
      </div>
      <p className="text-sm text-[#434B4D]">{row.uses}/{row.max_uses} · {t('invite_expiry_label')} {new Date(row.expires_at).toLocaleString()}</p>
      {!!row.signups?.length && <><p className="text-sm">{row.signups.join(', ')}</p><p className="text-sm font-semibold">{t('invite_kept_record')}</p></>}
      {row.phone_differs_from_pool && <p className="text-sm text-[#434B4D]">{t('invite_pool_mismatch')}</p>}
      {row.state === 'active' && (row.kind !== 'shared' || shared) && <button className={secondary} type="button" disabled={!!busy} onClick={() => void action(row.id, 'cancel')}>{t(row.kind === 'shared' ? 'invite_off' : 'invite_cancel')}</button>}
      {canDelete(row, shared) && confirm !== row.id && <button type="button" className={secondary} disabled={!!busy} onClick={() => setConfirm(row.id)}>{t('invite_delete')}</button>}
      {canDelete(row, shared) && confirm === row.id && <div className="space-y-2" role="group" aria-label={t('invite_delete_confirm')}>
        <p>{t('invite_delete_confirm')}</p>
        <button type="button" className={invitePrimary} disabled={!!busy} onClick={() => void action(row.id, 'delete')}>{t('invite_delete')}</button>
        <button type="button" className={secondary} onClick={() => setConfirm(undefined)}>{t('invite_close')}</button>
      </div>}
    </div>)}
    {allRows && <div className="space-y-2">
      {confirm === 'clear' ? <>
        <p>{t('invite_clear_confirm').replace('{count}', String(eligibleCount))}</p>
        <button type="button" className={invitePrimary} disabled={!!busy} onClick={() => void action('clear', 'clear')}>{t('invite_clear_spent')}</button>
        <button className={secondary} type="button" onClick={() => setConfirm(undefined)}>{t('invite_close')}</button>
      </> : <button type="button" className={secondary} disabled={!!busy} onClick={() => setConfirm('clear')}>{t('invite_clear_spent')}</button>}
    </div>}
    {message && <p role="status">{message}</p>}
    {error && <p role="alert">{t(error === 'cancel' ? 'invite_error' : 'invite_delete_error')}</p>}
  </div>
}
