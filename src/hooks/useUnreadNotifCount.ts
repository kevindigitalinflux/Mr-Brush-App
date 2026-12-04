import { useEffect, useState } from 'react'
import { useApp } from '../context/AppContext'
import { supabase } from '../lib/supabase'

/** Returns the count of unread notifications for the current user, with realtime updates. */
export function useUnreadNotifCount(enabled = true): number {
  const { user } = useApp()
  const userId = user?.id
  const [count, setCount] = useState(0)

  useEffect(() => {
    if (!enabled || !userId) return

    function fetchCount() {
      void supabase
        .from('notifications')
        .select('*', { count: 'exact', head: true })
        .eq('user_id', userId)
        .eq('is_read', false)
        .then(({ count: c }) => setCount(c ?? 0))
    }

    fetchCount()

    const channel = supabase
      .channel(`unread-notifs-${userId}`)
      .on('postgres_changes', {
        event: '*',
        schema: 'public',
        table: 'notifications',
        filter: `user_id=eq.${userId}`,
      }, fetchCount)
      .subscribe()

    return () => { void supabase.removeChannel(channel) }
  }, [enabled, userId])

  return count
}
