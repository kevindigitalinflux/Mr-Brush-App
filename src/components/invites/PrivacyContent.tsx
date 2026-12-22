import { privacyText } from '../../pages/invites/privacyText'

export function PrivacyContent() {
  return <>{privacyText.split('\n').filter(Boolean).map((line, index) => line.startsWith('## ')
        ? <h2 className="text-lg font-bold" key={index}>{line.slice(3)}</h2>
        : line.startsWith('# ') ? <h1 className="text-2xl font-bold" key={index}>{line.slice(2)}</h1>
        : <p key={index} className="leading-relaxed">{line.startsWith('- ') ? '• ' + line.slice(2) : line}</p>)}</>
}
