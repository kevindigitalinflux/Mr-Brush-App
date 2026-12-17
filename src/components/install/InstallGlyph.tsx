/** Draws a monochrome device glyph alongside the visible button label. */
export function InstallGlyph({ phone }: { phone: 'android' | 'ios' }) {
  return <svg aria-hidden="true" width="24" height="24" viewBox="0 0 24 24" className="shrink-0">
    {phone === 'ios' ? <path fill="currentColor" d="M17.2 12.5c0-2 1-3.5 2.6-4.4-1.2-1.6-2.7-2.2-4.1-2.2-1.5 0-2.5.8-3.6.8-1.2 0-2.3-.8-3.8-.8C5.5 5.9 3 8.4 3 12c0 4 2.9 9.2 5.5 9.2 1.3 0 2.1-.8 3.6-.8 1.4 0 2.3.8 3.6.8 2.3 0 4.4-3.9 5-5.6-2.2-.8-3.5-2.5-3.5-3.1zM15.2 4.5c.8-.9 1.4-2.1 1.4-3.4-1.2.1-2.5.9-3.3 1.7-.7.8-1.4 2-1.3 3.2 1.2.1 2.4-.6 3.2-1.5z" /> : <>
      <path d="M7 7 5 4m12 3 2-3" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
      <path d="M2 18a10 10 0 0 1 20 0v2H2z" fill="currentColor" />
      <circle cx="8" cy="14.5" r="1" fill="#2F4A3D" /><circle cx="16" cy="14.5" r="1" fill="#2F4A3D" />
    </>}
  </svg>
}
