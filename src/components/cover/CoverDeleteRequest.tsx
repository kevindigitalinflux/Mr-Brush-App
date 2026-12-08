import { useAppUpdateWork } from '../../hooks/useAppUpdateWork'
import { useId, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { deleteCoverRequest, logCoverError } from '../../lib/cover'
import { useTranslation } from '../../lib/useTranslation'
import { coverCard, coverDanger, coverError, coverHeading, coverSecondary } from './coverStyles'

/** Asks for confirmation before deleting an early-stage request. */
export function CoverDeleteRequest({ requestId, disabled }: { requestId: string; disabled: boolean }) {
  const t = useTranslation()
  const navigate = useNavigate()
  const dialog = useRef<HTMLDialogElement>(null)
  const titleId = useId()
  const descriptionId = useId()
  const [saving, setSaving] = useState(false)
  useAppUpdateWork(saving)
  const [error, setError] = useState<'cover_delete_missing' | 'cover_delete_refused' | 'cover_delete_error' | null>(null)

  async function remove() {
    setSaving(true)
    setError(null)
    try {
      await deleteCoverRequest(requestId)
      navigate('/supervisor/absence', { replace: true, state: { showCoverRequests: true } })
    } catch (err) {
      logCoverError('delete cover request', err)
      const code = (err as { code?: unknown } | null)?.code
      setError(code === 'PGRST202' || code === '42883' ? 'cover_delete_missing'
        : code === '42501' ? 'cover_delete_refused' : 'cover_delete_error')
    } finally {
      setSaving(false)
    }
  }

  return (<>
    <button type="button" className={coverDanger} disabled={disabled}
      onClick={() => { setError(null); dialog.current?.showModal() }}>
      {t('cover_delete')}
    </button>
    <dialog ref={dialog} aria-labelledby={titleId} aria-describedby={descriptionId}
      className={`${coverCard} fixed inset-0 m-auto w-[calc(100%_-_2rem)] max-w-md space-y-4 p-6 text-[#1A1C19] backdrop:bg-black/40`}
      onCancel={(event) => { if (saving) event.preventDefault() }}>
      <h2 id={titleId} className={coverHeading}>{t('cover_delete_title')}</h2>
      <p id={descriptionId} className="text-sm">{t('cover_delete_prompt')}</p>
      {error && <p className={coverError} role="alert">{t(error)}</p>}
      <div className="flex flex-wrap justify-end gap-2">
        <button type="button" className={coverSecondary} disabled={saving}
          onClick={() => dialog.current?.close()}>{t('cover_cancel')}</button>
        <button type="button" disabled={saving}
          className="min-h-11 rounded-[8px] bg-[#BA1A1A] px-4 py-2 text-sm font-semibold text-white enabled:hover:bg-[#941414] disabled:opacity-50"
          onClick={() => void remove()}>{t(saving ? 'cover_saving' : 'cover_delete')}</button>
      </div>
    </dialog>
  </>)
}
