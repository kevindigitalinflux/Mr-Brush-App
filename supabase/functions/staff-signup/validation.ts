export function text(value: unknown) {
  return typeof value === 'string' ? value.trim() : ''
}

export function mobile(value: unknown) {
  const number = text(value).replace(/\s/g, '').replace(/^0044/, '+44').replace(/^07/, '+447')
  return /^\+447\d{9}$/.test(number) ? number : null
}

export function validPassword(value: unknown, name = '', phone = '') {
  if (typeof value !== 'string' || value.length < 10 || new TextEncoder().encode(value).length > 72) return false
  const normalized = value.toLowerCase().trim()
  const digits = value.replace(/\D/g, '')
  return normalized !== name.toLowerCase().trim() && (!phone || (digits !== phone.replace(/\D/g, '') && mobile(value) !== phone))
    && !['password123', 'password1234', '1234567890', 'qwerty12345', 'welcome123', 'letmein123', '123456789012'].includes(normalized)
}

export function validContactEmail(value: unknown) {
  const email = text(value)
  return email.length > 0 && email.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)
}

function hasControl(value: string) {
  return Array.from(value).some(character => character.charCodeAt(0) < 32 || character.charCodeAt(0) === 127)
}

export function signupFields(body: Record<string, unknown>, staffType: unknown) {
  const supervisor = staffType === "supervisor"
  if (!["permanent", "replacement", "supervisor"].includes(String(staffType))) return null
  const fullName = text(body.full_name)
  const phone = mobile(body.phone)
  const email = text(body.contact_email).toLowerCase()
  const area = text(body.area)
  const station = text(body.station_id)
  const level = body.english_level
  if (fullName.length < 2 || fullName.length > 80 || hasControl(fullName)
    || !phone || !validPassword(body.password, fullName, phone)
    || !['en', 'es', 'pt'].includes(text(body.language)) || (!supervisor && (!Number.isInteger(level) || Number(level) < 1 || Number(level) > 5))
    || body.consent !== true || body.privacy_ack !== true || body.privacy_version !== "2026-12-22"
    || area.length > 80 || (!supervisor && !area && !station) || !validContactEmail(email)
    || hasControl(area) || (station && !/^[A-Z0-9]{1,32}$/.test(station))) return null
  return {
    p_full_name: fullName, p_phone: phone, p_language: text(body.language),
    p_contact_email: email, p_area_label: area || null, p_station_id: supervisor ? null : station || null,
    p_area_latitude: null, p_area_longitude: null, p_english_level: supervisor ? null : Number(level), p_consent: true, p_privacy_ack: true, p_privacy_version: "2026-12-22",
  }
}
