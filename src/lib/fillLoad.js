// Prepares a form for filling: renders each page, reads its text (or OCRs it)
// and finds the fields.
import { baseName, canvasToBlob, fileKind, fileToCanvas } from './files.js'
import { detectFields, eraseLines, labelNear, pdfFormFields } from './fields.js'

const PAGE_W = 612 // image pages are laid out on a Letter-width page (points)

function itemsToWords(items, S) {
  const out = []
  for (const it of items) {
    const n = Math.max(1, it.str.length)
    const re = /\S+/g
    let m
    while ((m = re.exec(it.str))) {
      const x0 = it.x + (it.w * m.index) / n
      const x1 = it.x + (it.w * (m.index + m[0].length)) / n
      out.push({ text: m[0], bold: it.bold, x0: x0 * S, x1: x1 * S, y0: (it.base - it.size * 0.78) * S, y1: (it.base + it.size * 0.22) * S })
    }
  }
  return out
}

/** Keeps a page as a compressed image: raw canvases of a long PDF would use up a phone's memory. */
async function pageUrl(canvas) {
  return URL.createObjectURL(await canvasToBlob(canvas, 'image/jpeg', 0.9))
}

async function ocrWordsFor(canvas, report, detail) {
  const { recognize, ocrWords } = await import('./ocr.js')
  const data = await recognize(eraseLines(canvas), (p) => report({ label: p.label === 'Reading text' ? 'Reading the labels' : p.label, detail, progress: p.progress }))
  return ocrWords(data)
}

export async function loadFillFromFile(file, { report, check }) {
  const kind = fileKind(file)
  if (kind === 'image') {
    report({ label: 'Opening image', progress: null })
    const { autoClean } = await import('./scan.js')
    const { canvas } = autoClean(await fileToCanvas(file, 2400))
    return loadFillFromCanvases([canvas], baseName(file.name), { report, check })
  }
  if (kind !== 'pdf') throw new Error('Form filling works with PDFs and photos or scans of a form.')

  const { openPdf, renderPage, getTextItems, countChars, safeScale } = await import('./pdf.js')
  report({ label: 'Opening PDF', progress: null })
  const bytes = await file.arrayBuffer()
  const pdf = await openPdf(bytes)
  const pages = []
  const fields = []
  let scanned = 0
  let formFields = 0
  try {
    for (let i = 1; i <= pdf.numPages; i++) {
      check()
      const detail = pdf.numPages > 1 ? `Page ${i} of ${pdf.numPages}` : undefined
      report({ label: 'Looking for blanks', detail, progress: (i - 1) / pdf.numPages })
      const page = await pdf.getPage(i)
      const viewport = page.getViewport({ scale: 1 })
      const S = safeScale(page, pdf.numPages > 12 ? 1.5 : 2)
      const real = await pdfFormFields(page, viewport, i - 1)
      const { canvas } = await renderPage(page, S, { forms: real.length === 0 })
      if (real.length) {
        // Name built-in fields after the text printed next to them ("Full name"), not their internal ids.
        try {
          const { items } = await getTextItems(page)
          const words = itemsToWords(items, S)
          const hs = words.map((w) => w.y1 - w.y0).sort((a, b) => a - b)
          const textH = hs[hs.length >> 1] || 11 * S
          for (const f of real) {
            const near = labelNear({ x0: f.x * S, y0: f.y * S, x1: (f.x + f.w) * S, y1: (f.y + f.h) * S }, words, textH, f.type)
            if (near && near.length <= 60) f.label = near
          }
        } catch {
          /* keep field names */
        }
        fields.push(...real)
        formFields += real.length
      } else {
        const { items } = await getTextItems(page)
        let words
        if (countChars(items) >= 25) words = itemsToWords(items, S)
        else {
          words = await ocrWordsFor(canvas, report, detail)
          scanned++
        }
        check()
        fields.push(...detectFields(canvas, words, S).map((f) => ({ ...f, page: i - 1 })))
      }
      pages.push({ width: viewport.width, height: viewport.height, viewport, url: await pageUrl(canvas) })
      canvas.width = 0
      page.cleanup()
    }
  } finally {
    // keep `viewport` objects; they don't need the document
    pdf.loadingTask.destroy()
  }
  return { name: baseName(file.name), kind: 'pdf', bytes, pages, fields, scanned, formFields }
}

export async function loadFillFromCanvases(canvases, name, { report, check }) {
  const pages = []
  const fields = []
  for (let i = 0; i < canvases.length; i++) {
    check()
    const canvas = canvases[i]
    const detail = canvases.length > 1 ? `Page ${i + 1} of ${canvases.length}` : undefined
    const S = canvas.width / PAGE_W
    const words = await ocrWordsFor(canvas, report, detail)
    check()
    report({ label: 'Looking for blanks', detail, progress: null })
    fields.push(...detectFields(canvas, words, S).map((f) => ({ ...f, page: i })))
    pages.push({ width: PAGE_W, height: canvas.height / S, url: await pageUrl(canvas) })
  }
  return { name: name || 'Form', kind: 'images', pages, fields, scanned: canvases.length, formFields: 0 }
}
