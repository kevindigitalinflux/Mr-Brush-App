import { useLayoutEffect } from 'react'
import { holdAppUpdate } from '../lib/appUpdateWork'

/** Protects in-memory work for the lifetime of the active draft or save. */
export function useAppUpdateWork(blocked: boolean, quiet = false) {
  useLayoutEffect(() => {
    if (blocked || quiet) return holdAppUpdate(quiet)
  }, [blocked, quiet])
}
