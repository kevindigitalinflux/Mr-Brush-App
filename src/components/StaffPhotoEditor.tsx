import { useEffect, useRef, useState, type ChangeEvent, type FormEvent } from 'react'
import { shrinkAvatar } from '../lib/shrinkAvatar'
import { downloadStaffPhoto, readStaffPhotoPath, saveStaffPhoto } from '../lib/staffPhotos'
import { useTranslation } from '../lib/useTranslation'
import { StaffAvatar } from './StaffAvatar'

const choiceClass = 'inline-flex min-h-11 cursor-pointer items-center rounded-[8px] border border-[#D0CFCA] px-4 text-sm font-semibold focus-within:ring-2 focus-within:ring-[#2F4A3D] has-disabled:opacity-50'

/** Previews a cropped image and records consent after the replacement upload. */
export function StaffPhotoEditor({ companyId, profileId, name, supervisor = false }: {
  companyId: string; profileId: string; name: string; supervisor?: boolean
}) {
  const t = useTranslation()
  const mounted = useRef(false)
  const [current, setCurrent] = useState<{ url: string | null; failed: boolean }>()
  const [draft, setDraft] = useState<{ blob: Blob; url: string } | null>(null)
  const [revision, setRevision] = useState(0)
  const [consent, setConsent] = useState(false)
  const [busy, setBusy] = useState(false)
  const [saved, setSaved] = useState(false)
  const [error, setError] = useState<'staff_photo_invalid' | 'staff_photo_save_error' | null>(null)

  useEffect(() => {
    mounted.current = true
    return () => { mounted.current = false }
  }, [])
  useEffect(() => {
    if (draft) return () => URL.revokeObjectURL(draft.url)
  }, [draft])
  useEffect(() => {
    const controller = new AbortController()
    let url: string | null = null
    async function load() {
      try {
        const path = await readStaffPhotoPath(profileId)
        const blob = path && await downloadStaffPhoto(path, controller.signal)
        if (controller.signal.aborted) return
        url = blob ? URL.createObjectURL(blob) : null
        setCurrent({ url, failed: false })
      } catch (err) {
        if (!controller.signal.aborted) {
          console.error('Could not load the profile photo', err)
          setCurrent({ url: null, failed: true })
        }
      }
    }
    void load()
    return () => {
      controller.abort()
      if (url) URL.revokeObjectURL(url)
    }
  }, [profileId, revision])

  async function choose(event: ChangeEvent<HTMLInputElement>) {
    const file = event.currentTarget.files?.[0]
    event.currentTarget.value = ''
    if (!file) return
    setError(null)
    setSaved(false)
    setConsent(false)
    setDraft(null)
    setBusy(true)
    try {
      const blob = await shrinkAvatar(file)
      if (mounted.current) setDraft({ blob, url: URL.createObjectURL(blob) })
    } catch (err) {
      console.error('Could not prepare the profile photo', err)
      if (mounted.current) setError('staff_photo_invalid')
    } finally {
      if (mounted.current) setBusy(false)
    }
  }

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!draft || busy || (supervisor && !consent)) return
    setBusy(true)
    setError(null)
    try {
      await saveStaffPhoto(companyId, profileId, draft.blob)
      setDraft(null)
      setConsent(false)
      setSaved(true)
      setRevision((value) => value + 1)
    } catch (err) {
      console.error('Could not save the profile photo', err)
      setError('staff_photo_save_error')
    } finally {
      setBusy(false)
    }
  }

  return (
    <form onSubmit={save} className="space-y-4 rounded-[12px] border border-[#D0CFCA] bg-white p-5">
      <div className="flex items-center gap-4">
        <StaffAvatar name={name} url={draft?.url ?? current?.url} size="h-20 w-20" />
        <div className="min-w-0 space-y-1">
          <h2 className="font-['Poppins',sans-serif] text-base font-semibold">{t('staff_photo')}</h2>
          {supervisor && <p className="break-words text-sm">{name}</p>}
          {!current && <p role="status" className="text-sm text-[#434B4D]">{t('loading')}</p>}
          {current?.failed && <p role="status" className="text-sm text-[#BA1A1A]">{t('staff_photo_load_error')}</p>}
          {saved && <p role="status" className="text-sm text-[#2F4A3D]">{t('staff_photo_saved')}</p>}
        </div>
      </div>
      {!supervisor && <p className="text-sm text-[#434B4D]">{t('staff_self_consent')}</p>}
      <div className="flex flex-wrap gap-2">
        <label className={choiceClass}>{t('staff_take_photo')}
          <input className="sr-only" type="file" accept="image/*" capture={supervisor ? 'environment' : 'user'}
            disabled={busy} onChange={(event) => void choose(event)} />
        </label>
        <label className={choiceClass}>{t('staff_choose_photo')}
          <input className="sr-only" type="file" accept="image/*" disabled={busy}
            onChange={(event) => void choose(event)} />
        </label>
      </div>
      {supervisor && draft && (
        <label className="flex items-start gap-2 text-sm">
          <input className="mt-1 shrink-0 accent-[#2F4A3D]" type="checkbox" checked={consent} required disabled={busy}
            onChange={(event) => setConsent(event.currentTarget.checked)} />
          {t('staff_supervisor_consent')}
        </label>
      )}
      {error && <p role="alert" className="text-sm text-[#BA1A1A]">{t(error)}</p>}
      <button type="submit" disabled={busy || !draft || (supervisor && !consent)}
        className="min-h-11 rounded-[8px] bg-[#1A1C19] px-4 text-sm font-semibold text-white disabled:opacity-40">
        {t(busy ? 'loading' : 'staff_save_photo')}
      </button>
    </form>
  )
}
