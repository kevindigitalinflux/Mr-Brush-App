const appleMobile = /iPhone|iPad|iPod/i
const embeddedApp = /FBAN|FBAV|Instagram|TikTok|musical_ly|Snapchat|Line\//i

/** Identifies the install platform without relying on viewport size. */
export function detectPlatform(userAgent: string, platform: string, maxTouchPoints: number): 'android' | 'ios' | 'desktop' {
  if (/Android/i.test(userAgent)) return 'android'
  if (appleMobile.test(userAgent) || (platform === 'MacIntel' && maxTouchPoints > 0)) return 'ios'
  return 'desktop'
}

/** Identifies in-app browsers that need to hand off installation to a full browser. */
export function inAppBrowser(userAgent: string): 'ios-webview' | 'android-webview' | null {
  if (/Android/i.test(userAgent)) return /;\s*wv\)/i.test(userAgent) || embeddedApp.test(userAgent) ? 'android-webview' : null
  if (!appleMobile.test(userAgent)) return null
  if (embeddedApp.test(userAgent)) return 'ios-webview'
  return /Safari\/|CriOS\/|FxiOS\//i.test(userAgent) ? null : 'ios-webview'
}
