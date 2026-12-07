import { cameraHelpKind, type CameraProblem as Problem } from '../lib/cameraAccess'
import { useTranslation } from '../lib/useTranslation'

interface Props {
  problem: Problem
  onRetry: () => void
  onClose?: () => void
  /** True on the black full-screen camera, false on the ivory Home card. */
  dark?: boolean
}

const MESSAGE: Record<Exclude<Problem, 'blocked'>, string> = {
  busy: 'cam_busy', missing: 'cam_missing', unsupported: 'cam_unsupported', unknown: 'cam_unknown',
}

/**
 * Explains why the camera did not open and, when it is switched off, shows the exact steps for this
 * phone's browser. A web page cannot flip a blocked camera on by itself, so it guides and re-checks.
 */
export function CameraProblem({ problem, onRetry, onClose, dark = false }: Props) {
  const t = useTranslation()
  const kind = cameraHelpKind(navigator.userAgent, navigator.maxTouchPoints)
  const text = dark ? 'text-white' : 'text-[#1A1C19]'
  const soft = dark ? 'text-white/80' : 'text-[#434844]'

  return (
    <div role="alert" className={`mx-auto flex w-full max-w-[360px] flex-col gap-4 px-6 text-left ${text}`}>
      <h2 className="font-['Poppins',sans-serif] text-xl font-semibold">
        {problem === 'blocked' ? t('cam_blocked_title') : t(MESSAGE[problem])}
      </h2>
      {problem === 'blocked' && (
        <>
          <p className={`font-['Lato',sans-serif] text-base ${soft}`}>{t('cam_blocked_body')}</p>
          <ol className="flex flex-col gap-3">
            {[1, 2, 3].map((n) => (
              <li key={n} className="flex items-start gap-3">
                <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-[#B8A77A] font-['Poppins',sans-serif] text-sm font-semibold text-[#1A1C19]">{n}</span>
                <span className={`pt-0.5 font-['Lato',sans-serif] text-base ${text}`}>{t(`cam_steps_${kind.replace('-', '_')}_${n}`)}</span>
              </li>
            ))}
          </ol>
        </>
      )}
      <button type="button" onClick={onRetry}
        className="h-14 w-full rounded-[12px] bg-[#B8A77A] font-['Poppins',sans-serif] text-base font-semibold text-[#1A1C19] hover:bg-[#a8976a]">
        {t('cam_try_again')}
      </button>
      {onClose && (
        <button type="button" onClick={onClose}
          className={`h-12 w-full rounded-[12px] border font-['Poppins',sans-serif] text-sm font-semibold ${dark ? 'border-white/40 text-white' : 'border-[#C3C8C2] text-[#1A1C19]'}`}>
          {t('cam_close')}
        </button>
      )}
      <p className={`text-center font-['Lato',sans-serif] text-sm ${soft}`}>{t('cam_call_supervisor')}</p>
    </div>
  )
}
