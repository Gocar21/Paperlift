// Writes the filled-in answers into a real PDF.
import { canvasToBytes, dataUrlToBytes } from './files.js'

const tidy = (text) => String(text ?? '').normalize('NFC').replace(/\r\n?/g, '\n').replace(/\t/g, '    ')

/** The PDF's built-in font only covers Western European letters: no ₱, no Cyrillic, no Chinese… */
function makeChecker(font) {
  const ok = new Map()
  return (text) =>
    Array.from(text).every((ch) => {
      if (ch === '\n') return true
      if (!ok.has(ch)) {
        try {
          font.widthOfTextAtSize(ch, 10)
          ok.set(ch, true)
        } catch {
          ok.set(ch, false)
        }
      }
      return ok.get(ch)
    })
}

const SCREEN_FONT = 'Helvetica, Arial, "Segoe UI", "Noto Sans", sans-serif'
const TEXT_SCALE = 4 // ~290 dpi

/** Draws text the built-in font can't write, with the browser's own fonts. */
function textImage(text, size, width, height, multi, pad) {
  const c = document.createElement('canvas')
  const ctx = c.getContext('2d')
  ctx.font = `${size}px ${SCREEN_FONT}`
  const measure = { widthOfTextAtSize: (t) => ctx.measureText(t).width }
  const lines = multi ? wrap(text, measure, size, width - pad * 2) : [text.replace(/\n/g, ' ')]
  const w = Math.max(width, ...lines.map((l) => measure.widthOfTextAtSize(l) + pad * 2))
  const h = Math.max(height, multi ? size * 1.2 * lines.length + pad * 2 : size * 1.5)
  c.width = Math.ceil(w * TEXT_SCALE)
  c.height = Math.ceil(h * TEXT_SCALE)
  ctx.scale(TEXT_SCALE, TEXT_SCALE)
  ctx.font = `${size}px ${SCREEN_FONT}`
  ctx.fillStyle = 'rgb(15, 23, 51)'
  lines.forEach((line, i) => ctx.fillText(line, pad, multi ? pad + size * (0.9 + i * 1.2) : h / 2 + size * 0.35))
  return { canvas: c, w, h }
}

/** Sets a checkbox or radio group to one of its options (null = none), on every widget it has. */
function setButton(field, on, PDFName) {
  const widgets = field.acroField.getWidgets()
  // Some files list the options' names separately, in the same order as the boxes.
  const names = field.acroField.getExportValues?.()?.map((v) => v.decodeText())
  const match = on == null ? null : widgets.find((w, i) => w.getOnValue()?.decodeText() === on || names?.[i] === on)
  if (on != null && !match) throw new Error('No such option')
  const off = PDFName.of('Off')
  const value = match ? match.getOnValue() : off
  field.acroField.dict.set(PDFName.of('V'), value)
  for (const w of widgets) w.setAppearanceState(w.getOnValue() === value ? value : off)
}

const choiceLabel = (f) => tidy(f.options?.find((o) => o.value === f.value)?.label ?? f.value)

function wrap(text, font, size, maxWidth) {
  const out = []
  for (const para of text.split('\n')) {
    let line = ''
    // a word wider than the box is broken up
    const pieces = para.split(/(\s+)/).flatMap((word) => {
      if (!word.trim() || font.widthOfTextAtSize(word, size) <= maxWidth) return [word]
      const bits = ['']
      for (const ch of word) {
        const last = bits.length - 1
        if (bits[last] && font.widthOfTextAtSize(bits[last] + ch, size) > maxWidth) bits.push(ch)
        else bits[last] += ch
      }
      return bits
    })
    for (const word of pieces) {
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
 * @param {{kind: 'pdf'|'images', bytes?: ArrayBuffer, pages: {width:number,height:number,viewport?:any,url:string}[]}} doc
 * @param {object[]} fields
 * @returns {Promise<Uint8Array>}
 */
export async function buildFilledPdf(doc, fields) {
  const { PDFDocument, PDFHexString, PDFName, StandardFonts, rgb, degrees } = await import('pdf-lib')
  let pdf = null
  let native = false
  if (doc.kind === 'pdf' && doc.bytes) {
    try {
      pdf = await PDFDocument.load(doc.bytes, { ignoreEncryption: true })
      // pdf-lib can't write into encrypted files: the result would be unreadable
      if (pdf.isEncrypted || pdf.getPageCount() !== doc.pages.length) pdf = null
      else native = true
    } catch {
      pdf = null
    }
  }
  if (!pdf) {
    // Image pages (photos, scans) or a PDF pdf-lib can't edit: rebuild from the page images.
    pdf = await PDFDocument.create()
    for (const p of doc.pages) {
      const jpg = await pdf.embedJpg(await (await fetch(p.url)).arrayBuffer())
      const page = pdf.addPage([p.width, p.height])
      page.drawImage(jpg, { x: 0, y: 0, width: p.width, height: p.height })
    }
  }

  const font = await pdf.embedFont(StandardFonts.Helvetica)
  const zapf = await pdf.embedFont(StandardFonts.ZapfDingbats)
  const writable = makeChecker(font)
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
      const buttons = new Map()
      const choices = []
      for (const f of fields) {
        if (!f.acroName) continue
        if (f.type === 'check') {
          if (!buttons.has(f.acroName)) buttons.set(f.acroName, [])
          buttons.get(f.acroName).push(f)
          continue
        }
        try {
          if (f.type === 'text') {
            const tf = form.getTextField(f.acroName)
            const v = tidy(f.value)
            if (!writable(v)) {
              form.removeField(tf) // its box would cover the text drawn below
              continue
            }
            // untouched answers keep the look they already have
            if (v !== tidy(tf.getText())) tf.setText(f.maxLen ? v.slice(0, f.maxLen) : v)
            drawn.add(f.id)
          } else if (f.type === 'choice') {
            const field = form.getField(f.acroName)
            const label = choiceLabel(f)
            if (!writable(label)) {
              form.removeField(field)
              continue
            }
            if (label) {
              field.select(label)
              choices.push([field, f.value])
            } else field.clear()
            drawn.add(f.id)
          }
        } catch {
          /* fall back to drawing the value on the page */
        }
      }
      for (const [name, group] of buttons) {
        try {
          setButton(form.getField(name), group.find((f) => f.value)?.exportValue ?? null, PDFName)
          for (const f of group) drawn.add(f.id)
        } catch {
          /* drawn on the page instead */
        }
      }
      try {
        form.updateFieldAppearances(font)
      } catch {
        /* appearances regenerate in most viewers anyway */
      }
      // The file stores an option's code ("S"), not the name shown for it ("South").
      for (const [field, value] of choices) field.acroField.dict.set(PDFName.of('V'), PDFHexString.fromText(value))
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
    const text = tidy(f.type === 'choice' ? choiceLabel(f) : f.value)
    const pad = Math.min(2, f.w * 0.05)
    const multi = f.multiline || f.h > size * 2.3 || text.includes('\n')
    if (!writable(text)) {
      const img = textImage(text, size, f.w, f.h, multi, pad)
      const png = await pdf.embedPng(await canvasToBytes(img.canvas))
      const top = multi ? f.y : f.y + (f.h - img.h) / 2
      const [px, py] = toPdf(f.x, top + img.h)
      page.drawImage(png, { x: px, y: py, width: img.w, height: img.h, rotate: rot })
    } else if (multi) {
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
