import { withNetworkTimeout } from './cleanerCache'
import { supabase } from './supabase'
import { postZoneSubmission, type ZoneSubmissionPayload } from './webhooks'

async function readZoneStatus(report: ZoneSubmissionPayload, signal: AbortSignal) {
  const { data, error } = await supabase.from('job_zones').select('status')
    .eq('id', report.zone_id).eq('job_id', report.job_id).eq('cleaner_id', report.cleaner_id)
    .abortSignal(signal).single()
  if (error || !data) throw new Error('Could not confirm the assigned zone.')
  return data.status
}

/** Uses WF-5 to save the reason and confirms that the zone was flagged. */
export async function postNoPhotoReport(report: ZoneSubmissionPayload) {
  const status = await withNetworkTimeout((signal) => readZoneStatus(report, signal))
  // A previous attempt may have saved the report even if its response was lost.
  if (status === 'flagged_no_photo') return
  if (status === 'completed' || status === 'deleted') throw new Error('The zone is no longer open.')

  await withNetworkTimeout((signal) => postZoneSubmission(report, signal), 8000)
  // The webhook can acknowledge receipt before WF-5 writes the log and zone.
  await withNetworkTimeout(async (signal) => {
    while (await readZoneStatus(report, signal) !== 'flagged_no_photo') {
      await new Promise<void>((resolve) => setTimeout(resolve, 750))
      signal.throwIfAborted()
    }
  }, 10000)
}
