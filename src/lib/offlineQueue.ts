import localforage from 'localforage'
import { supabase } from './supabase'
import { postZoneSubmission } from './webhooks'
import { noPhotoPayload } from './noPhotoPayload'
import { postNoPhotoReport } from './postNoPhotoReport'
import { flushShiftStarts } from './shiftStartQueue'
import { shrinkImage } from './shrinkImage'

const QUEUE_KEY = 'offline_queue_v2'
let queueWrites = Promise.resolve()
let pendingFlush = Promise.resolve()

export interface OfflineEntry {
  id: string
  cleanerId: string
  companyId: string
  jobId: string
  zoneId: string
  photoBase64s: string[] // data URLs: "data:image/jpeg;base64,..."
  note: string | null
  timestamp: string
}

function updateQueue(change: (queue: OfflineEntry[]) => OfflineEntry[]) {
  const write = queueWrites.then(async () => {
    await localforage.setItem(QUEUE_KEY, change(await getOfflineQueue()))
  })
  // Allow later writes after a failure. The caller still sees the failed write.
  queueWrites = write.catch(() => undefined)
  return write
}

/** Compresses new photos before saving the existing offline queue format. */
export async function enqueueOfflineSubmission({ photos, ...entry }: Omit<OfflineEntry, 'photoBase64s'> & {
  photos: Blob[]
}): Promise<void> {
  const photoBase64s: string[] = []
  for (const original of photos) {
    const photo = await shrinkImage(original)
    photoBase64s.push(await new Promise<string>((resolve, reject) => {
      const reader = new FileReader()
      reader.onload = () => resolve(reader.result as string)
      reader.onerror = () => reject(reader.error)
      reader.onabort = () => reject(new Error('Queued photo read was aborted'))
      reader.readAsDataURL(photo)
    }))
  }
  await updateQueue((queue) => [...queue, { ...entry, photoBase64s }])
}

export async function getOfflineQueue(): Promise<OfflineEntry[]> {
  return (await localforage.getItem<OfflineEntry[]>(QUEUE_KEY)) ?? []
}

/** Queues reconnect and retry flushes so one entry is uploaded once per attempt. */
export function flushOfflineQueue(
  cleanerId: string,
  onZoneComplete: (zoneId: string, noPhoto: boolean) => void,
  onZoneFailed: (zoneId: string) => void = () => {}
): Promise<void> {
  pendingFlush = pendingFlush.then(async () => {
    const [shifts, submissions] = await Promise.allSettled([
      flushShiftStarts(cleanerId), uploadQueuedSubmissions(cleanerId, onZoneComplete, onZoneFailed),
    ])
    if (shifts.status === 'rejected') console.warn('Offline shift start queue flush failed.')
    if (submissions.status === 'rejected') throw submissions.reason
  })
    .catch((error: unknown) => { console.error('Offline queue flush failed:', error) })
  return pendingFlush
}

async function uploadQueuedSubmissions(
  cleanerId: string, onZoneComplete: (zoneId: string, noPhoto: boolean) => void, onZoneFailed: (zoneId: string) => void,
) {
  const queue = (await getOfflineQueue()).filter((entry) => entry.cleanerId === cleanerId)
  if (queue.length === 0) return
  const completedIds = new Set<string>()
  for (const entry of queue) {
    try {
      const report = {
        cleaner_id: entry.cleanerId,
        job_id: entry.jobId,
        zone_id: entry.zoneId,
        company_id: entry.companyId,
        timestamp: entry.timestamp,
      }
      const noPhoto = entry.photoBase64s.length === 0
      if (noPhoto) {
        if (!entry.note?.trim()) throw new Error('Queued no-photo report has no reason.')
        await postNoPhotoReport(noPhotoPayload({ ...report, note: entry.note }))
      } else {
        const imageUrls = await Promise.all(
          entry.photoBase64s.map(async (dataUrl, i) => {
            const blob = await fetch(dataUrl).then((r) => r.blob())
            const ext = blob.type.split('/')[1] ?? 'jpg'
            const path = `${entry.companyId}/${entry.jobId}/${entry.zoneId}/${entry.id}_${i}.${ext}`
            const { error } = await supabase.storage
              .from('evidence-photos')
              .upload(path, blob, { contentType: blob.type, upsert: true })
            if (error) throw error
            return supabase.storage.from('evidence-photos').getPublicUrl(path).data.publicUrl
          })
        )
        await postZoneSubmission({
          ...report,
          image_urls: imageUrls,
          video_url: null,
          note: entry.note,
        })
      }
      completedIds.add(entry.id)
      onZoneComplete(entry.zoneId, noPhoto)
    } catch (error) {
      console.error('Queued submission upload failed:', error)
      onZoneFailed(entry.zoneId)
    }
  }
  if (completedIds.size) {
    await updateQueue((current) => current.filter((entry) => !completedIds.has(entry.id)))
  }
}
