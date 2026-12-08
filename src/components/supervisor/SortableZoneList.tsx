import { useAppUpdateWork } from '../../hooks/useAppUpdateWork'
import { closestCenter, DndContext, KeyboardSensor, MouseSensor, TouchSensor, useSensor, useSensors } from '@dnd-kit/core'
import { SortableContext, sortableKeyboardCoordinates, useSortable, verticalListSortingStrategy } from '@dnd-kit/sortable'
import { useRef, useState, type ReactNode } from 'react'
import { useTranslation } from '../../lib/useTranslation'
import { applyZoneOrder, moveZone } from '../../lib/zoneOrder'

type SortableZone = { id: string; label: string; detail?: string }

const control = 'flex size-10 shrink-0 items-center justify-center rounded-lg bg-[#F4F4EE] text-[#1A1C19] hover:bg-[#E3E3DD] focus-visible:ring-2 focus-visible:ring-[#2F4A3D] disabled:opacity-35'

function SortableRow({ zone, index, total, saving, move, remove, actions }: {
  zone: SortableZone; index: number; total: number; saving: boolean; move: (from: number, to: number) => void
  remove?: (id: string) => void
  actions?: ReactNode
}) {
  const t = useTranslation()
  const { attributes, listeners, setNodeRef, setActivatorNodeRef, transform, transition, isDragging } =
    useSortable({ id: zone.id, disabled: saving })
  return (
    <li ref={setNodeRef}
      style={{ transform: transform ? `translate3d(0, ${transform.y}px, 0)` : undefined, transition }}
      className={`relative flex items-center gap-2 rounded-[10px] border border-[#D0CFCA] bg-white p-2 ${actions ? 'flex-wrap' : ''} ${isDragging ? 'z-10 shadow-lg' : ''}`}>
      <button type="button" ref={setActivatorNodeRef} {...attributes} {...listeners}
        aria-label={t('sv_zone_drag').replace('{zone}', zone.label)}
        aria-disabled={saving} disabled={saving} className={`${control} touch-none cursor-grab active:cursor-grabbing`}>
        <svg viewBox="0 0 24 24" width="20" height="20" fill="currentColor" aria-hidden="true">
          <path d="M9 4h2v3H9zm4 0h2v3h-2zM9 10h2v3H9zm4 0h2v3h-2zM9 16h2v3H9zm4 0h2v3h-2z" />
        </svg>
      </button>
      <div className="min-w-0 flex-1">
        <p className="break-words text-sm font-semibold text-[#1A1C19]">{zone.label}</p>
        {zone.detail && <p className="break-words text-xs text-[#737874]">{zone.detail}</p>}
      </div>
      <button type="button" className={control} disabled={saving || index === 0}
        aria-label={t('sv_zone_up').replace('{zone}', zone.label)} onClick={() => move(index, index - 1)}>
        <span aria-hidden="true">↑</span>
      </button>
      <button type="button" className={control} disabled={saving || index === total - 1}
        aria-label={t('sv_zone_down').replace('{zone}', zone.label)} onClick={() => move(index, index + 1)}>
        <span aria-hidden="true">↓</span>
      </button>
      {remove && <button type="button" className={control} disabled={saving}
        aria-label={t('sv_zone_remove').replace('{zone}', zone.label)} onClick={() => remove(zone.id)}>
        <span aria-hidden="true">×</span>
      </button>}
      {actions && <div className="flex w-full flex-wrap gap-2 border-t border-[#E3E3DD] pt-2">{actions}</div>}
    </li>
  )
}

/** Shows the job-wide order, with an optimistic move and rollback on a failed save. */
export function SortableZoneList({ zones, save, remove, hint, renderActions }: {
  zones: SortableZone[]; save: (expected: string[], ordered: string[]) => Promise<void>
  remove?: (id: string) => void
  hint?: string
  renderActions?: (id: string, saving: boolean) => ReactNode
}) {
  const t = useTranslation()
  const [pending, setPending] = useState<string[] | null>(null)
  const [dragging, setDragging] = useState(false)
  useAppUpdateWork(!!pending || dragging)
  const [message, setMessage] = useState<'saved' | 'error' | null>(null)
  const saving = useRef(false)
  const ids = zones.map((zone) => zone.id)
  const ordered = pending ? applyZoneOrder(zones, pending) : zones
  const sensors = useSensors(
    useSensor(MouseSensor, { activationConstraint: { distance: 5 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 150, tolerance: 7 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  )

  async function move(from: number, to: number) {
    const next = moveZone(ids, from, to)
    if (saving.current || next === ids) return
    saving.current = true
    setPending(next)
    setMessage(null)
    try {
      await save(ids, next)
      setMessage('saved')
    } catch (error) {
      console.error('Could not save zone order:', error)
      setMessage('error')
    } finally {
      saving.current = false
      setPending(null)
    }
  }

  return (
    <section aria-label={t('sv_zone_order')} className="space-y-3">
      <p className="text-sm text-[#434B4D]">{hint ?? t('sv_zone_order_hint')}</p>
      <DndContext sensors={sensors} collisionDetection={closestCenter} onDragStart={() => setDragging(true)}
        onDragCancel={() => setDragging(false)} onDragEnd={({ active, over }) => {
        setDragging(false)
        if (over) void move(ids.indexOf(String(active.id)), ids.indexOf(String(over.id)))
      }}>
        <SortableContext items={ordered.map((zone) => zone.id)} strategy={verticalListSortingStrategy}>
          <ol className="space-y-2" aria-busy={pending !== null}>
            {ordered.map((zone, index) => <SortableRow key={zone.id} zone={zone} index={index} total={ordered.length}
              saving={pending !== null} move={(from, to) => { void move(from, to) }} remove={remove}
              actions={renderActions?.(zone.id, pending !== null || dragging)} />)}
          </ol>
        </SortableContext>
      </DndContext>
      {pending && <p role="status" className="text-sm">{t('submitting')}</p>}
      {message === 'error' && <p role="alert" className="text-sm text-[#BA1A1A]">{t('sv_zone_order_error')}</p>}
      {message === 'saved' && <p role="status" className="text-sm text-[#2F4A3D]">{t('sv_zone_order_saved')}</p>}
    </section>
  )
}
