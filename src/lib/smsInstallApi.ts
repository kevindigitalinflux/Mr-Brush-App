import { withNetworkTimeout } from './cleanerCache'
import { supabase } from './supabase'
import { smsInstallResultKey } from './smsInstall'

/** Queues a reviewed install SMS for the selected cleaner. */
export async function sendInstallLink(cleanerId: string) {
  const { data, error } = await withNetworkTimeout(async (signal) =>
    supabase.rpc('send_install_link', { p_cleaner: cleanerId }).abortSignal(signal))
  return smsInstallResultKey(error ? null : data)
}
