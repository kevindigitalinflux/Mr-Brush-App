import { supabase } from './supabase'

export type SmsLanguage = 'en' | 'es' | 'pt'
export type Reason = 'sick' | 'personal' | 'emergency' | 'other'
export const coverReasons: Reason[] = ['sick', 'personal', 'emergency', 'other']
export const coverWeekdays = [1, 2, 3, 4, 5, 6, 7]

export type Station = { id: string; name: string; lines: string }
export type Facility = { id: string; name: string; nearest_station_id: string | null }
export type Cleaner = { id: string; full_name: string | null; display_id: string }
export type Availability = {
  availability_days: number[] | null
  available_from: string | null
  available_to: string | null
  availability_note: string | null
}

export type CoverLocation = {
  nearest_station_id: string | null
  area_label: string | null
  area_latitude: number | null
  area_longitude: number | null
}

export type Contact = Availability & CoverLocation & {
  id: string
  profile_id: string | null
  full_name: string
  phone_masked: string | null
  english_level: number | null
  preferred_sms_language: SmsLanguage
  right_to_work_checked_at: string | null
  active: boolean
  manual_rating?: number | null
  consent_at?: string | null
  consent_source?: string | null
}

export type ContactInput = Availability & CoverLocation & {
  profile_id: string | null
  full_name: string
  phone_input: string | null
  english_level: number | null
  active: boolean
  manual_rating: number | null
  consent_date: string | null
  consent_source: string | null
  preferred_sms_language: SmsLanguage
  right_to_work_checked: boolean
}

export type Candidate = Availability & {
  candidate_kind: 'pool' | 'cleaner'
  pool_id: string | null
  profile_id: string | null
  display_name: string
  score: number
  rating_used: number
  rating_source: 'recent' | 'manual' | 'neutral'
  distance_km: number | null
  commute_minutes: number | null
  english_level: number | null
  flags: string[]
  score_parts: { rating: number; distance: number; english: number }
  location_label: string | null
  location_source: 'station' | 'area' | 'missing'
  on_site_dates: string[]
  included: boolean
}

type RequestStatus = 'reported' | 'drafting' | 'offering' | 'cover_chosen' | 'covered' | 'no_cover' | 'cancelled'

export type ExcludedPoolContact = {
  pool_id: string
  display_name: string
  reasons: string[]
}

type AffectedZone = { id: string; zone_name: string } & (
  | { job_id: string; projected_date: null }
  | { job_id: null; projected_date: string }
)

export type RequestListItem = {
  id: string
  facility_id: string
  absent_profile_id: string
  start_date: string
  end_date: string
  status: RequestStatus
}

export type CoverRequestDetail = {
  request: RequestListItem & { reason_code: Reason; reason_note: string | null; paid_hours: number | null; hourly_rate: number | null }
  facility_name: string
  facility_station: string | null
  facility_station_id: string | null
  excluded_pool: ExcludedPoolContact[]
  absent_name: string
  jobs: { id: string; scheduled_date: string }[]
  zones: AffectedZone[]
}

export type NewRequest = {
  p_facility_id: string
  p_absent_profile_id: string
  p_start_date: string
  p_end_date: string
  p_reason_code: Reason
  p_reason_note: string
  p_nearest_station_id: string | null
}

async function coverRpc<T>(name: string, params: Record<string, unknown>): Promise<T> {
  const { data, error } = await supabase.rpc(name, params)
  if (error) throw error
  return data as T
}

/** Loads station names and lines for the searchable station field. */
export async function loadCoverStations(): Promise<Station[]> {
  const { data, error } = await supabase.from('london_stations').select('id, name, lines').order('name')
  if (error) throw error
  return data ?? []
}

/** Loads explicitly assigned facilities and active cleaners in the supervisor's company. */
export async function loadCoverOptions(userId: string, companyId: string) {
  const [links, people, stations] = await Promise.all([
    supabase.from('supervisor_facilities').select('facility_id').eq('profile_id', userId),
    supabase.from('profiles').select('id, full_name, display_id').eq('company_id', companyId)
      .eq('role', 'cleaner').eq('is_active', true).order('full_name'),
    loadCoverStations(),
  ])
  if (links.error) throw links.error
  if (people.error) throw people.error
  const facilityIds = (links.data ?? []).map(({ facility_id }) => facility_id)
  let facilities: Facility[] = []
  if (facilityIds.length) {
    const { data, error } = await supabase.from('facilities').select('id, name, nearest_station_id')
      .eq('company_id', companyId).in('id', facilityIds).order('name')
    if (error) throw error
    facilities = data ?? []
  }
  return { facilities, cleaners: (people.data ?? []) as Cleaner[], stations }
}

/** Lists requests visible to the caller under RLS. */
export async function loadCoverRequests(companyId: string): Promise<RequestListItem[]> {
  const { data, error } = await supabase.from('absence_requests')
    .select('id, facility_id, absent_profile_id, start_date, end_date, status')
    .eq('company_id', companyId).order('created_at', { ascending: false })
  if (error) throw error
  return (data ?? []) as RequestListItem[]
}

/** Creates a reported absence without changing existing shifts. */
export function createCoverRequest(input: NewRequest) {
  return coverRpc<string>('supervisor_create_absence_request', input)
}

export function deleteCoverRequest(requestId: string) {
  return coverRpc<null>('supervisor_delete_absence_request', { p_request_id: requestId })
}

/** Loads the scoped request and its ranked candidates. */
export async function loadCoverRequest(requestId: string) {
  const [detail, candidates, stations] = await Promise.all([
    coverRpc<CoverRequestDetail | null>('supervisor_cover_request_detail', { p_request_id: requestId }),
    coverRpc<Candidate[]>('rank_cover_candidates', { p_request_id: requestId }),
    loadCoverStations(),
  ])
  if (!detail) throw new Error('Cover request detail returned no row')
  return { detail, candidates, stations }
}

/** Updates the station used to rank cover for this facility. */
export function saveFacilityStation(facilityId: string, stationId: string | null) {
  return coverRpc<null>('supervisor_set_facility_station', {
    p_facility_id: facilityId, p_nearest_station_id: stationId,
  })
}

/** Uses the app profile as the stable identity of a linked pool member. */
export function candidateKey(candidate: Candidate) {
  return candidate.profile_id ? `profile:${candidate.profile_id}` : `pool:${candidate.pool_id}`
}

/** Persists an explicit supervisor choice for this request. */
export function saveCandidateChoice(requestId: string, candidate: Candidate, included: boolean) {
  return coverRpc<null>('set_cover_candidate_choice', {
    p_request_id: requestId,
    p_profile_id: candidate.profile_id,
    p_pool_id: candidate.profile_id ? null : candidate.pool_id,
    p_included: included,
  })
}

/** Returns editable contact details and masked numbers. */
export function loadCoverContacts(pool: boolean) {
  return coverRpc<Contact[]>('supervisor_cover_contacts', { p_pool: pool })
}

/** Saves a pool contact or existing worker details through supervisor-only RPCs. */
export function saveCoverContact(pool: boolean, id: string | null, input: ContactInput) {
  const name = pool ? 'save_cover_pool_member' : 'supervisor_set_worker_details'
  return coverRpc<string | null>(name, { p_id: id, p_data: input })
}

/** Returns a normalized UK number, null for blank input, or undefined for invalid input. */
export function normalizeCoverPhone(input: string | null) {
  const number = (input ?? '').replace(/\s+/gu, '')
  if (!number) return null
  if (/^07[0-9]{9}$/.test(number)) return `+44${number.slice(1)}`
  if (/^0044[0-9]{10}$/.test(number)) return `+${number.slice(2)}`
  if (/^\+44[0-9]{10}$/.test(number)) return number
}

/** Logs diagnostic codes only. Database detail can contain rejected personal data. */
export function logCoverError(action: string, error: unknown) {
  const code = (error as { code?: unknown } | null)?.code
  console.error(action, typeof code === 'string' && /^[A-Z0-9]{5,8}$/.test(code) ? code : 'request_failed')
}
