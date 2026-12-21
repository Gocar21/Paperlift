// Turns positioned text (from a PDF text layer or from OCR) back into structured,
// editable HTML: paragraphs, headings, lists, alignment, bold/italic and line breaks.
import { escapeHtml } from './files.js'
import { readingOrder } from './columns.js'

const BULLET_RE = /^\s*([•●○◦▪■□►▸‣⁃∙·➢➤✓✔\-–—*]|[])\s+/
const NUMBER_RE = /^\s*(\d{1,3})[.)]\s+/
const FORM_RE = /_{3,}|☐/
const PAGE_NO_RE = /^(page\s*)?\d{1,4}(\s*(of|\/)\s*\d{1,4})?$/i

function median(arr) {
  if (!arr.length) return 0
  const s = [...arr].sort((a, b) => a - b)
  const m = s.length >> 1
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2
}

function weightedMedian(pairs) {
  // pairs: [value, weight]
  const s = pairs.filter((p) => p[1] > 0).sort((a, b) => a[0] - b[0])
  const total = s.reduce((t, p) => t + p[1], 0)
  let acc = 0
  for (const [v, w] of s) {
    acc += w
    if (acc >= total / 2) return v
  }
  return s.length ? s[s.length - 1][0] : 0
}

/** Groups PDF text items into lines of styled runs. */
function itemsToLines(items) {
  const sorted = [...items].sort((a, b) => a.base - b.base || a.x - b.x)
  const lines = []
  for (const it of sorted) {
    let line = null
    for (let i = lines.length - 1; i >= Math.max(0, lines.length - 3); i--) {
      const l = lines[i]
      if (Math.abs(l.base - it.base) <= Math.min(l.size, it.size) * 0.45) {
        line = l
        break
      }
    }
    if (!line) {
      line = { base: it.base, size: it.size, items: [] }
      lines.push(line)
    }
    line.items.push(it)
  }

  return lines.map((l) => {
    l.items.sort((a, b) => a.x - b.x)
    const runs = []
    let prev = null
    for (const it of l.items) {
      let text = it.str
      if (prev) {
        const gap = it.x - (prev.x + prev.w)
        const spaced = /\s$/.test(prev.str) || /^\s/.test(text)
        if (gap > it.size * 2.2) text = `${spaced ? '' : ' '}  ${text.replace(/^\s+/, '')}`
        else if (gap > it.size * 0.12 && !spaced) text = ` ${text}`
      }
      const last = runs[runs.length - 1]
      if (last && !!last.bold === !!it.bold && !!last.italic === !!it.italic && !!last.mark === !!it.mark) last.text += text
      else runs.push({ text, bold: it.bold, italic: it.italic, mark: it.mark })
      prev = it
    }
    const sizes = l.items.map((it) => [it.size, it.str.length])
    const first = l.items[0]
    const lastIt = l.items[l.items.length - 1]
    return {
      runs,
      items: l.items,
      x0: first.x,
      x1: lastIt.x + lastIt.w,
      base: l.base,
      size: weightedMedian(sizes) || l.size,
    }
  })
}

/**
 * Converts tesseract output to positioned items (canvas px), one per word, all
 * words of a line sharing its baseline. Low-confidence words get `mark`.
 */
export function ocrToItems(data, { minConfidence = 60 } = {}) {
  const items = []
  let uncertain = 0
  for (const block of data.blocks || [])
    for (const para of block.paragraphs || [])
      for (const line of para.lines || []) {
        const words = (line.words || []).filter((w) => w.text && w.text.trim())
        if (!words.length) continue
        const hs = words.map((w) => w.bbox.y1 - w.bbox.y0).sort((a, b) => a - b)
        const size = Math.max(4, hs[hs.length >> 1] / 0.8)
        const base = line.baseline && line.baseline.y1 > 0 ? (line.baseline.y0 + line.baseline.y1) / 2 : line.bbox.y1
        for (const w of words) {
          const low = w.confidence < minConfidence && /[\p{L}\p{N}]/u.test(w.text)
          if (low) uncertain++
          items.push({ str: w.text, x: w.bbox.x0, w: w.bbox.x1 - w.bbox.x0, base, size, bold: false, italic: false, mark: low, box: w.bbox })
        }
      }
  return { items, uncertain }
}

/**
 * Adds a form's blank lines ("______") and checkboxes ("☐") as text items so
 * they survive conversion. marks are in canvas px; scale = px per item unit.
 */
export function injectMarks(items, marks, scale = 1) {
  if (!marks) return items
  const out = [...items]
  const sizes = items.map((i) => i.size).sort((a, b) => a - b)
  const body = sizes[sizes.length >> 1] || 11
  for (const b of marks.boxes) {
    const box = { x0: b.x0 / scale, x1: b.x1 / scale, y0: b.y0 / scale, y1: b.y1 / scale }
    // a round letter inside a real word (the O in FORM) is not a checkbox
    const inWord = items.some((it) => {
      const letters = (it.str.match(/[\p{L}\p{N}]/gu) || []).length
      // short words count too (the o in "for"), unless the box is most of it: then it was misread
      if (letters < 4 && !(letters >= 2 && box.x1 - box.x0 < it.w * 0.55)) return false
      const ox = Math.min(it.x + it.w, box.x1) - Math.max(it.x, box.x0)
      return ox > (box.x1 - box.x0) * 0.5 && it.base > box.y0 && it.base - it.size < box.y1
    })
    if (inWord) continue
    // drop OCR misreads of the box itself ("[J", "O", "0", "|")
    for (let i = out.length - 1; i >= 0; i--) {
      const it = out[i]
      if (!it.box) continue
      const ox = Math.min(it.x + it.w, box.x1) - Math.max(it.x, box.x0)
      if (ox > (box.x1 - box.x0) * 0.5 && it.str.length <= 3 && Math.abs(it.base - box.y1) < body) out.splice(i, 1)
    }
    out.push({ str: '☐', x: box.x0, w: box.x1 - box.x0, base: box.y1 - (box.y1 - box.y0) * 0.1, size: body, bold: false, italic: false })
  }
  for (const r of marks.rules) {
    let x0 = r.x0 / scale
    const x1 = r.x1 / scale
    const y = r.y0 / scale
    // already text there (typed underscores, underlined words)?
    const covered = out.some((it) => {
      const ox = Math.min(it.x + it.w, x1) - Math.max(it.x, x0)
      return ox > (x1 - x0) * 0.3 && it.base <= y + body * 0.4 && it.base > y - body * 1.2
    })
    if (covered) continue
    // a short answer at the start of the line: the blank is what's left after it
    for (const it of out)
      if (it.x < x0 + body * 2 && it.x + it.w > x0 + body * 0.3 && it.base <= y + body * 0.4 && it.base > y - body * 1.2) x0 = it.x + it.w + body * 0.3
    if (x1 - x0 < body) continue
    const n = Math.max(3, Math.min(80, Math.round((x1 - x0) / (body * 0.5))))
    out.push({ str: '_'.repeat(n), x: x0, w: x1 - x0, base: y - body * 0.05, size: body, bold: false, italic: false, blank: true })
  }
  return out
}

const lineText = (l) => l.runs.map((r) => r.text).join('')

function dropPageNumbers(lines) {
  if (lines.length < 3) return lines
  const out = [...lines]
  const isNo = (l) => PAGE_NO_RE.test(lineText(l).trim())
  if (isNo(out[out.length - 1])) out.pop()
  if (out.length && isNo(out[0])) out.shift()
  return out
}

function runsHtml(runs, { inHeading } = {}) {
  // merge adjacent runs with identical styling first
  const merged = []
  for (const r of runs) {
    const last = merged[merged.length - 1]
    if (last && !!last.bold === !!r.bold && !!last.italic === !!r.italic && !!last.mark === !!r.mark && !r.br && !last.br)
      last.text += r.text
    else merged.push({ ...r })
  }
  return merged
    .map((r) => {
      if (r.br) return '<br>'
      let h = escapeHtml(r.text)
      if (!h) return ''
      if (r.italic) h = `<em>${h}</em>`
      if (r.bold && !inHeading) h = `<strong>${h}</strong>`
      if (r.mark) h = `<mark>${h}</mark>`
      return h
    })
    .join('')
}

const bodySize = (lines) => weightedMedian(lines.map((l) => [l.size, lineText(l).length])) || 12

/**
 * Turns everything found on one page into HTML: tables as tables, columns one after the other.
 * @param {Array} items positioned text
 * @param {{ ocr?: boolean, tables?: Array, scale?: number }} opts tables come from findMarks, in px; scale = px per item unit
 */
export function pageToHtml(items, { ocr = false, tables = [], scale = 1 } = {}) {
  const lines = dropPageNumbers(itemsToLines(items).filter((l) => lineText(l).trim()))
  if (!lines.length) return ''
  const body = bodySize(lines)
  let rest = lines.flatMap((l) => l.items)
  const placed = []
  for (const t of tables) {
    const table = buildTable(rest, t, scale)
    if (!table) continue
    rest = table.rest
    placed.push({ str: '', table: table.html, x: t.xs[0] / scale, w: (t.xs[t.xs.length - 1] - t.xs[0]) / scale, base: t.ys[0] / scale, size: body })
  }
  return readingOrder([...rest, ...placed], body, body * (ocr ? 0.2 : 0.05))
    .map((block) => {
      const opts = { ocr, body, frame: block.frame }
      const text = itemsToLines(block.items.filter((i) => !i.table))
      let html = ''
      let from = -Infinity
      for (const t of block.items.filter((i) => i.table).sort((a, b) => a.base - b.base)) {
        html += linesToHtml(text.filter((l) => l.base >= from && l.base < t.base), opts) + t.table
        from = t.base
      }
      return html + linesToHtml(text.filter((l) => l.base >= from), opts)
    })
    .join('')
}

/** Puts the text that lies inside a ruled grid into table cells. Returns null if the grid is not a text table. */
function buildTable(items, grid, scale) {
  const xs = grid.xs.map((v) => v / scale)
  const ys = grid.ys.map((v) => v / scale)
  const rest = []
  const cells = ys.slice(1).map(() => xs.slice(1).map(() => []))
  for (const it of items) {
    const cx = it.x + it.w / 2
    const cy = it.base - it.size * 0.3
    const c = xs.findIndex((x, i) => i + 1 < xs.length && cx >= x && cx < xs[i + 1])
    const r = ys.findIndex((y, i) => i + 1 < ys.length && cy >= y && cy < ys[i + 1])
    if (r >= 0 && c >= 0) cells[r][c].push(it)
    else rest.push(it)
  }
  // Charts and blank grids are not tables of text.
  if (cells.flat().filter((c) => c.length).length < 2) return null

  const rows = cells.map((row, r) => {
    const mid = (grid.ys[r] + grid.ys[r + 1]) / 2
    const out = []
    row.forEach((content, c) => {
      // No line between two cells in this row: they are one wide cell.
      const divided = c === 0 || grid.dividers.some((d) => Math.abs(d.x - grid.xs[c]) <= 6 && d.y0 <= mid && d.y1 >= mid)
      if (divided) out.push({ span: 1, items: [...content] })
      else {
        out[out.length - 1].span++
        out[out.length - 1].items.push(...content)
      }
    })
    return out
  })
  const header = rows[0].some((c) => c.items.length) && rows[0].every((c) => c.items.every((i) => i.bold))
  const html = rows
    .map((row, r) => {
      const tag = r === 0 && header ? 'th' : 'td'
      return `<tr>${row
        .map((c) => `<${tag}${c.span > 1 ? ` colspan="${c.span}"` : ''}>${linesToHtml(itemsToLines(c.items), { plain: true }) || '<p></p>'}</${tag}>`)
        .join('')}</tr>`
    })
    .join('')
  return { html: `<table>${html}</table>`, rest }
}

/**
 * Builds HTML for one block of lines.
 * opts.ocr: text was read by OCR, so sizes are less exact. opts.body/frame: text size and
 * margins of the page or column the block sits in. opts.plain: no headings (table cells).
 */
function linesToHtml(rawLines, { ocr = false, body: pageBody, frame, plain = false } = {}) {
  const lines = rawLines.filter((l) => lineText(l).trim())
  if (!lines.length) return ''

  const body = pageBody || bodySize(lines)
  const bodyLines = lines.filter((l) => Math.abs(l.size - body) < body * 0.2)
  const left = frame?.left ?? Math.min(...(bodyLines.length ? bodyLines : lines).map((l) => l.x0))
  const right = frame?.right ?? Math.max(...(bodyLines.length ? bodyLines : lines).map((l) => l.x1))
  const span = Math.max(1, right - left)

  const gaps = []
  for (let i = 1; i < lines.length; i++) {
    const a = lines[i - 1]
    const b = lines[i]
    if (Math.abs(a.size - b.size) < body * 0.15) {
      const g = (b.base - a.base) / Math.max(a.size, b.size)
      if (g > 0.6 && g < 4) gaps.push(g)
    }
  }
  const typicalGap = median(gaps) || 1.25

  const headingLevel = (size, text, runs) => {
    if (plain || text.length > 160) return 0
    // never promote text the OCR wasn't sure about
    const unsure = runs ? runs.filter((r) => r.mark).reduce((n, r) => n + r.text.length, 0) : 0
    if (unsure > text.length * 0.4) return 0
    const r = size / body
    if (ocr) return r >= 1.9 ? 1 : r >= 1.4 ? 2 : 0
    return r >= 1.6 ? 1 : r >= 1.28 ? 2 : r >= 1.12 ? 3 : 0
  }

  const paras = []
  let cur = null
  for (const line of lines) {
    const text = lineText(line)
    const bullet = BULLET_RE.exec(text)
    const number = !bullet && NUMBER_RE.exec(text)
    const marker = bullet || number
    const level = headingLevel(line.size, text.trim(), line.runs)
    const prev = cur?.lines[cur.lines.length - 1]

    let start = !cur
    if (cur && prev) {
      const gap = (line.base - prev.base) / Math.max(prev.size, line.size)
      if (marker) start = true
      else if (FORM_RE.test(lineText(prev)) || FORM_RE.test(text)) start = true
      else if (gap > typicalGap * 1.4 || gap < 0.3) start = true
      else if (Math.abs(line.size - prev.size) > body * 0.18) start = true
      else if (level !== cur.level) start = true
      else if (cur.list && line.x0 < cur.x0 + line.size * 0.3) start = true
      else if (!cur.list && cur.lines.length > 1 && line.x0 > prev.x0 + line.size * 1.5) start = true
      else if (!cur.list && cur.lines.length === 1 && line.x0 > prev.x0 + line.size * 1.5) start = true
    }

    if (start) {
      cur = {
        lines: [line],
        runs: [],
        level,
        list: bullet ? 'ul' : number ? 'ol' : null,
        start: number ? Number(number[1]) : 1,
        x0: line.x0,
        size: line.size,
      }
      paras.push(cur)
      const runs = line.runs.map((r) => ({ ...r }))
      if (marker && runs.length) {
        let cut = marker[0].length
        while (cut > 0 && runs.length) {
          const r = runs[0]
          if (r.text.length <= cut) {
            cut -= r.text.length
            runs.shift()
          } else {
            r.text = r.text.slice(cut)
            cut = 0
          }
        }
      }
      cur.runs.push(...runs)
    } else {
      // Continue the paragraph: keep short lines as line breaks (addresses, poems, forms).
      const prevShort = prev.x1 < right - Math.max(span * 0.18, body * 5)
      const prevText = lineText(prev)
      if (prevShort && !cur.list) {
        cur.runs.push({ br: true, text: '' })
      } else if (/[a-z]-$/.test(prevText) && /^[a-z]/.test(text)) {
        const last = cur.runs[cur.runs.length - 1]
        if (last) last.text = last.text.replace(/-$/, '')
      } else {
        const last = cur.runs[cur.runs.length - 1]
        if (last && !/\s$/.test(last.text)) last.text += ' '
      }
      cur.runs.push(...line.runs.map((r, i) => ({ ...r, text: i === 0 ? r.text.replace(/^\s+/, '') : r.text })))
      cur.lines.push(line)
    }
  }

  const align = (p) => {
    const ls = p.lines
    const centered = ls.every((l) => {
      const mid = (l.x0 + l.x1) / 2
      return Math.abs(mid - (left + right) / 2) < span * 0.04 && l.x0 - left > l.size * 2
    })
    if (centered) return 'center'
    const rightAligned = ls.every((l) => Math.abs(l.x1 - right) < l.size * 0.8 && l.x0 - left > span * 0.3)
    if (rightAligned) return 'right'
    return null
  }

  let html = ''
  let openList = null
  for (const p of paras) {
    const a = align(p)
    const style = a ? ` style="text-align: ${a}"` : ''
    if (p.list) {
      if (openList !== p.list) {
        if (openList) html += `</${openList}>`
        html += p.list === 'ol' && p.start !== 1 ? `<ol start="${p.start}">` : `<${p.list}>`
        openList = p.list
      }
      html += `<li><p>${runsHtml(p.runs)}</p></li>`
      continue
    }
    if (openList) {
      html += `</${openList}>`
      openList = null
    }
    const inner = runsHtml(p.runs, { inHeading: p.level > 0 })
    if (!inner.replace(/<br>/g, '').trim()) continue
    html += p.level ? `<h${p.level}${style}>${inner}</h${p.level}>` : `<p${style}>${inner}</p>`
  }
  if (openList) html += `</${openList}>`
  return html
}
