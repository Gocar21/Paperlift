// Writes the filled-in answers into a real PDF.
import { canvasToBytes, dataUrlToBytes } from './files.js'

function makeSanitizer(font) {
  const ok = new Map()
  return (text) =>
    Array.from(String(text ?? ''))
      .map((ch) => {
        if (ch === '\n') return ch
        if (!ok.has(ch)) {
          try {
            font.widthOfTextAtSize(ch, 10)
            ok.set(ch, true)
          } catch {
            ok.set(ch, false)
          }
        }
        return ok.get(ch) ? ch : ch.normalize('NFD').replace(/[̀-ͯ]/g, '') || '?'
      })
      .join('')
}

function wrap(text, font, size, maxWidth) {
  const out = []
  for (const para of text.split('\n')) {
    let line = ''
    for (const word of para.split(/(\s+)/)) {
      const test = line + word
      if (line && font.widthOfTextAtSize(test.trimEnd(), size) > maxWidth) {
        out.push(line.trimEnd())
        line = word.trimStart()
      } else line = test
    }
    out.push(line)
  }
  return out
}

/**
 * @param {{kind: 'pdf'|'images', bytes?: ArrayBuffer, pages: {width:number,height:number,viewport?:any,canvas:HTMLCanvasElement}[]}} doc
 * @param {object[]} fields
 * @returns {Promise<Uint8Array>}
 */
export async function buildFilledPdf(doc, fields) {
  const { PDFDocument, StandardFonts, rgb, degrees } = await import('pdf-lib')
  let pdf = null
  let native = false
  if (doc.kind === 'pdf' && doc.bytes) {
    try {
      pdf = await PDFDocument.load(doc.bytes, { ignoreEncryption: true })
      if (pdf.getPageCount() !== doc.pages.length) pdf = null
      else native = true
    } catch {
      pdf = null
    }
  }
  if (!pdf) {
    // Image pages (photos, scans) or a PDF pdf-lib can't edit: rebuild from the page images.
    pdf = await PDFDocument.create()
    for (const p of doc.pages) {
      const jpg = await pdf.embedJpg(await canvasToBytes(p.canvas, 'image/jpeg', 0.88))
      const page = pdf.addPage([p.width, p.height])
      page.drawImage(jpg, { x: 0, y: 0, width: p.width, height: p.height })
    }
  }

  const font = await pdf.embedFont(StandardFonts.Helvetica)
  const zapf = await pdf.embedFont(StandardFonts.ZapfDingbats)
  const clean = makeSanitizer(font)
  const ink = rgb(0.06, 0.09, 0.2)
  const pages = pdf.getPages()

  // 1) Real form fields: set their values so the PDF stays fillable.
  const drawn = new Set()
  if (native) {
    let form = null
    try {
      form = pdf.getForm()
    } catch {
      form = null
    }
    if (form) {
      const radios = new Map()
      for (const f of fields) {
        if (!f.acroName) continue
        try {
          if (f.type === 'text') {
            const tf = form.getTextField(f.acroName)
            const v = clean(f.value || '')
            tf.setText(f.maxLen ? v.slice(0, f.maxLen) : v)
            drawn.add(f.id)
          } else if (f.type === 'check' && f.radio) {
            if (f.value) radios.set(f.acroName, f.exportValue)
            drawn.add(f.id)
          } else if (f.type === 'check') {
            const cb = form.getCheckBox(f.acroName)
            if (f.value) cb.check()
            else cb.uncheck()
            drawn.add(f.id)
          } else if (f.type === 'choice') {
            const field = form.getField(f.acroName)
            if (f.value) field.select(clean(f.value), true)
            drawn.add(f.id)
          }
        } catch {
          /* fall back to drawing the value on the page */
        }
      }
      for (const [name, value] of radios) {
        try {
          form.getRadioGroup(name).select(value)
        } catch {
          /* ignore */
        }
      }
      try {
        form.updateFieldAppearances(font)
      } catch {
        /* appearances regenerate in most viewers anyway */
      }
    }
  }

  // 2) Everything else is drawn onto the page.
  for (const f of fields) {
    if (drawn.has(f.id)) continue
    const empty = f.type === 'signature' ? !f.value : f.type === 'check' ? !f.value : !String(f.value ?? '').trim()
    if (empty) continue
    const meta = doc.pages[f.page]
    const page = pages[f.page]
    if (!meta || !page) continue
    const rotation = native ? page.getRotation().angle % 360 : 0
    const toPdf = (x, y) => (native && meta.viewport ? meta.viewport.convertToPdfPoint(x, y) : [x, meta.height - y])
    const rot = degrees(rotation)

    if (f.type === 'check') {
      const s = Math.min(f.w, f.h) * 0.85
      const [px, py] = toPdf(f.x + (f.w - s * 0.82) / 2, f.y + f.h / 2 + s * 0.36)
      page.drawText(f.value === 'x' ? '✘' : '✔', { x: px, y: py, size: s, font: zapf, color: ink, rotate: rot })
      continue
    }
    if (f.type === 'signature') {
      try {
        const png = await pdf.embedPng(dataUrlToBytes(f.value))
        const scale = Math.min(f.w / png.width, f.h / png.height)
        const w = png.width * scale
        const h = png.height * scale
        const [px, py] = toPdf(f.x + (f.w - w) / 2, f.y + (f.h + h) / 2)
        page.drawImage(png, { x: px, y: py, width: w, height: h, rotate: rot })
      } catch {
        /* unreadable signature image */
      }
      continue
    }
    const size = f.fontSize || 11
    const text = clean(f.value)
    const pad = Math.min(2, f.w * 0.05)
    const multi = f.multiline || f.h > size * 2.3 || text.includes('\n')
    if (multi) {
      const lines = wrap(text, font, size, f.w - pad * 2)
      lines.forEach((line, i) => {
        const [px, py] = toPdf(f.x + pad, f.y + pad + size * (0.9 + i * 1.2))
        page.drawText(line, { x: px, y: py, size, font, color: ink, rotate: rot })
      })
    } else {
      const [px, py] = toPdf(f.x + pad, f.y + f.h / 2 + size * 0.35)
      page.drawText(text.replace(/\n/g, ' '), { x: px, y: py, size, font, color: ink, rotate: rot })
    }
  }

  return pdf.save()
}

/** Bundles page images (scans) into a PDF. */
export async function imagesToPdf(canvases) {
  const { PDFDocument } = await import('pdf-lib')
  const pdf = await PDFDocument.create()
  for (const c of canvases) {
    const jpg = await pdf.embedJpg(await canvasToBytes(c, 'image/jpeg', 0.9))
    const width = 612
    const height = (c.height / c.width) * width
    const page = pdf.addPage([width, height])
    page.drawImage(jpg, { x: 0, y: 0, width, height })
  }
  return pdf.save()
}
