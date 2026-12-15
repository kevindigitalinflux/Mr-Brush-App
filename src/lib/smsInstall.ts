export const smsInstallResultKeys = {
  queued: 'sms_install_queued', sms_disabled: 'sms_install_disabled', test_mode: 'sms_install_test_mode',
  no_phone: 'sms_install_no_phone', already_sent_today: 'sms_install_already',
  daily_cap: 'sms_install_daily_cap', not_allowed: 'sms_install_not_allowed',
} as const

/** Maps server results to a known translation key. */
export function smsInstallResultKey(code: unknown) {
  if (typeof code === 'string' && Object.hasOwn(smsInstallResultKeys, code)) {
    return smsInstallResultKeys[code as keyof typeof smsInstallResultKeys]
  }
  return 'sms_install_error'
}
