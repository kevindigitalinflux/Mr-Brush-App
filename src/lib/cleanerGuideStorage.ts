import localforage from 'localforage'
import { cleanerCache } from './cleanerWork'
import { createGuideStore } from './guideStore'

const store = localforage.createInstance({
  name: 'mr_brush_cleaner_guide',
  storeName: 'guide',
  driver: [localforage.INDEXEDDB],
})

export const cleanerGuideStore = createGuideStore(store, (operation) => navigator.locks
  ? navigator.locks.request('mr-brush-cleaner-guide', operation) : operation())

let migration: Promise<void> | undefined

export function removeLegacyGuideCopies() {
  return migration ??= (async () => {
    // The original Jobs store allowed localForage's localStorage fallback.
    try {
      for (let index = localStorage.length - 1; index >= 0; index--) {
        const key = localStorage.key(index)
        if (key?.startsWith('mr_brush_cleaner_work/work/guide/')) localStorage.removeItem(key)
      }
    } catch {
      console.warn('Could not check the legacy fallback store.')
    }
    await cleanerCache.clearLegacyGuide()
  })()
}
