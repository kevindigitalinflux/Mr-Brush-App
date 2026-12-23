import { useEffect, useRef, useState, type ChangeEvent, type FormEvent } from 'react'
import { useProfilePhoto } from '../context/profilePhoto'
import { shrinkAvatar } from '../lib/shrinkAvatar'
import { downloadStaffPhoto, readMyProfilePhotoPath, readStaffPhotoPath, saveStaffPhoto, StaffPhotoTooLargeError } from '../lib/staffPhotos'
import { useTranslation } from '../lib/useTranslation'
import { StaffAvatar } from './StaffAvatar'
import { useAppUpdateWork } from '../hooks/useAppUpdateWork'
import { holdAppUpdate } from '../lib/appUpdateWork'

const choiceClass = 'inline-flex min-h-11 cursor-pointer items-center rounded-[8px] border border-[#D0CFCA] px-4 text-sm font-semibold focus-within:ring-2 focus-within:ring-[#2F4A3D] has-disabled:opacity-50'

/** Previews a cropped image and registers its stored version after upload. */
export function StaffPhotoEditor({ companyId, profileId, name, roleLabel, supervisor: editingCleaner = false, onSaved }: {
  companyId: string; profileId: string; name: string; roleLabel?: string; supervisor?: boolean; onSaved?: () => void
}) {
  const t = useTranslation()
  const { update: updateHeaderPhoto } = useProfilePhoto()
  const mounted = useRef(false)
  const [current, setCurrent] = useState<{ url: string | null; failed: boolean }>()
  const [draft, setDraft] = useState<{ blob: Blob; url: string } | null>(null)
  const [revision, setRevision] = useState(0)
  const [busy, setBusy] = useState(false)
  useAppUpdateWork(false, busy || !!draft)
  const [saved, setSaved] = useState(false)
  const [error, setError] = useState<'staff_photo_invalid' | 'staff_photo_save_error' | 'staff_photo_too_large' | null>(null)
  const choosePhotoLabel = editingCleaner ? 'staff_choose_photo' : current?.url ? 'profile_change_photo' : 'profile_add_photo'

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
        const path = editingCleaner ? await readStaffPhotoPath(profileId) : await readMyProfilePhotoPath()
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
  }, [editingCleaner, profileId, revision])

  async function choose(event: ChangeEvent<HTMLInputElement>) {
    const file = event.currentTarget.files?.[0]
    event.currentTarget.value = ''
    if (!file) return
    setError(null)
    setSaved(false)
    setDraft(null)
    setBusy(true)
    const releaseUpdate = holdAppUpdate(true)
    try {
      const blob = await shrinkAvatar(file)
      if (mounted.current) setDraft({ blob, url: URL.createObjectURL(blob) })
    } catch (err) {
      console.error('Could not prepare the profile photo', err)
      if (mounted.current) setError('staff_photo_invalid')
    } finally {
      if (mounted.current) setBusy(false)
      releaseUpdate()
    }
  }

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!draft || busy) return
    setBusy(true)
    const releaseUpdate = holdAppUpdate(true)
    setError(null)
    try {
      await saveStaffPhoto(companyId, profileId, draft.blob)
      if (!editingCleaner) updateHeaderPhoto(profileId, draft.blob)
      setDraft(null)
      setSaved(true)
      setRevision((value) => value + 1)
      onSaved?.()
    } catch (err) {
      console.error('Could not save the profile photo', err)
      setError(err instanceof StaffPhotoTooLargeError ? 'staff_photo_too_large' : 'staff_photo_save_error')
    } finally {
      setBusy(false)
      releaseUpdate()
    }
  }

  return (
    <form onSubmit={save} className="space-y-4 rounded-[12px] border border-[#D0CFCA] bg-white p-5">
      <div className="flex items-center gap-4">
        <StaffAvatar name={name} url={draft?.url ?? current?.url} size="h-20 w-20" />
        <div className="min-w-0 space-y-1">
          <h2 className="break-words font-['Poppins',sans-serif] text-base font-semibold">
            {editingCleaner ? t('staff_photo') : name || t('profile_name_unavailable')}
          </h2>
          {editingCleaner && <p className="break-words text-sm">{name}</p>}
          {roleLabel && <p className="text-sm text-[#434B4D]">{roleLabel}</p>}
          {!current && <p role="status" className="text-sm text-[#434B4D]">{t('loading')}</p>}
          {current?.failed && <p role="status" className="text-sm text-[#BA1A1A]">{t('staff_photo_load_error')}</p>}
          {saved && <p role="status" className="text-sm text-[#2F4A3D]">{t('staff_photo_saved')}</p>}
        </div>
      </div>
      {!editingCleaner && <div className="space-y-2 text-sm text-[#434B4D]"><p>{t('staff_photo_guidance')}</p><p className="font-semibold">{t('staff_photo_example')}</p></div>}
      <div className="flex flex-wrap gap-2">
        <label className={choiceClass}>{t('staff_take_photo')}
          <input className="sr-only" type="file" accept="image/*" capture={editingCleaner ? 'environment' : 'user'}
            disabled={busy} onChange={(event) => void choose(event)} />
        </label>
        <label className={choiceClass}>{t(choosePhotoLabel)}
          <input className="sr-only" type="file" accept="image/*" disabled={busy}
            onChange={(event) => void choose(event)} />
        </label>
      </div>
      {error && <p role="alert" className="text-sm text-[#BA1A1A]">{t(error)}</p>}
      <button type="submit" disabled={busy || !draft}
        className="min-h-11 rounded-[8px] bg-[#1A1C19] px-4 text-sm font-semibold text-white disabled:opacity-40">
        {t(busy ? 'loading' : 'staff_save_photo')}
      </button>
    </form>
  )
}
