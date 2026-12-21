// Imports any supported file and returns editable HTML for the editor.
import { baseName, escapeHtml, fileKind, fileToCanvas, readText, CancelledError } from './files.js'
import { pageToHtml, ocrToItems, injectMarks } from './layout.js'
import { formatCode, formatNumber } from './excelFormat.js'

// Word allows at most 63 columns. The cell limits keep the tab responsive: the editor has to draw
// every cell, a file does not. Anything cut is reported to the user.
const EDITOR_LIMIT = { cells: 30000, cols: 63 }
const FILE_LIMIT = { cells: 60000, cols: 63 }

/**
 * @param {File} file
 * @param {{ onProgress?: (p: {label: string, detail?: string, progress?: number|null}) => void,
 *           signal?: {cancelled: boolean}, forceOcr?: boolean, toFile?: boolean }} opts
 *        toFile: the result goes straight into a file, so big tables do not have to fit the editor
 * @returns {Promise<{ title: string, html: string, uncertain: number, ocrPages: number, pages: number, note?: string }>}
 *          `note` says what was left out, if anything.
 */
export async function importFile(file, opts = {}) {
  const kind = fileKind(file)
  const title = baseName(file.name)
  const report = opts.onProgress || (() => {})
  const limit = opts.toFile ? FILE_LIMIT : EDITOR_LIMIT
  const check = () => {
    if (opts.signal?.cancelled) throw new CancelledError()
  }

  switch (kind) {
    case 'pdf':
      return { title, ...(await pdfToHtml(await file.arrayBuffer(), { report, check, forceOcr: opts.forceOcr })) }
    case 'image': {
      report({ label: 'Opening image', progress: null })
      const { autoClean } = await import('./scan.js')
      const { canvas } = autoClean(await fileToCanvas(file))
      check()
      const r = await canvasesToHtml([canvas], { report, check })
      return { title, ...r }
    }
    case 'docx':
      return { title, ...(await docxToHtml(file, report)) }
    case 'odt':
      return { title, ...(await odtToHtml(file, report)) }
    case 'pptx':
      return { title, ...(await pptxToHtml(file, report)) }
    case 'xlsx':
      return { title, ...(await xlsxToHtml(file, report, limit)) }
    case 'rtf':
      return { title, html: rtfToHtml(await readText(file)), uncertain: 0, ocrPages: 0, pages: 1 }
    case 'markdown': {
      const { marked } = await import('marked')
      return { title, html: await marked.parse(await readText(file)), uncertain: 0, ocrPages: 0, pages: 1 }
    }
    case 'html':
      return { title, html: cleanHtml(await readText(file)), uncertain: 0, ocrPages: 0, pages: 1 }
    case 'csv':
      return { title, ...csvToHtml(await readText(file), limit), uncertain: 0, ocrPages: 0, pages: 1 }
    case 'text':
      return { title, html: textToHtml(await readText(file)), uncertain: 0, ocrPages: 0, pages: 1 }
    case 'legacy':
      throw new Error(
        'Old Office formats (.doc, .xls, .ppt) can’t be opened in the browser. Save the file as .docx or PDF and open that instead.',
      )
    default:
      throw new Error(
        `Paperlift can’t open “${file.name}”. Try a PDF, Word (.docx), image, text, RTF, ODT, PowerPoint or Excel file.`,
      )
  }
}

/** Text-layer PDFs are rebuilt from their text; scanned pages are read with OCR. */
export async function pdfToHtml(bytes, { report, check, forceOcr = false }) {
  const { openPdf, getTextItems, getAnswerItems, countChars, renderPage, safeScale } = await import('./pdf.js')
  report({ label: 'Opening PDF', progress: null })
  const pdf = await openPdf(bytes)
  const parts = []
  let uncertain = 0
  let ocrPages = 0
  try {
    for (let i = 1; i <= pdf.numPages; i++) {
      check()
      const page = await pdf.getPage(i)
      const detail = pdf.numPages > 1 ? `Page ${i} of ${pdf.numPages}` : undefined
      report({ label: 'Reading text', detail, progress: (i - 1) / pdf.numPages })
      const { items } = await getTextItems(page)
      items.push(...(await getAnswerItems(page)))
      const chars = countChars(items)
      if (!forceOcr && chars >= 25) {
        let all = items
        let tables = []
        let scale = 2
        // Look at the page itself for tables, drawn blanks and checkboxes. Very long PDFs
        // only get this for short pages, which are the likely forms.
        if (chars < 4000 || pdf.numPages <= 40) {
          try {
            const { findMarks } = await import('./fields.js')
            const S = safeScale(page, 2)
            const { canvas } = await renderPage(page, S)
            const sizes = items.map((it) => it.size).sort((a, b) => a - b)
            const marks = findMarks(canvas, (sizes[sizes.length >> 1] || 11) * S)
            canvas.width = 0 // free the memory now
            all = injectMarks(items, marks, S)
            tables = marks.tables
            scale = S
          } catch {
            /* plain text is fine */
          }
        }
        parts.push(pageToHtml(all, { tables, scale }))
      } else {
        // Scanned page: render at ~216 dpi and read it.
        const { canvas } = await renderPage(page, safeScale(page, 3))
        check()
        const r = await ocrCanvas(canvas, (p) =>
          report({
            label: p.label,
            detail,
            progress: p.label === 'Reading text' && p.progress != null ? (i - 1 + p.progress) / pdf.numPages : null,
          }),
        )
        canvas.width = 0
        if (!r.html && chars > 0) parts.push(pageToHtml(items))
        else parts.push(r.html)
        uncertain += r.uncertain
        ocrPages++
      }
      page.cleanup()
    }
  } finally {
    pdf.loadingTask.destroy()
  }
  return { html: parts.filter(Boolean).join(''), uncertain, ocrPages, pages: pdf.numPages }
}

async function ocrCanvas(canvas, onProgress) {
  const [{ recognize }, { eraseLines, findMarks }] = await Promise.all([import('./ocr.js'), import('./fields.js')])
  // Read the page without its ruled lines (they confuse OCR), then put the blanks back as "____".
  const data = await recognize(eraseLines(canvas), onProgress)
  const { items, uncertain } = ocrToItems(data)
  const hs = items.map((i) => i.size * 0.8).sort((a, b) => a - b)
  const marks = findMarks(canvas, hs[hs.length >> 1])
  return { html: pageToHtml(injectMarks(items, marks), { ocr: true, tables: marks.tables }), uncertain }
}

/** Runs OCR over one or more page images (photos, scans). */
export async function canvasesToHtml(canvases, { report, check }) {
  const parts = []
  let uncertain = 0
  for (let i = 0; i < canvases.length; i++) {
    check()
    const detail = canvases.length > 1 ? `Page ${i + 1} of ${canvases.length}` : undefined
    const r = await ocrCanvas(canvases[i], (p) =>
      report({
        label: p.label,
        detail,
        progress: p.label === 'Reading text' && p.progress != null ? (i + p.progress) / canvases.length : null,
      }),
    )
    parts.push(r.html)
    uncertain += r.uncertain
  }
  check()
  return { html: parts.join(''), uncertain, ocrPages: canvases.length, pages: canvases.length }
}

async function docxToHtml(file, report) {
  report({ label: 'Opening Word document', progress: null })
  const mammoth = (await import('mammoth/mammoth.browser.js')).default
  const result = await mammoth.convertToHtml(
    { arrayBuffer: await file.arrayBuffer() },
    {
      styleMap: ['u => u', 'strike => s', "p[style-name='Title'] => h1:fresh", "p[style-name='Subtitle'] => h2:fresh"],
    },
  )
  return { html: result.value, uncertain: 0, ocrPages: 0, pages: 1 }
}

async function loadZip(file) {
  const JSZip = (await import('jszip')).default
  try {
    return await JSZip.loadAsync(await file.arrayBuffer())
  } catch {
    throw new Error('This file looks damaged or isn’t really the format its name says.')
  }
}

const parseXml = (s) => new DOMParser().parseFromString(s, 'application/xml')
const byLocal = (root, name) => Array.from(root.getElementsByTagName('*')).filter((e) => e.localName === name)

async function odtToHtml(file, report) {
  report({ label: 'Opening OpenDocument file', progress: null })
  const zip = await loadZip(file)
  const xml = parseXml(await zip.file('content.xml').async('string'))
  const stylesFile = zip.file('styles.xml')
  const sources = stylesFile ? [parseXml(await stylesFile.async('string')), xml] : [xml]
  const textStyles = {}
  const numbered = new Set()
  for (const src of sources) {
    for (const st of byLocal(src, 'style')) {
      const props = byDirect(st, 'text-properties')[0]
      if (!props) continue
      const tags = []
      if (/^(bold|[6-9]00)$/.test(props.getAttribute('fo:font-weight') || '')) tags.push('strong')
      if (/italic|oblique/.test(props.getAttribute('fo:font-style') || '')) tags.push('em')
      if (!/^(none)?$/.test(props.getAttribute('style:text-underline-style') || '')) tags.push('u')
      if (tags.length) textStyles[st.getAttribute('style:name')] = tags
    }
    for (const ls of byLocal(src, 'list-style'))
      if (ls.firstElementChild?.localName === 'list-level-style-number') numbered.add(ls.getAttribute('style:name'))
  }
  const styled = (node, html) =>
    html && (textStyles[node.getAttribute('text:style-name')] || []).reduce((h, tag) => `<${tag}>${h}</${tag}>`, html)
  const body = byLocal(xml, 'text')[0] || xml.documentElement
  const inline = (node) => {
    let out = ''
    for (const c of node.childNodes) {
      if (c.nodeType === 3) out += escapeHtml(c.nodeValue)
      else if (c.localName === 's') out += ' '.repeat(Number(c.getAttribute('text:c') || 1))
      else if (c.localName === 'tab') out += ' '
      else if (c.localName === 'line-break') out += '<br>'
      else if (c.localName === 'a') out += `<a href="${escapeHtml(c.getAttribute('xlink:href') || '')}">${inline(c)}</a>`
      else if (c.localName === 'span') out += styled(c, inline(c))
      else if (c.nodeType === 1 && c.localName !== 'note') out += inline(c)
    }
    return out
  }
  const block = (node, listTag = 'ul') => {
    let out = ''
    for (const c of node.childNodes) {
      if (c.nodeType !== 1) continue
      if (c.localName === 'h') {
        const lvl = Math.min(6, Math.max(1, Number(c.getAttribute('text:outline-level') || 1)))
        out += `<h${lvl}>${inline(c)}</h${lvl}>`
      } else if (c.localName === 'p') out += `<p>${styled(c, inline(c))}</p>`
      else if (c.localName === 'list') {
        // Nested lists carry no style name of their own: they follow the list they are in.
        const name = c.getAttribute('text:style-name')
        const tag = name ? (numbered.has(name) ? 'ol' : 'ul') : listTag
        out += `<${tag}>${byDirect(c, 'list-item').map((li) => `<li>${block(li, tag) || '<p></p>'}</li>`).join('')}</${tag}>`
      }
      else if (c.localName === 'table')
        out += `<table>${byLocal(c, 'table-row')
          .map((r) => `<tr>${byDirect(r, 'table-cell').map((td) => `<td>${block(td) || '<p></p>'}</td>`).join('')}</tr>`)
          .join('')}</table>`
      else if (['section', 'office:text', 'text'].includes(c.localName)) out += block(c)
    }
    return out
  }
  return { html: block(body), uncertain: 0, ocrPages: 0, pages: 1 }
}

const byDirect = (node, name) => Array.from(node.childNodes).filter((c) => c.nodeType === 1 && c.localName === name)

async function pptxToHtml(file, report) {
  report({ label: 'Opening presentation', progress: null })
  const zip = await loadZip(file)
  const slides = Object.keys(zip.files)
    .filter((n) => /^ppt\/slides\/slide\d+\.xml$/.test(n))
    .sort((a, b) => Number(a.match(/\d+/g).pop()) - Number(b.match(/\d+/g).pop()))
  let html = ''
  for (let i = 0; i < slides.length; i++) {
    const xml = parseXml(await zip.file(slides[i]).async('string'))
    const paras = byLocal(xml, 'p')
      .map((p) =>
        Array.from(p.getElementsByTagName('*'))
          .map((e) => (e.localName === 't' ? escapeHtml(e.textContent) : e.localName === 'br' ? '<br>' : ''))
          .join(''),
      )
      .filter((t) => t.replace(/<br>/g, '').trim())
    html += `<h2>Slide ${i + 1}</h2>`
    if (!paras.length) html += '<p></p>'
    else {
      html += `<p><strong>${paras[0]}</strong></p>`
      if (paras.length > 1) html += `<ul>${paras.slice(1).map((t) => `<li><p>${t}</p></li>`).join('')}</ul>`
    }
  }
  return { html: html || '<p></p>', uncertain: 0, ocrPages: 0, pages: slides.length }
}

async function xlsxToHtml(file, report, limit) {
  report({ label: 'Opening spreadsheet', progress: null })
  const zip = await loadZip(file)
  const shared = zip.file('xl/sharedStrings.xml')
    ? byLocal(parseXml(await zip.file('xl/sharedStrings.xml').async('string')), 'si').map((si) =>
        byLocal(si, 't').map((t) => t.textContent).join(''),
      )
    : []
  const wb = parseXml(await zip.file('xl/workbook.xml').async('string'))
  const rels = parseXml(await zip.file('xl/_rels/workbook.xml.rels').async('string'))
  const relMap = Object.fromEntries(byLocal(rels, 'Relationship').map((r) => [r.getAttribute('Id'), r.getAttribute('Target')]))
  const date1904 = /^(1|true)$/.test(byLocal(wb, 'workbookPr')[0]?.getAttribute('date1904') || '')
  let formats = []
  if (zip.file('xl/styles.xml')) {
    const styles = parseXml(await zip.file('xl/styles.xml').async('string'))
    const custom = Object.fromEntries(byLocal(styles, 'numFmt').map((f) => [f.getAttribute('numFmtId'), f.getAttribute('formatCode')]))
    const xfs = byLocal(styles, 'cellXfs')[0]
    formats = xfs ? byDirect(xfs, 'xf').map((xf) => formatCode(Number(xf.getAttribute('numFmtId') || 0), custom)) : []
  }
  const cut = []
  let budget = limit.cells
  const colIndex = (ref) => {
    const letters = ref.replace(/\d+/g, '')
    let n = 0
    for (const ch of letters) n = n * 26 + (ch.charCodeAt(0) - 64)
    return n - 1
  }
  let html = ''
  for (const sheet of byLocal(wb, 'sheet')) {
    const rid = sheet.getAttribute('r:id') || sheet.getAttributeNS('http://schemas.openxmlformats.org/officeDocument/2006/relationships', 'id')
    let target = relMap[rid] || ''
    target = target.startsWith('/') ? target.slice(1) : `xl/${target}`
    const f = zip.file(target)
    if (!f) continue
    const xml = parseXml(await f.async('string'))
    const allRows = byLocal(xml, 'row')
    const fullGrid = allRows.map((r) => {
      const cells = []
      for (const c of byLocal(r, 'c')) {
        const t = c.getAttribute('t')
        const v = byLocal(c, 'v')[0]?.textContent ?? ''
        let val = v
        if (t === 's') val = shared[Number(v)] ?? ''
        else if (t === 'inlineStr') val = byLocal(c, 't').map((x) => x.textContent).join('')
        else if (t === 'b') val = v === '1' ? 'TRUE' : 'FALSE'
        else if (!t || t === 'n') val = formatNumber(v, formats[Number(c.getAttribute('s') || 0)] || 'General', date1904)
        cells[colIndex(c.getAttribute('r') || 'A1')] = val
      }
      return cells
    })
    const { width, rows: grid, missing } = fitTable(fullGrid, budget, limit.cols)
    budget -= grid.length * width
    const name = sheet.getAttribute('name') || 'Sheet'
    if (missing) cut.push(`“${name}” ${missing}`)
    html += `<h2>${escapeHtml(name)}</h2>`
    if (!width) {
      html += '<p>(empty sheet)</p>'
      continue
    }
    html += `<table>${grid
      .map(
        (r, ri) =>
          `<tr>${Array.from({ length: width }, (_, i) => {
            const tag = ri === 0 ? 'th' : 'td'
            return `<${tag}><p>${escapeHtml(r[i] ?? '')}</p></${tag}>`
          }).join('')}</tr>`,
      )
      .join('')}</table>`
  }
  const note = cut.length ? `This spreadsheet is too big to open in full: ${cut.join('; ')}.` : undefined
  return { html: html || '<p></p>', uncertain: 0, ocrPages: 0, pages: 1, note }
}

/** Keeps as much of a table as fits the limit. `missing` says what was cut, or ''. */
function fitTable(all, budget, maxCols) {
  const n = (x) => x.toLocaleString('en-US')
  const cols = all.reduce((max, r) => Math.max(max, r.length), 0)
  const width = Math.min(maxCols, cols)
  const rows = all.slice(0, Math.max(1, Math.floor(budget / Math.max(1, width))))
  const parts = []
  if (rows.length < all.length) parts.push(`the first ${n(rows.length)} of ${n(all.length)} rows`)
  if (width < cols) parts.push(`the first ${n(width)} of ${n(cols)} columns`)
  return { width, rows, missing: parts.length ? `shows ${parts.join(' and ')}` : '' }
}

export function textToHtml(text) {
  const norm = text.replace(/\r\n?/g, '\n').trim()
  if (!norm) return '<p></p>'
  return norm
    .split(/\n{2,}/)
    .map((p) => `<p>${p.split('\n').map(escapeHtml).join('<br>')}</p>`)
    .join('')
}

function csvToHtml(text, limit) {
  const rows = []
  let row = []
  let cell = ''
  let q = false
  const delim = (text.split('\n')[0].match(/;/g) || []).length > (text.split('\n')[0].match(/,/g) || []).length ? ';' : ','
  for (let i = 0; i < text.length; i++) {
    const ch = text[i]
    if (q) {
      if (ch === '"' && text[i + 1] === '"') {
        cell += '"'
        i++
      } else if (ch === '"') q = false
      else cell += ch
    } else if (ch === '"') q = true
    else if (ch === delim) {
      row.push(cell)
      cell = ''
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && text[i + 1] === '\n') i++
      row.push(cell)
      rows.push(row)
      row = []
      cell = ''
    } else cell += ch
  }
  if (cell || row.length) {
    row.push(cell)
    rows.push(row)
  }
  const filled = rows.filter((r) => r.some((c) => c.trim()))
  if (!filled.length) return { html: '<p></p>' }
  const { width, rows: limited, missing } = fitTable(filled, limit.cells, limit.cols)
  const html = `<table>${limited
    .map(
      (r, ri) =>
        `<tr>${Array.from({ length: width }, (_, i) => {
          const tag = ri === 0 ? 'th' : 'td'
          return `<${tag}><p>${escapeHtml(r[i] ?? '')}</p></${tag}>`
        }).join('')}</tr>`,
    )
    .join('')}</table>`
  return { html, note: missing ? `This file is too big to open in full: it ${missing}.` : undefined }
}

function cleanHtml(html) {
  const doc = new DOMParser().parseFromString(html, 'text/html')
  doc.querySelectorAll('script,style,noscript,iframe,object,embed,link,meta').forEach((n) => n.remove())
  return doc.body.innerHTML
}

// Private-use characters that mark table structure inside the extracted RTF text.
const CELL = '\uE000'
const ROW_END = '\uE001'
const ROW_START = '\uE002'

/** RTF → paragraphs and tables (character formatting is not kept). */
export function rtfToHtml(rtf) {
  const html = rtfToText(rtf)
    .split(/((?:\uE002[^\uE001]*\uE001\s*)+)/)
    .map((part) => {
      if (part[0] !== ROW_START) return part.trim() ? textToHtml(part.replace(/[\uE000-\uE002]/g, ' ')) : ''
      const rows = part.split(ROW_END).filter((r) => r.trim())
      return `<table>${rows
        .map((r) => `<tr>${r.replace(/^\s*\uE002/, '').split(CELL).slice(0, -1).map((c) => `<td>${textToHtml(c)}</td>`).join('')}</tr>`)
        .join('')}</table>`
    })
    .join('')
  // Turn the style markers into tags, one text segment at a time so the tags always nest.
  let style = 0
  const styled = html.replace(/<[^>]+>|[^<]+/g, (part) => {
    if (part[0] === '<') return part
    return part
      .split(/([\uE010-\uE017])/)
      .map((t) => {
        if (/^[\uE010-\uE017]$/.test(t)) {
          style = t.charCodeAt(0) - STYLE_BASE
          return ''
        }
        if (!t) return ''
        let out = t
        if (style & 4) out = `<u>${out}</u>`
        if (style & 2) out = `<em>${out}</em>`
        if (style & 1) out = `<strong>${out}</strong>`
        return out
      })
      .join('')
  })
  return styled || '<p></p>'
}

const STYLE_BASE = 0xe010 // + 1 bold, + 2 italic, + 4 underline

/** Minimal RTF → plain text (keeps paragraphs, line breaks, and markers for tables and styles). */
function rtfToText(rtf) {
  const SKIP = new Set(['fonttbl', 'colortbl', 'stylesheet', 'info', 'pict', 'header', 'headerl', 'headerr', 'headerf', 'footer', 'footerl', 'footerr', 'footerf', 'listtable', 'listoverridetable', 'generator', 'themedata', 'datastore', 'latentstyles', 'rsidtbl', 'xmlnstbl', 'mmathPr'])
  let out = ''
  const stack = []
  let skip = false
  let ucSkip = 1
  let pendingSkip = 0
  let inRow = false
  let style = 0
  let shown = 0
  const codePage = /\\ansicpg(125\d|874)\b/.exec(rtf)?.[1]
  const decoder = new TextDecoder(codePage ? `windows-${codePage}` : 'windows-1252')
  // Text only: a style marker goes right before the first character it applies to.
  const put = (text) => {
    if (style !== shown && text.trim()) {
      out += String.fromCharCode(STYLE_BASE + style)
      shown = style
    }
    out += text
  }
  for (let i = 0; i < rtf.length; i++) {
    const ch = rtf[i]
    if (ch === '{') {
      stack.push({ skip, ucSkip, style })
      continue
    }
    if (ch === '}') {
      const s = stack.pop()
      if (s) ({ skip, ucSkip, style } = s)
      continue
    }
    if (ch === '\\') {
      const next = rtf[i + 1]
      if (next === '\\' || next === '{' || next === '}') {
        if (!skip) put(next)
        i++
        continue
      }
      if (next === '*') {
        skip = true
        i++
        continue
      }
      if (next === "'") {
        const hex = rtf.substr(i + 2, 2)
        if (pendingSkip > 0) pendingSkip--
        else if (!skip) put(decoder.decode(new Uint8Array([parseInt(hex, 16)])))
        i += 3
        continue
      }
      const m = /^\\([a-zA-Z]+)(-?\d+)? ?/.exec(rtf.slice(i, i + 40))
      if (!m) {
        if (next === '~' && !skip) out += '\u00a0'
        i++
        continue
      }
      const word = m[1]
      const num = m[2] != null ? Number(m[2]) : null
      i += m[0].length - 1
      if (SKIP.has(word)) skip = true
      else if (skip) continue
      else if (word === 'par' || word === 'sect') out += '\n\n'
      else if (word === 'intbl' || word === 'trowd') {
        // Word defines a row once and reuses it, so any table paragraph can be the one that opens a row.
        if (!inRow) out += ROW_START
        inRow = true
      } else if (word === 'cell') out += CELL
      else if (word === 'row') {
        out += ROW_END
        inRow = false
      } else if (word === 'nestcell') out += ' '
      else if (word === 'nestrow' || word === 'line') out += '\n'
      else if (word === 'tab') out += '\t'
      else if (word === 'b') style = num === 0 ? style & ~1 : style | 1
      else if (word === 'i') style = num === 0 ? style & ~2 : style | 2
      else if (word === 'ul') style = num === 0 ? style & ~4 : style | 4
      else if (word === 'ulnone') style &= ~4
      else if (word === 'plain') style = 0
      else if (word === 'uc') ucSkip = num ?? 1
      else if (word === 'u' && num != null) {
        put(String.fromCharCode(num < 0 ? num + 65536 : num))
        pendingSkip = ucSkip
      } else if (word === 'emdash') out += '—'
      else if (word === 'endash') out += '–'
      else if (word === 'bullet') out += '•'
      else if (word === 'lquote') out += '‘'
      else if (word === 'rquote') out += '’'
      else if (word === 'ldblquote') out += '“'
      else if (word === 'rdblquote') out += '”'
      continue
    }
    if (ch === '\r' || ch === '\n') continue
    if (pendingSkip > 0) {
      pendingSkip--
      continue
    }
    if (!skip) put(ch)
  }
  return out.replace(/\n{3,}/g, '\n\n')
}
