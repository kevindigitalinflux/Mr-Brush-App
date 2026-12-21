import { useCallback, useEffect, useState } from 'react'
import { useApp } from '../context/AppContext'
import { eligibleAlerts, type AlertRole, type AlertRow } from '../lib/alertPopupPolicy'
import { holdAppUpdate } from '../lib/appUpdateWork'
import { supabase } from '../lib/supabase'

/** Unread important alerts for the signed-in person, refreshed on arrival and when the app returns to the foreground. */
export function useImportantAlerts(role: AlertRole | undefined, enabled: boolean) {
  const { user } = useApp()
  const userId = user?.id
  const [alerts, setAlerts] = useState<AlertRow[]>([])
  const active = enabled && !!userId && !!role

  useEffect(() => {
    if (!active || !role) return
    let live = true
    async function load() {
      const since = new Date(Date.now() - 12 * 60 * 60 * 1000).toISOString()
      const { data, error } = await supabase.from('notifications').select('id, title, message, is_read, created_at, metadata')
        .eq('user_id', userId).eq('is_read', false).gte('created_at', since).order('created_at', { ascending: false }).limit(30)
      if (!live) return
      if (error) {
        console.warn('Could not load important alerts.', error.message)
        return
      }
      setAlerts(eligibleAlerts(data as AlertRow[], role!))
    }
    function foreground() {
      if (!document.hidden) void load()
    }
    void load()
    const channel = supabase.channel('alert-popup-' + userId)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'notifications', filter: `user_id=eq.${userId}` }, () => void load())
      .subscribe()
    document.addEventListener('visibilitychange', foreground)
    window.addEventListener('online', foreground)
    return () => {
      live = false
      document.removeEventListener('visibilitychange', foreground)
      window.removeEventListener('online', foreground)
      void supabase.removeChannel(channel)
    }
  }, [active, role, userId])

  /** Marks one alert read; resolves false (and keeps it showing) when the save fails. */
  const acknowledge = useCallback(async (id: string) => {
    const release = holdAppUpdate()
    try {
      const { error } = await supabase.from('notifications').update({ is_read: true }).eq('id', id).eq('user_id', userId)
      if (error) {
        console.warn('Could not mark the alert as read.', error.message)
        return false
      }
      setAlerts((current) => current.filter((alert) => alert.id !== id))
      return true
    } catch (error) {
      console.warn('Could not mark the alert as read.', error)
      return false
    } finally {
      release()
    }
  }, [userId])

  return { alerts: active ? alerts : [], acknowledge }
}
