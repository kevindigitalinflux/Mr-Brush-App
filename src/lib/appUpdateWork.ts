const work = new Map<symbol, boolean>()
const listeners = new Set<() => void>()

function notify() {
  for (const listener of listeners) listener()
}

/** Holds reloads until an active draft or write is released. Quiet holds also suppress the notice. */
export function holdAppUpdate(quiet = false) {
  const id = Symbol()
  work.set(id, quiet)
  notify()
  return () => { if (work.delete(id)) notify() }
}

/** Returns 0 for clear, 1 for blocked, and 2 for blocked with the notice hidden. */
export function getAppUpdateWork() {
  if (Array.from(work.values()).some(Boolean)) return 2
  return work.size ? 1 : 0
}

/** Subscribes to changes in active update holds. */
export function subscribeAppUpdateWork(listener: () => void) {
  listeners.add(listener)
  return () => { listeners.delete(listener) }
}
