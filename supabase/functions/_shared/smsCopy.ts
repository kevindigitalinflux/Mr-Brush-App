const installLink = 'https://app.mrbrushandco.co.uk/install'
const smsCopy = {
  install_link: {
    en: 'Mr Brush & Co: install the app on your phone here: {link} Your sign-in ID is {id}.',
    es: 'Mr Brush & Co: instala la app en tu telefono aqui: {link} Tu ID de acceso es {id}.',
    pt: 'Mr Brush & Co: instale a app no seu telefone aqui: {link} O seu ID de acesso e {id}.',
  },
}

/** Renders the same text for review and delivery. */
export function renderSms(kind: keyof typeof smsCopy, params: { display_id: string }, language?: string | null) {
  const locale = language === 'es' || language === 'pt' ? language : 'en'
  return smsCopy[kind][locale].replace('{link}', installLink).replace('{id}', () => params.display_id)
}

const basicGsm = new Set(Array.from(
  "@£$¥èéùìòÇ\nØø\rÅåΔ_ΦΓΛΩΠΨΣΘΞÆæßÉ !\"#¤%&'()*+,-./0123456789:;<=>?¡ABCDEFGHIJKLMNOPQRSTUVWXYZÄÖÑÜ§¿abcdefghijklmnopqrstuvwxyzäöñüà",
))

/** Rejects content that cannot fit in one basic GSM 03.38 segment. */
export function smsText(content: string): 'sms_not_gsm7' | 'sms_too_long' | null {
  if (!content || Array.from(content).some((character) => !basicGsm.has(character))) return 'sms_not_gsm7'
  return content.length > 160 ? 'sms_too_long' : null
}
