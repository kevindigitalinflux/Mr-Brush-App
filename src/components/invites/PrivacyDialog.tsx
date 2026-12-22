import { useEffect, useRef, type RefObject } from 'react'
import { useTranslation } from '../../lib/useTranslation'
import { holdAppUpdate } from '../../lib/appUpdateWork'
import { PrivacyContent } from './PrivacyContent'

export function PrivacyDialog({ close, returnFocus }: { close(): void; returnFocus: RefObject<HTMLButtonElement | null> }) {
  const ref = useRef<HTMLDialogElement>(null)
  const t = useTranslation()
  useEffect(() => {
    const dialog = ref.current
    const release = holdAppUpdate()
    const opener = returnFocus.current
    dialog?.showModal()
    return () => { dialog?.close(); release(); opener?.focus() }
  }, [returnFocus])
  return <dialog ref={ref} aria-label={t('invite_privacy')} onCancel={event => { event.preventDefault(); close() }}
    className="m-auto max-h-[85dvh] w-[92vw] max-w-xl rounded-xl bg-white text-[#1A1C19] backdrop:bg-black/50">
    <div className="sticky top-0 flex justify-end bg-white p-3">
      <button type="button" autoFocus onClick={close} aria-label={t('invite_close')} className="min-h-12 min-w-12 rounded-lg border text-xl">×</button>
    </div>
    <article className="space-y-4 px-5 pb-6"><PrivacyContent /></article>
  </dialog>
}
