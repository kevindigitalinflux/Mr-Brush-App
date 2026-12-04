import type { ComponentProps } from 'react'

export const headerIconClass = 'relative flex h-10 w-10 shrink-0 items-center justify-center rounded-full border border-[#D0CFCA] bg-white text-[#1A1C19] transition-colors hover:bg-[#F4F4EE] focus-visible:ring-2 focus-visible:ring-[#2F4A3D]'

/** Applies the common control style to a portal header button. */
export function HeaderIconButton({ className, ...props }: ComponentProps<'button'>) {
  return <button type="button" className={className ? `${headerIconClass} ${className}` : headerIconClass} {...props} />
}

/** Shows the globe used by both portal language pickers. */
export function HeaderGlobe() {
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
      <circle cx="12" cy="12" r="10" />
      <path d="M2 12h20M12 2a15.3 15.3 0 0 1 4 10 15.3 15.3 0 0 1-4 10 15.3 15.3 0 0 1-4-10 15.3 15.3 0 0 1 4-10z" strokeLinecap="round" />
    </svg>
  )
}
