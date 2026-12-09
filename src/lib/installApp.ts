import { useEffect, useState } from 'react'

type InstallPrompt = Event & { prompt(): Promise<unknown>; userChoice: Promise<{ outcome: string }> }
let prompt: InstallPrompt | null = null
const changes = new EventTarget()
if (typeof window !== 'undefined') {
  window.addEventListener('beforeinstallprompt', (event) => {
    event.preventDefault()
    prompt = event as InstallPrompt
    changes.dispatchEvent(new Event('change'))
  })
  window.addEventListener('appinstalled', () => {
    prompt = null
    changes.dispatchEvent(new Event('change'))
  })
}

export function isInstalledApp() {
  return matchMedia('(display-mode: standalone)').matches
    || (navigator as Navigator & { standalone?: boolean }).standalone === true
}

export function isAppleMobile() {
  return /iPhone|iPad|iPod/.test(navigator.userAgent)
    || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)
}

export function useAppInstall() {
  const [installed, setInstalled] = useState(isInstalledApp)
  const [available, setAvailable] = useState(() => !!prompt)
  useEffect(() => {
    const refresh = () => { setAvailable(!!prompt); setInstalled(isInstalledApp()) }
    const mode = matchMedia('(display-mode: standalone)')
    mode.addEventListener('change', refresh)
    changes.addEventListener('change', refresh)
    return () => {
      mode.removeEventListener('change', refresh)
      changes.removeEventListener('change', refresh)
    }
  }, [])

  async function install() {
    const event = prompt
    if (!event) return
    prompt = null
    setAvailable(false)
    await event.prompt()
    const choice = await event.userChoice
    if (choice.outcome === 'accepted') setInstalled(true)
    return choice.outcome === 'accepted'
  }

  return { installed, available, install, apple: isAppleMobile() }
}
