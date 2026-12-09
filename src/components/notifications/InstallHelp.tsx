import { useState } from 'react'
import { useAppInstall } from '../../lib/installApp'
import { useTranslation } from '../../lib/useTranslation'
import { setupPrimary } from './styles'

export function InstallHelp({ onInstalled }: { onInstalled?: () => void }) {
  const { installed, available, install, apple } = useAppInstall()
  const t = useTranslation()
  const [failed, setFailed] = useState(false)

  if (installed) return <p className="text-sm text-[#2F4A3D]">{t('setup_installed')}</p>

  return (
    <div className="space-y-3 text-sm text-[#434B4D]">
      {apple ? (
        <>
          <ol className="list-decimal space-y-1 pl-5">
            <li>{t('setup_ios_share')}{' '}
              <svg className="inline align-text-bottom" width="16" height="16" viewBox="0 0 24 24"
                fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M12 15V3m-4 4 4-4 4 4M7 12H4v9h16v-9h-3" />
              </svg>
            </li>
            <li>{t('setup_ios_add')}</li>
            <li>{t('setup_ios_open')}</li>
          </ol>
          <p>{t('setup_ios_switch')}</p>
        </>
      ) : <p>{t(available ? 'setup_install_body' : 'setup_install_menu')}</p>}
      {available && <button type="button" className={setupPrimary} onClick={() => {
        void install().then((accepted) => { if (accepted) onInstalled?.() }).catch(() => { setFailed(true); console.warn('The app install prompt failed.') })
      }}>{t('setup_install_button')}</button>}
      {failed && <p role="alert">{t('setup_install_menu')}</p>}
    </div>
  )
}
