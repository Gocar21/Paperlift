// Shows Excel cell values the way the spreadsheet did: dates, times, percentages and currency
// are all stored as plain numbers, and only the cell's number format says what they mean.

const BUILTIN = {
  1: '0',
  2: '0.00',
  3: '#,##0',
  4: '#,##0.00',
  9: '0%',
  10: '0.00%',
  14: 'm/d/yyyy',
  15: 'd-mmm-yy',
  16: 'd-mmm',
  17: 'mmm-yy',
  18: 'h:mm AM/PM',
  19: 'h:mm:ss AM/PM',
  20: 'h:mm',
  21: 'h:mm:ss',
  22: 'm/d/yyyy h:mm',
  37: '#,##0',
  38: '#,##0',
  39: '#,##0.00',
  40: '#,##0.00',
  45: 'mm:ss',
  46: '[h]:mm:ss',
  47: 'mm:ss.0',
}
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']
const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']
const pad = (n, w = 2) => String(n).padStart(w, '0')

/** @param {number} id  @param {Record<number, string>} custom formats declared in styles.xml */
export function formatCode(id, custom) {
  return custom[id] ?? BUILTIN[id] ?? 'General'
}

export function formatNumber(value, code, date1904 = false) {
  const n = Number(value)
  if (value === '' || !Number.isFinite(n)) return String(value)
  // Sections are positive;negative;zero;text. The first one is enough to know the kind of value.
  const first = code.split(';')[0]
  const bare = first.replace(/"[^"]*"|\\.|_.|\*./g, '')
  const elapsed = /\[(h+|m+|s+)\]/i.test(bare)
  const plain = bare.replace(/\[[^\]]*\]/g, '')
  if (elapsed || (/[ymdhs]/i.test(plain) && !/general/i.test(plain))) return formatDate(n, first, date1904)

  // Excel shows at most 15 digits, which also hides 0.30000000000000004.
  if (!/[0#?]/.test(plain) || /e[+-]|\//i.test(plain)) return String(Number(n.toPrecision(15)))
  const percent = plain.includes('%')
  const digits = /\.([0#?]+)/.exec(plain)?.[1] ?? ''
  const number = new Intl.NumberFormat('en-US', {
    useGrouping: /[0#?],[0#?]/.test(plain),
    minimumIntegerDigits: Math.min(21, Math.max(1, (plain.split('.')[0].match(/0/g) || []).length)),
    minimumFractionDigits: (digits.match(/0/g) || []).length,
    maximumFractionDigits: digits.length,
  }).format(Math.abs(percent ? n * 100 : n))
  const symbol = /\[\$([^\-\]]+)/.exec(first)?.[1] ?? /[$€£¥₱₩₹]/.exec(first)?.[0] ?? ''
  const symbolFirst = !symbol || first.indexOf(symbol) < first.search(/[0#?]/)
  return `${n < 0 ? '-' : ''}${symbolFirst ? symbol : ''}${number}${percent ? '%' : ''}${symbolFirst ? '' : ` ${symbol}`}`
}

function formatDate(serial, code, date1904) {
  // Excel counts days from 1899-12-30 (it believes 1900 was a leap year), or from 1904 on old Macs.
  const days = date1904 ? serial + 1462 : serial < 60 ? serial + 1 : serial
  const d = new Date(Math.round((days - 25569) * 86400) * 1000)
  const ampm = /am\/pm|a\/p/i.test(code)
  const hour = d.getUTCHours()
  const tokens = code.match(/"[^"]*"|\\.|\[[^\]]*\]|am\/pm|a\/p|y+|m+|d+|h+|s+|\.0+|_.|\*.|./gi) || []
  const unit = (t) => /^\[?([hms])/i.exec(t)?.[1].toLowerCase()
  let out = ''
  tokens.forEach((t, i) => {
    const low = t.toLowerCase()
    if (t[0] === '"') out += t.slice(1, -1)
    else if (t[0] === '\\') out += t[1]
    else if (/^\[h+\]$/.test(low)) out += Math.floor(serial * 24 + 1e-9)
    else if (/^\[m+\]$/.test(low)) out += Math.floor(serial * 1440 + 1e-9)
    else if (/^\[s+\]$/.test(low)) out += Math.round(serial * 86400)
    else if (t[0] === '[' || t[0] === '_' || t[0] === '*' || /^\.0+$/.test(t)) return
    else if (low === 'am/pm') out += hour < 12 ? 'AM' : 'PM'
    else if (low === 'a/p') out += hour < 12 ? 'A' : 'P'
    else if (low[0] === 'y') out += low.length <= 2 ? pad(d.getUTCFullYear() % 100) : d.getUTCFullYear()
    else if (low[0] === 'd') {
      const name = DAYS[d.getUTCDay()]
      out += low.length === 1 ? d.getUTCDate() : low.length === 2 ? pad(d.getUTCDate()) : low.length === 3 ? name.slice(0, 3) : name
    } else if (low[0] === 'h') {
      const h = ampm ? hour % 12 || 12 : hour
      out += low.length > 1 ? pad(h) : h
    } else if (low[0] === 's') out += low.length > 1 ? pad(d.getUTCSeconds()) : d.getUTCSeconds()
    else if (low[0] === 'm') {
      // "m" means minutes right after hours or right before seconds, and months everywhere else.
      const before = tokens.slice(0, i).reverse().map(unit).find(Boolean)
      const after = tokens.slice(i + 1).map(unit).find(Boolean)
      if (low.length <= 2 && (before === 'h' || after === 's')) out += low.length > 1 ? pad(d.getUTCMinutes()) : d.getUTCMinutes()
      else {
        const m = d.getUTCMonth()
        out += low.length === 1 ? m + 1 : low.length === 2 ? pad(m + 1) : low.length === 3 ? MONTHS[m].slice(0, 3) : MONTHS[m]
      }
    } else out += t
  })
  return out.trim()
}
