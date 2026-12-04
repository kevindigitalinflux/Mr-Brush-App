import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import { downloadStaffPhoto, readMyProfilePhotoPath } from '../lib/staffPhotos'
import { useApp } from './AppContext'
import { ProfilePhotoContext } from './profilePhoto'

type PhotoSession = { id: string; load: AbortController; url: string | null }

/** Keeps one private avatar in memory for the signed-in account. */
export function ProfilePhotoProvider({ children }: { children: ReactNode }) {
  const { user } = useApp()
  const userId = user?.id
  const session = useRef<PhotoSession | null>(null)
  const [photo, setPhoto] = useState({ userId, url: null as string | null })
  if (photo.userId !== userId) setPhoto({ userId, url: null })

  const update = useCallback((profileId: string, blob: Blob) => {
    const current = session.current
    if (!current || current.id !== profileId) return
    current.load.abort()
    const url = URL.createObjectURL(blob)
    if (current.url) URL.revokeObjectURL(current.url)
    current.url = url
    setPhoto({ userId: profileId, url })
  }, [])

  useEffect(() => {
    if (!userId) return
    const current: PhotoSession = { id: userId, load: new AbortController(), url: null }
    session.current = current
    const signal = current.load.signal

    async function load() {
      try {
        const path = await readMyProfilePhotoPath()
        if (!path || signal.aborted) return
        const blob = await downloadStaffPhoto(path, signal)
        if (!signal.aborted) update(current.id, blob)
      } catch (error) {
        if (!signal.aborted) console.error('Could not load the header profile photo', error)
      }
    }
    void load()
    return () => {
      current.load.abort()
      if (current.url) URL.revokeObjectURL(current.url)
      session.current = null
    }
  }, [userId, update])

  return <ProfilePhotoContext.Provider value={{ url: photo.url, update }}>{children}</ProfilePhotoContext.Provider>
}
