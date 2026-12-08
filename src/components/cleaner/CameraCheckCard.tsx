import { useAppUpdateWork } from '../../hooks/useAppUpdateWork'
import { useEffect, useState } from 'react'
import { openCamera, readCameraPermission, stopStream, type CameraProblem as Problem } from '../../lib/cameraAccess'
import { useTranslation } from '../../lib/useTranslation'
import { CameraProblem } from '../CameraProblem'

const DONE_KEY = 'mb-camera-checked'

type State = 'hidden' | 'ask' | 'checking' | 'ok' | 'problem'

function alreadyChecked() {
  try { return localStorage.getItem(DONE_KEY) === '1' } catch { return false }
}

function markChecked() {
  try { localStorage.setItem(DONE_KEY, '1') } catch { /* private mode: the card just shows again next visit */ }
}

/**
 * One-time camera check on the cleaner's Home screen. It makes the browser show its own
 * "Allow camera?" question before the first shift, and shows guided steps if the camera is blocked.
 */
export function CameraCheckCard() {
  const t = useTranslation()
  const [state, setState] = useState<State>('hidden')
  const [problem, setProblem] = useState<Problem>('unknown')
  useAppUpdateWork(false, state === 'checking')

  useEffect(() => {
    if (alreadyChecked()) return
    let cancelled = false
    void readCameraPermission().then((permission) => {
      if (cancelled) return
      if (permission === 'granted') { markChecked(); return }
      setState('ask')
    })
    return () => { cancelled = true }
  }, [])

  async function check() {
    setState('checking')
    const result = await openCamera()
    if ('problem' in result) { setProblem(result.problem); setState('problem'); return }
    stopStream(result.stream)
    markChecked()
    setState('ok')
  }

  if (state === 'hidden') return null

  return (
    <section className="rounded-[12px] border border-[#C3C8C2] bg-white p-5 shadow-sm" aria-live="polite">
      {state === 'problem' ? (
        <CameraProblem problem={problem} onRetry={() => void check()} />
      ) : (
        <div className="flex flex-col gap-3">
          <h2 className="font-['Poppins',sans-serif] text-lg font-semibold text-[#1A1C19]">{t(state === 'ok' ? 'cam_check_ok' : 'cam_check_title')}</h2>
          {state !== 'ok' && <p className="font-['Lato',sans-serif] text-base text-[#434844]">{t('cam_check_body')}</p>}
          {state !== 'ok' && (
            <button type="button" onClick={() => void check()} disabled={state === 'checking'}
              className="h-14 w-full rounded-[12px] bg-[#B8A77A] font-['Poppins',sans-serif] text-base font-semibold text-[#1A1C19] hover:bg-[#a8976a] disabled:opacity-50">
              {t(state === 'checking' ? 'cam_checking' : 'cam_check_button')}
            </button>
          )}
        </div>
      )}
    </section>
  )
}
