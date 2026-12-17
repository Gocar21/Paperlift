export const OCR_LANGS = [
  ['eng', 'English'],
  ['tgl', 'Filipino (Tagalog)'],
  ['spa', 'Spanish'],
  ['fra', 'French'],
  ['deu', 'German'],
  ['por', 'Portuguese'],
  ['ita', 'Italian'],
  ['nld', 'Dutch'],
  ['ind', 'Indonesian'],
  ['vie', 'Vietnamese'],
  ['chi_sim', 'Chinese (Simplified)'],
  ['jpn', 'Japanese'],
  ['kor', 'Korean'],
]

const KEY = 'paperlift.ocrLang'

export function getOcrLang() {
  try {
    return localStorage.getItem(KEY) || 'eng'
  } catch {
    return 'eng'
  }
}

export function setOcrLang(lang) {
  try {
    localStorage.setItem(KEY, lang)
  } catch {
    /* private mode */
  }
}
