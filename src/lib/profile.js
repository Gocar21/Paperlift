// "My info": details the user saves once (on this device only) to auto-fill forms.

const KEY = 'paperlift.profile'
const SIG_KEY = 'paperlift.signature'

export const PROFILE_FIELDS = [
  { key: 'fullName', label: 'Full name', autoComplete: 'name' },
  { key: 'firstName', label: 'First name', autoComplete: 'given-name' },
  { key: 'middleName', label: 'Middle name', autoComplete: 'additional-name' },
  { key: 'lastName', label: 'Last name', autoComplete: 'family-name' },
  { key: 'email', label: 'Email', autoComplete: 'email', type: 'email' },
  { key: 'phone', label: 'Phone', autoComplete: 'tel', type: 'tel' },
  { key: 'birthDate', label: 'Date of birth', autoComplete: 'bday', placeholder: 'e.g. 03/14/1998…' },
  { key: 'gender', label: 'Sex / gender', autoComplete: 'sex' },
  { key: 'civilStatus', label: 'Civil status', autoComplete: 'off' },
  { key: 'nationality', label: 'Nationality', autoComplete: 'off' },
  { key: 'address', label: 'Street address', autoComplete: 'street-address' },
  { key: 'city', label: 'City', autoComplete: 'address-level2' },
  { key: 'state', label: 'State / province', autoComplete: 'address-level1' },
  { key: 'zip', label: 'ZIP / postal code', autoComplete: 'postal-code' },
  { key: 'country', label: 'Country', autoComplete: 'country-name' },
  { key: 'occupation', label: 'Occupation / position', autoComplete: 'organization-title' },
  { key: 'company', label: 'Company / school', autoComplete: 'organization' },
]

// Order matters: specific patterns before general ones.
const RULES = [
  ['signature', /signature|sign here|lagda/],
  ['birthPlace', /place of birth|birthplace|lugar ng kapanganakan/],
  ['birthDate', /birth|\bdob\b|kapanganakan|birthday/],
  ['age', /^age$|\bage\b(?!ncy|nt)|edad/],
  ['today', /^date$|^date signed|date today|today'?s date|^petsa$|^date of (application|filing|request)/],
  ['email', /e-?mail/],
  ['phone', /phone|mobile|cell|contact (no|number|#)|tel(ephone)?\b|telepono/],
  ['firstName', /first name|given name|forename|pangalan(?! ng)/],
  ['middleName', /middle name|middle initial|\bm\.?i\.?$/],
  ['lastName', /last name|surname|family name|apelyido/],
  ['fullName', /^name$|full name|printed name|print name|name of (applicant|employee|student|client|patient|requester|owner)|applicant'?s name|your name|^name \(|^name of|employee name|student name|complete name|buong pangalan/],
  ['zip', /zip|postal|post ?code/],
  ['city', /city|municipality|town|lungsod/],
  ['state', /state|province|region|county|lalawigan/],
  ['country', /country|bansa/],
  ['address', /address|street|residence|tirahan/],
  ['gender', /\bsex\b|gender|kasarian/],
  ['civilStatus', /civil status|marital/],
  ['nationality', /nationality|citizenship/],
  ['occupation', /occupation|position|job title|designation|trabaho/],
  ['company', /company|employer|organi[sz]ation|school|institution|agency|office/],
]

export function loadProfile() {
  try {
    const p = JSON.parse(localStorage.getItem(KEY) || '{}')
    return { custom: [], ...p }
  } catch {
    return { custom: [] }
  }
}

export function saveProfile(p) {
  localStorage.setItem(KEY, JSON.stringify(p))
}

export function profileIsEmpty(p) {
  return !PROFILE_FIELDS.some((f) => p[f.key]?.trim()) && !(p.custom || []).some((c) => c.value?.trim())
}

export function loadSignature() {
  try {
    return localStorage.getItem(SIG_KEY) || ''
  } catch {
    return ''
  }
}

export function saveSignature(dataUrl) {
  try {
    localStorage.setItem(SIG_KEY, dataUrl)
  } catch {
    /* storage full */
  }
}

export function forgetSignature() {
  try {
    localStorage.removeItem(SIG_KEY)
  } catch {
    /* storage unavailable */
  }
}

function age(birth) {
  const d = new Date(birth)
  if (Number.isNaN(d.getTime())) return ''
  const now = new Date()
  let a = now.getFullYear() - d.getFullYear()
  const m = now.getMonth() - d.getMonth()
  if (m < 0 || (m === 0 && now.getDate() < d.getDate())) a--
  return a > 0 && a < 130 ? String(a) : ''
}

export function todayString() {
  return new Intl.DateTimeFormat(undefined, { year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date())
}

/** Works out what to put in a field with this label, or '' if unknown. */
export function valueForLabel(label, profile) {
  const l = (label || '').toLowerCase().replace(/[^\p{L}\p{N}'#\s()./-]/gu, ' ').replace(/\s+/g, ' ').trim()
  if (!l) return ''
  for (const c of profile.custom || []) {
    if (c.label?.trim() && c.value?.trim() && l.includes(c.label.toLowerCase().trim())) return c.value
  }
  for (const [key, re] of RULES) {
    if (!re.test(l)) continue
    if (key === 'signature') return ''
    if (key === 'today') return todayString()
    if (key === 'age') return age(profile.birthDate)
    if (key === 'fullName') {
      const full =
        profile.fullName?.trim() ||
        [profile.firstName, profile.middleName, profile.lastName].filter((s) => s?.trim()).join(' ')
      return full
    }
    if (key === 'middleName' && /initial|\bm\.?i\.?$/.test(l)) return profile.middleName?.trim()?.[0] ? `${profile.middleName.trim()[0]}.` : ''
    if (key === 'address' && !/email/.test(l)) {
      if (/home|permanent|present|mailing|complete|full/.test(l) && profile.address)
        return [profile.address, profile.city, profile.state, profile.zip].filter((s) => s?.trim()).join(', ')
      return profile.address || ''
    }
    if (key === 'birthPlace') return profile.birthPlace || ''
    return profile[key] || ''
  }
  // "Applicant name", "Name of member"… but not someone else's name
  if (/\bname\b/.test(l) && !/\b(father|mother|spouse|husband|wife|child|children|parent|guardian|contact|emergency|maiden|company|business|school|employer|bank|account|beneficiary|reference|witness|doctor|physician|agent|street|file|user|pet|event|product|project|team|organi[sz]ation)\b/.test(l))
    return profile.fullName?.trim() || [profile.firstName, profile.middleName, profile.lastName].filter((s) => s?.trim()).join(' ')
  return ''
}
