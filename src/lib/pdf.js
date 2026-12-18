import './polyfills.js'
// The legacy build: the default one only runs in browsers released in the last few months.
import * as pdfjs from 'pdfjs-dist/legacy/build/pdf.mjs'
import workerUrl from './pdfWorker.js?worker&url'

pdfjs.GlobalWorkerOptions.workerSrc = workerUrl

const ASSETS = `${import.meta.env.BASE_URL}pdfjs/`

export { pdfjs }

/** Opens a PDF. `bytes` is copied, so the caller's buffer stays usable (pdf.js transfers it). */
export async function openPdf(bytes, password) {
  const task = pdfjs.getDocument({
    data: new Uint8Array(bytes).slice(),
    cMapUrl: `${ASSETS}cmaps/`,
    cMapPacked: true,
    standardFontDataUrl: `${ASSETS}standard_fonts/`,
    wasmUrl: `${ASSETS}wasm/`,
    iccUrl: `${ASSETS}iccs/`,
    password,
  })
  try {
    return await task.promise
  } catch (err) {
    if (err?.name === 'PasswordException')
      throw new Error('This PDF is password-protected. Remove the password and try again.')
    if (err?.name === 'InvalidPDFException')
      throw new Error('This file isn’t a valid PDF, or it’s damaged.')
    throw err
  }
}

export async function renderPage(page, scale, { forms = true } = {}) {
  const viewport = page.getViewport({ scale })
  const canvas = document.createElement('canvas')
  canvas.width = Math.ceil(viewport.width)
  canvas.height = Math.ceil(viewport.height)
  await page.render({
    canvas,
    viewport,
    annotationMode: forms ? pdfjs.AnnotationMode.ENABLE : pdfjs.AnnotationMode.ENABLE_FORMS,
  }).promise
  return { canvas, viewport }
}

const BOLD_RE = /bold|black|heavy|semibold|demibold|demi\b|extrabold|ultrabold|-bd\b|,bold/i
const ITALIC_RE = /italic|oblique|-it\b|,italic/i

/**
 * Returns the page's text items in viewport space (scale 1, origin top-left, y = baseline),
 * with bold/italic flags read from the fonts.
 */
export async function getTextItems(page) {
  const viewport = page.getViewport({ scale: 1 })
  const content = await page.getTextContent()
  // Building the operator list makes pdf.js load the fonts, which tells us bold/italic.
  try {
    await page.getOperatorList()
  } catch {
    /* fonts unknown: fall back to style names */
  }
  const fontCache = new Map()
  const fontInfo = (id) => {
    if (fontCache.has(id)) return fontCache.get(id)
    let name = ''
    let bold = false
    let italic = false
    try {
      if (page.commonObjs.has(id)) {
        const f = page.commonObjs.get(id)
        name = f?.name || f?.fallbackName || ''
        bold = !!f?.bold || !!f?.black
        italic = !!f?.italic
      }
    } catch {
      /* not resolved */
    }
    const family = content.styles?.[id]?.fontFamily || ''
    const info = {
      bold: bold || BOLD_RE.test(name) || BOLD_RE.test(family),
      italic: italic || ITALIC_RE.test(name) || ITALIC_RE.test(family),
    }
    fontCache.set(id, info)
    return info
  }

  const items = []
  for (const it of content.items) {
    if (typeof it.str !== 'string' || !it.str.trim()) continue
    if (it.dir === 'ttb') continue
    const tx = pdfjs.Util.transform(viewport.transform, it.transform)
    const size = Math.hypot(tx[2], tx[3])
    if (!(size > 1)) continue
    // Skip strongly rotated text (stamps, sideways labels).
    if (Math.abs(tx[1]) > Math.abs(tx[0]) * 0.3) continue
    const width = it.width * (Math.hypot(tx[0], tx[1]) / Math.max(1e-6, Math.hypot(it.transform[0], it.transform[1])))
    items.push({
      str: it.str,
      x: tx[4],
      base: tx[5],
      w: Math.abs(width) || it.str.length * size * 0.5,
      size,
      ...fontInfo(it.fontName),
    })
  }
  return { items, width: viewport.width, height: viewport.height, viewport }
}

export function countChars(items) {
  let n = 0
  for (const it of items) n += it.str.replace(/\s+/g, '').length
  return n
}
