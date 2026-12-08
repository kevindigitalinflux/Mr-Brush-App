import { useEffect, useRef, useState } from 'react'
import { downloadStaffPhoto, readStaffPhotoPaths } from '../lib/staffPhotos'

/** Keeps private photo URLs for the lifetime of a supervisor's zone list. */
export function useSupervisorCleanerPhotos(cleanerIds: string[]) {
  const [photos, setPhotos] = useState<Record<string, string>>({})
  const session = useRef<{
    signal: AbortSignal
    requested: Set<string>
    urls: Set<string>
  } | null>(null)
  const idsKey = [...new Set(cleanerIds)].sort().join(',')

  useEffect(() => {
    const controller = new AbortController()
    const urls = new Set<string>()
    session.current = { signal: controller.signal, requested: new Set(), urls }
    return () => {
      controller.abort()
      urls.forEach((url) => URL.revokeObjectURL(url))
      session.current = null
    }
  }, [])

  useEffect(() => {
    const cache = session.current
    if (!cache || !idsKey) return
    const { signal, requested, urls } = cache

    async function load() {
      if (signal.aborted) return
      const ids = idsKey.split(',').filter((id) => !requested.has(id))
      if (!ids.length) return
      ids.forEach((id) => requested.add(id))

      let paths: Awaited<ReturnType<typeof readStaffPhotoPaths>>
      try {
        paths = await readStaffPhotoPaths(ids, signal)
      } catch (error) {
        if (!signal.aborted) console.warn('Could not read cleaner photo paths', error)
        return
      }

      if (signal.aborted) return
      await Promise.all(paths.map(async ({ profile_id, photo_path }) => {
        if (!photo_path) return
        try {
          const blob = await downloadStaffPhoto(photo_path, signal)
          if (signal.aborted) return
          const url = URL.createObjectURL(blob)
          urls.add(url)
          setPhotos((previous) => ({ ...previous, [profile_id]: url }))
        } catch (error) {
          if (!signal.aborted) console.warn('Could not download a cleaner photo', error)
        }
      }))
    }

    // Let React clean up any development-only StrictMode mount before starting a request.
    queueMicrotask(() => { void load() })
  }, [idsKey])

  return photos
}
