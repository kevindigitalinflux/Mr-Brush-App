import { useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useApp } from '../../context/AppContext'
import { useTranslation } from '../../lib/useTranslation'
import { gsap, useGSAP } from '../../lib/gsap'
import { BottomNav } from '../../components/BottomNav'
import { DesktopSidebar } from '../../components/DesktopSidebar'
import { useIsDesktop } from '../../hooks/useIsDesktop'
import { supabase } from '../../lib/supabase'
import { notificationLink, notificationMetadata } from '../../lib/notificationLinks'

interface Notif {
  id: string
  title: string
  message: string
  is_read: boolean
  created_at: string
  metadata: unknown
}

function useCleanerNotifications() {
  const id = useApp().user?.id
  const [notifs, setNotifs] = useState<Notif[]>([])
  const [loading, setLoading] = useState(true)
  useEffect(() => {
    if (!id) return
    const controller = new AbortController()
    async function load() {
      const { data, error } = await supabase.from('notifications').select('id, title, message, is_read, created_at, metadata')
        .eq('user_id', id!).order('created_at', { ascending: false }).abortSignal(controller.signal)
      if (controller.signal.aborted) return
      if (!error) setNotifs((data ?? []) as Notif[])
      setLoading(false)
    }
    void load()
    const channel = supabase.channel('cleaner-notification-feed').on('postgres_changes',
      { event: '*', schema: 'public', table: 'notifications', filter: 'user_id=eq.' + id }, () => { void load() }).subscribe()
    return () => { controller.abort(); void supabase.removeChannel(channel) }
  }, [id])
  return { notifs, setNotifs, loading }
}

function timeAgo(iso: string, lang: string): string {
  const mins = Math.floor((Date.now() - new Date(iso).getTime()) / 60_000)
  type L = Record<string, string>
  if (mins < 1) return ({ en: 'Just now', es: 'Ahora mismo', pt: 'Agora mesmo' } as L)[lang] ?? 'Just now'
  if (mins < 60) return ({ en: `${mins}m ago`, es: `hace ${mins}m`, pt: `há ${mins}m` } as L)[lang] ?? `${mins}m ago`
  const hrs = Math.floor(mins / 60)
  if (hrs < 24) return ({ en: `${hrs}h ago`, es: `hace ${hrs}h`, pt: `há ${hrs}h` } as L)[lang] ?? `${hrs}h ago`
  const days = Math.floor(hrs / 24)
  return ({ en: `${days}d ago`, es: `hace ${days}d`, pt: `há ${days}d` } as L)[lang] ?? `${days}d ago`
}

// ─── Icons ────────────────────────────────────────────────────────────────────

function BriefcaseLineSvg() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <rect x="2" y="7" width="20" height="14" rx="2" stroke="#737874" strokeWidth="1.8" />
      <path d="M16 7V5a2 2 0 0 0-2-2h-4a2 2 0 0 0-2 2v2" stroke="#737874" strokeWidth="1.8" />
    </svg>
  )
}

function AlertTriangleSvg() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z" stroke="#BA1A1A" strokeWidth="1.8" strokeLinejoin="round" />
      <path d="M12 9v4M12 17h.01" stroke="#BA1A1A" strokeWidth="1.8" strokeLinecap="round" />
    </svg>
  )
}

function CheckCircleSvg() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <circle cx="12" cy="12" r="10" stroke="#2F4A3D" strokeWidth="1.8" />
      <path d="M8 12l3 3 5-5" stroke="#2F4A3D" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  )
}

type IconType = 'alert' | 'approved' | 'default'

function iconTypeFor(title: string): IconType {
  if (/flag|attention|urgent|reclean|not.accept|relimpieza|relimpeza|requerida|necessária/i.test(title)) return 'alert'
  if (/approved|approve|aprobad|aprovad/i.test(title)) return 'approved'
  return 'default'
}

function NotifIcon({ type }: { type: IconType }) {
  if (type === 'alert') {
    return (
      <div className="w-10 h-10 rounded-[8px] bg-[#FFF0F0] border border-[#FECDCD] flex items-center justify-center flex-shrink-0">
        <AlertTriangleSvg />
      </div>
    )
  }
  if (type === 'approved') {
    return (
      <div className="w-10 h-10 rounded-[8px] bg-[#F0FAF5] border border-[#A8D5B8] flex items-center justify-center flex-shrink-0">
        <CheckCircleSvg />
      </div>
    )
  }
  return (
    <div className="w-10 h-10 rounded-[8px] bg-[#F4F4EE] border border-[#E3E3DD] flex items-center justify-center flex-shrink-0">
      <BriefcaseLineSvg />
    </div>
  )
}

// ─── Card ─────────────────────────────────────────────────────────────────────

function NotifCard({ notif, onPress, selected = false }: { notif: Notif; onPress: () => void; selected?: boolean }) {
  const { language } = useApp()
  const isUnread = !notif.is_read

  return (
    <button
      onClick={onPress}
      className={[
        'notif-card w-full bg-white border border-[#C3C8C2] rounded-[12px] p-4 flex gap-3 text-left cursor-pointer transition-shadow',
        selected ? 'shadow-[0_0_0_2px_#B8A77A]' : 'hover:shadow-md',
      ].join(' ')}
    >
      <NotifIcon type={iconTypeFor(notif.title)} />
      <div className="flex-1 flex flex-col gap-1 min-w-0">
        <div className="flex items-center justify-between gap-2">
          <span className={`font-['Poppins',sans-serif] text-[14px] leading-tight truncate ${isUnread ? 'font-semibold text-[#1A1C19]' : 'font-medium text-[#434844]'}`}>
            {notif.title}
          </span>
          <div className="flex items-center gap-1.5 flex-shrink-0">
            {isUnread && <span className="w-2 h-2 rounded-full bg-[#B8A77A] flex-shrink-0" />}
            <span className="font-['Lato',sans-serif] text-[12px] text-[#737874]">{timeAgo(notif.created_at, language)}</span>
          </div>
        </div>
        <p className="font-['Lato',sans-serif] text-[13px] text-[#737874] leading-[1.55] overflow-hidden"
          style={{ display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical' }}>
          {notif.message}
        </p>
      </div>
    </button>
  )
}

function EmptyState() {
  const t = useTranslation()
  return (
    <div className="notif-card bg-white border border-[#C3C8C2] rounded-[12px] p-[33px] flex flex-col items-center gap-2">
      <p className="font-['Poppins',sans-serif] font-semibold text-xl text-[#1A1C19]">{t('notif_empty')}</p>
      <p className="font-['Lato',sans-serif] text-base text-[#737874] text-center leading-[1.6]">{t('notif_empty_body')}</p>
    </div>
  )
}

// ─── Desktop 2-pane layout ────────────────────────────────────────────────────

function DesktopNotifications() {
  const t = useTranslation()
  const navigate = useNavigate()
  const { language } = useApp()
  const { notifs, setNotifs, loading } = useCleanerNotifications()
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const listRef = useRef<HTMLDivElement>(null)
  const selected = notifs.find(n => n.id === selectedId) ?? null
  const destination = selected ? notificationLink(selected.metadata, 'cleaner') : null
  const recleanDetail = !!selected && notificationMetadata(selected.metadata)?.type === 'reclean'

  useGSAP(() => {
    if (loading) return
    gsap.timeline({ defaults: { ease: 'power2.out', clearProps: 'all' } })
      .from('.dnotif-heading', { opacity: 0, y: 16, duration: 0.4 })
      .from('.notif-card', { opacity: 0, y: 16, duration: 0.4, stagger: 0.07 }, '-=0.2')
  }, { scope: listRef, dependencies: [loading] })

  function handleSelect(notif: Notif) {
    setSelectedId(notif.id)
    if (!notif.is_read) {
      setNotifs(prev => prev.map(n => n.id === notif.id ? { ...n, is_read: true } : n))
      void supabase.from('notifications').update({ is_read: true }).eq('id', notif.id)
    }
  }

  return (
    <div className="flex h-screen overflow-hidden bg-[#F4F4EE]">
      <DesktopSidebar active="notifications" />
      <div ref={listRef} className="fixed left-60 top-0 h-screen w-[360px] border-r border-[#D5D5CF] flex flex-col z-20">
        <div className="sticky top-0 z-10 bg-[#F4F4EE] px-5 pt-7 pb-4 border-b border-[#E3E3DD]">
          <h1 className="dnotif-heading font-['Poppins',sans-serif] font-bold text-[28px] text-[#1A1C19] tracking-[-0.4px]">
            {t('notifications_title')}
          </h1>
        </div>
        <div className="overflow-y-auto flex-1">
          {loading ? (
            <p className="p-5 font-['Lato',sans-serif] text-sm text-[#737874]">{t('loading')}</p>
          ) : notifs.length === 0 ? (
            <div className="p-4"><EmptyState /></div>
          ) : (
            <div className="flex flex-col gap-2 p-4">
              {notifs.map(n => <NotifCard key={n.id} notif={n} onPress={() => handleSelect(n)} selected={selectedId === n.id} />)}
            </div>
          )}
        </div>
      </div>
      <div className="flex-1 ml-[600px] overflow-y-auto bg-[#F4F4EE]">
        {selected ? (
          <div className="max-w-2xl">
            <div className="sticky top-0 z-10 bg-[#F4F4EE]/95 backdrop-blur-sm border-b border-[#E3E3DD] px-6 h-14 flex items-center">
              <span className="font-['Poppins',sans-serif] font-semibold text-base text-[#1A1C19]">{selected.title}</span>
            </div>
            <div className="p-6">
              <p className="font-['Lato',sans-serif] text-[13px] text-[#737874] mb-4">{timeAgo(selected.created_at, language)}</p>
              <div className="bg-white border border-[#D0CFCA] rounded-[12px] p-5">
                <p className="font-['Lato',sans-serif] text-[15px] text-[#1A1C19] leading-[1.7]">{selected.message}</p>
              </div>
              {(destination || recleanDetail) && <button type="button"
                className="mt-4 rounded-xl bg-[#2F4A3D] px-4 py-3 font-semibold text-white"
                onClick={() => navigate(destination ?? '/cleaner/notifications/' + selected.id)}>
                {t(destination ? 'notif_view_shifts' : 'notif_view_reclean')}
              </button>}
            </div>
          </div>
        ) : (
          <div className="flex items-center justify-center h-full">
            <p className="font-['Lato',sans-serif] text-[#737874]">{t('notif_select_to_read')}</p>
          </div>
        )}
      </div>
    </div>
  )
}

// ─── Mobile layout ────────────────────────────────────────────────────────────

function MobileNotifications() {
  const navigate = useNavigate()
  const t = useTranslation()
  const { notifs, loading } = useCleanerNotifications()
  const containerRef = useRef<HTMLDivElement>(null)

  useGSAP(() => {
    if (loading) return
    gsap.timeline({ defaults: { ease: 'power2.out' } })
      .from('.notif-heading',  { opacity: 0, y: 20, duration: 0.45 })
      .from('.notif-subtitle', { opacity: 0, y: 10, duration: 0.35 }, '-=0.2')
      .from('.notif-card', { opacity: 0, y: 20, duration: 0.4, stagger: 0.07 }, '-=0.15')
  }, { scope: containerRef, dependencies: [loading] })

  function handlePress(notif: Notif) {
    if (!notif.is_read) {
      void supabase.from('notifications').update({ is_read: true }).eq('id', notif.id)
    }
    navigate(`/cleaner/notifications/${notif.id}`)
  }

  return (
    <div className="fixed inset-0 bg-[#F4F4EE] overflow-y-auto">
      <div ref={containerRef} className="w-full max-w-[480px] mx-auto pb-[100px]">
        <div className="px-6 pt-10 pb-5">
          <h1 className="notif-heading font-['Poppins',sans-serif] font-bold text-[42px] text-[#1A1C19] leading-[1.1] tracking-[-0.5px]">
            {t('notifications_title')}
          </h1>
          <p className="notif-subtitle font-['Lato',sans-serif] text-[15px] text-[#434844] mt-2 leading-[1.65]">
            {t('notifications_subtitle')}
          </p>
        </div>
        <div className="px-6 flex flex-col gap-3">
          {loading ? (
            <div className="notif-card bg-white border border-[#C3C8C2] rounded-[12px] p-8 flex justify-center">
              <p className="font-['Lato',sans-serif] text-sm text-[#737874]">{t('loading')}</p>
            </div>
          ) : notifs.length === 0 ? (
            <EmptyState />
          ) : (
            notifs.map(n => <NotifCard key={n.id} notif={n} onPress={() => handlePress(n)} />)
          )}
        </div>
      </div>
      <BottomNav active="notifications" />
    </div>
  )
}

// ─── Entry point ──────────────────────────────────────────────────────────────

/** Notification feed — messages and alerts from supervisors. */
export function Notifications() {
  const isDesktop = useIsDesktop()
  return isDesktop ? <DesktopNotifications /> : <MobileNotifications />
}
