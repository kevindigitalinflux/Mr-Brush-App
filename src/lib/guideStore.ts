import type { GuideSectionData } from './facilityGuide'
import type { GuidePhotoBytes } from './guidePhotoBytes'
import { GUIDE_MAX_AGE, guidePhotoPaths } from './guidePolicy.ts'

type Store = {
  clear(): Promise<void>
  keys(): Promise<string[]>
  getItem<T>(key: string): Promise<T | null>
  removeItem(key: string): Promise<void>
  setItem<T>(key: string, value: T): Promise<T>
}
type Lock = <T>(operation: () => Promise<T>) => Promise<T>
export type GuideManifest = { sections: GuideSectionData[]; savedAt: number }
export type StoredGuide = GuideManifest & { photos: Record<string, GuidePhotoBytes> }

const manifestKey = (id: string) => `guide/${id}`
const revisionKey = (id: string) => `revision/${id}`
const prefix = (id: string) => `photo/${id}/`

/** Serializes owner changes, access revocation, and partial saves. */
export function createGuideStore(storage: Store, lock: Lock = (operation) => operation()) {
  let pending = Promise.resolve()
  function serial<T>(operation: () => Promise<T>) {
    const result = pending.then(() => lock(operation))
    pending = result.then(() => undefined, () => undefined)
    return result
  }
  const owner = () => storage.getItem<string>('owner')
  async function clearCopy(id: string) {
    await storage.removeItem(manifestKey(id))
    for (const key of await storage.keys()) {
      if (key.startsWith(prefix(id))) await storage.removeItem(key)
    }
  }
  async function canWrite(id: string, revision: string) {
    return await owner() === id && await storage.getItem<string>(revisionKey(id)) === revision
  }

  return {
    activate(id: string | null) {
      return serial(async () => {
        if (id !== null && await owner() === id) return
        await storage.clear()
        if (id) await storage.setItem('owner', id)
      })
    },
    begin(id: string, revision: string) {
      return serial(async () => {
        if (await owner() !== id) return false
        await storage.setItem(revisionKey(id), revision)
        return true
      })
    },
    revoke(id: string) {
      return serial(async () => {
        if (await owner() !== id) return
        await storage.removeItem(revisionKey(id))
        await storage.removeItem('expired')
        await clearCopy(id)
      })
    },
    saveSections(id: string, revision: string, sections: GuideSectionData[], now = Date.now()) {
      return serial(async () => {
        if (!await canWrite(id, revision) || !sections.length) return false
        const keep = new Set(guidePhotoPaths(sections).map((path) => prefix(id) + path))
        await storage.removeItem('expired')
        await storage.setItem<GuideManifest>(manifestKey(id), { sections, savedAt: now })
        for (const key of await storage.keys()) {
          if (key.startsWith(prefix(id)) && !keep.has(key)) await storage.removeItem(key)
        }
        return true
      })
    },
    read(id: string, now = Date.now()) {
      return serial(async (): Promise<{ copy: StoredGuide | null; expired: boolean }> => {
        if (await owner() !== id) return { copy: null, expired: false }
        const manifest = await storage.getItem<GuideManifest>(manifestKey(id))
        if (!manifest) return { copy: null, expired: await storage.getItem('expired') === id }
        if (now - manifest.savedAt >= GUIDE_MAX_AGE) {
          await clearCopy(id)
          await storage.setItem('expired', id)
          return { copy: null, expired: true }
        }
        const photos: StoredGuide['photos'] = {}
        for (const path of guidePhotoPaths(manifest.sections)) {
          const photo = await storage.getItem<GuidePhotoBytes>(prefix(id) + path)
          if (photo) photos[path] = photo
        }
        return { copy: { ...manifest, photos }, expired: false }
      })
    },
    savePhoto(id: string, revision: string, path: string, photo: GuidePhotoBytes) {
      return serial(async () => {
        if (!await canWrite(id, revision) || !await storage.getItem(manifestKey(id))) return null
        const key = prefix(id) + path
        await storage.setItem(key, photo)
        return storage.getItem<GuidePhotoBytes>(key)
      })
    },
    removePhoto(id: string, revision: string, path: string) {
      return serial(async () => {
        if (await canWrite(id, revision)) await storage.removeItem(prefix(id) + path)
      })
    },
  }
}
