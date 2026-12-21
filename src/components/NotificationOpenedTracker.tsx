import { useCallback, useEffect } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { useApp } from '../context/AppContext'
import { openedIdFromMessage, openedIdFromSearch, searchWithoutOpenedId } from '../lib/notificationOpened'
import { supabase } from '../lib/supabase'

/** Tells the server a tapped phone notification was opened, so no text message follows it. Renders nothing. */
export function NotificationOpenedTracker() {
  const { user } = useApp()
  const userId = user?.id
  const location = useLocation()
  const navigate = useNavigate()

  const report = useCallback(async (id: string) => {
    const { error } = await supabase.rpc('mark_notification_opened', { p_id: id })
    if (error) console.warn('Could not record that a notification was opened.', error.message)
    return !error
  }, [])

  useEffect(() => {
    const id = openedIdFromSearch(location.search)
    if (!userId || !id) return
    let current = true
    void report(id).then((recorded) => {
      if (!recorded || !current) return
      navigate({ pathname: location.pathname, search: searchWithoutOpenedId(location.search), hash: location.hash }, { replace: true })
    })
    return () => { current = false }
  }, [userId, location.pathname, location.search, location.hash, navigate, report])

  useEffect(() => {
    if (!userId || !navigator.serviceWorker) return
    const controller = new AbortController()
    navigator.serviceWorker.addEventListener('message', (event) => {
      const id = openedIdFromMessage(event.data)
      if (id) void report(id)
    }, { signal: controller.signal })
    return () => controller.abort()
  }, [userId, report])

  return null
}
