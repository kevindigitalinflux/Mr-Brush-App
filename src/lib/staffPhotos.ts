import { supabase } from './supabase'

const BUCKET = 'profile-photos'
const MAX_PHOTO_BYTES = 1_048_576

export class StaffPhotoTooLargeError extends Error {
  constructor() {
    super('Profile photo exceeds the 1 MB limit')
  }
}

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

/** Reads the signed-in person's registered photo path. */
export async function readMyProfilePhotoPath() {
  const { data, error } = await supabase.rpc('get_my_profile_photo')
  if (error) throw error
  return typeof data === 'string' ? data : null
}

/** Reads registered paths for the requested cleaners under the current supervisor's permissions. */
export async function readStaffPhotoPaths(profileIds: string[], signal?: AbortSignal) {
  const request = supabase.from('worker_details').select('profile_id, photo_path').in('profile_id', profileIds)
  const { data, error } = await (signal ? request.abortSignal(signal) : request)
  if (error) throw error
  return (data ?? []) as { profile_id: string; photo_path: string | null }[]
}

/** Reads a cleaner's photo path for the supervisor's worker editor. */
export async function readStaffPhotoPath(profileId: string) {
  const [photo] = await readStaffPhotoPaths([profileId])
  return photo?.photo_path ?? null
}

/** Downloads through Storage RLS on each read without a shareable URL. */
export async function downloadStaffPhoto(path: string, signal: AbortSignal) {
  const { data, error } = await supabase.storage.from(BUCKET).download(path, {}, { signal, cache: 'no-store' })
  if (error) throw error
  return data
}

/** Replaces the JPEG and registers the stored version. */
export async function saveStaffPhoto(companyId: string, profileId: string, photo: Blob) {
  if (photo.size > MAX_PHOTO_BYTES) throw new StaffPhotoTooLargeError()

  const path = `${companyId}/${profileId}.jpg`
  const { error: uploadError } = await supabase.storage.from(BUCKET)
    .upload(path, photo, { upsert: true, contentType: 'image/jpeg', cacheControl: '0' })
  if (uploadError) {
    const code = String(uploadError.statusCode)
    if (uploadError.status === 413 || code === '413' || code === 'EntityTooLarge' || code === 'PayloadTooLarge') {
      throw new StaffPhotoTooLargeError()
    }
    throw uploadError
  }
  const { error } = await supabase.rpc('set_profile_photo', {
    p_profile_id: profileId, p_path: path,
  })
  if (error) throw error
}
