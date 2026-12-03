import { supabase } from './supabase'

const BUCKET = 'profile-photos'

export type ClientTeamMember = {
  profile_id: string
  full_name: string | null
  photo_path: string | null
  is_cover: boolean
  next_shift_date: string | null
  on_site_today: boolean
}

/** Loads only the roster fields for the signed-in client's assignments. */
export async function loadClientTeam() {
  const { data, error } = await supabase.rpc('client_facility_team')
  if (error) throw error
  return (data ?? []) as ClientTeamMember[]
}

/** Reads the current photo path for a cleaner or supervisor editor. */
export async function readStaffPhotoPath(profileId: string) {
  const { data, error } = await supabase.from('worker_details').select('photo_path').eq('profile_id', profileId).maybeSingle()
  if (error) throw error
  return (data?.photo_path as string | null | undefined) ?? null
}

/** Downloads through Storage RLS on each read without a shareable URL. */
export async function downloadStaffPhoto(path: string, signal: AbortSignal) {
  const { data, error } = await supabase.storage.from(BUCKET).download(path, {}, { signal, cache: 'no-store' })
  if (error) throw error
  return data
}

/** Replaces the JPEG and records consent for the stored version. */
export async function saveStaffPhoto(companyId: string, profileId: string, photo: Blob) {
  const path = `${companyId}/${profileId}.jpg`
  const { error: uploadError } = await supabase.storage.from(BUCKET)
    .upload(path, photo, { upsert: true, contentType: 'image/jpeg', cacheControl: '0' })
  if (uploadError) throw uploadError
  const { error } = await supabase.rpc('set_profile_photo', {
    p_profile_id: profileId, p_path: path, p_consent: true,
  })
  if (error) throw error
}
