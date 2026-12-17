import type { ReactNode } from 'react'

/** Emphasizes the tap targets marked in localized instructions. */
export function InstallInstruction({ text }: { text: string }) {
  return <>{text.split('*').map((part, index) =>
    index % 2 ? <strong key={index}>{part}</strong> : part
  )}</>
}

/** Pairs one numbered instruction with a replaceable illustration. */
export function InstallStepCard({ number, text, picture, children }: {
  number: number; text: string; picture: ReactNode; children?: ReactNode
}) {
  return <li className="min-w-0 space-y-3 rounded-xl border border-[#D0CFCA] bg-[#F4F4EE] p-3 text-[#1A1C19] sm:p-5">
    <div className="flex items-start gap-3">
      <span aria-hidden="true" className="grid size-10 shrink-0 place-items-center rounded-full bg-[#2F4A3D] text-xl font-bold text-white">{number}</span>
      <p className="self-center text-lg leading-snug"><InstallInstruction text={text} /></p>
    </div>
    {picture}
    {children}
  </li>
}

export const stepList = 'list-none space-y-3'
export const stepDisclosure = 'flex min-h-12 cursor-pointer items-center justify-between gap-3 rounded-xl border border-[#D0CFCA] bg-[#F4F4EE] px-3 py-2 text-lg text-[#1A1C19] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#2F4A3D] [&::-webkit-details-marker]:hidden'
