import type { Language } from '../../lib/i18n'
const options = [{ code: 'en', name: 'English', flag: 'gb' }, { code: 'es', name: 'Español', flag: 'es' }, { code: 'pt', name: 'Português', flag: 'pt' }] as const

export function InviteLanguagePicker({ language, onChange }: { language: Language; onChange(language: Language): void }) {
  return <div className="grid grid-cols-3 gap-2">
    {options.map(option => <button key={option.code} type="button" aria-pressed={language === option.code}
      className="flex min-h-12 flex-col items-center justify-center gap-1 rounded-lg border border-[#D0CFCA] p-2 text-sm aria-pressed:bg-[#E3E3DD]"
      onClick={() => onChange(option.code)}>
      <img src={'https://flagcdn.com/w80/' + option.flag + '.png'} alt="" className="h-5 w-7 rounded-sm object-cover" />
      {option.name}
    </button>)}
  </div>
}
