export const ACCEPT =
  '.pdf,.docx,.odt,.rtf,.txt,.md,.markdown,.html,.htm,.csv,.pptx,.xlsx,.doc,image/*'

const EXT_KIND = {
  pdf: 'pdf',
  docx: 'docx',
  odt: 'odt',
  rtf: 'rtf',
  txt: 'text',
  md: 'markdown',
  markdown: 'markdown',
  html: 'html',
  htm: 'html',
  csv: 'csv',
  pptx: 'pptx',
  xlsx: 'xlsx',
  doc: 'legacy',
  ppt: 'legacy',
  xls: 'legacy',
  pages: 'legacy',
}
const IMAGE_EXT = ['png', 'jpg', 'jpeg', 'webp', 'gif', 'bmp', 'heic', 'heif', 'tif', 'tiff', 'avif']

export function extOf(name = '') {
  const i = name.lastIndexOf('.')
  return i > 0 ? name.slice(i + 1).toLowerCase() : ''
}

export function fileKind(file) {
  const ext = extOf(file.name)
  if (file.type === 'application/pdf' || ext === 'pdf') return 'pdf'
  if (file.type.startsWith('image/') || IMAGE_EXT.includes(ext)) return 'image'
  if (EXT_KIND[ext]) return EXT_KIND[ext]
  if (file.type.startsWith('text/')) return 'text'
  return 'unknown'
}

export function baseName(name = 'document') {
  const i = name.lastIndexOf('.')
  return (i > 0 ? name.slice(0, i) : name) || 'document'
}

export function safeFileName(name) {
  return (name || 'document').replace(/[\\/:*?"<>|]+/g, '-').trim().slice(0, 120) || 'document'
}

export function download(blob, filename) {
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 4000)
}

export function escapeHtml(s) {
  return String(s)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
}

export function formatBytes(n) {
  if (n < 1024) return `${n} B`
  if (n < 1024 * 1024) return `${Math.round(n / 1024)} KB`
  return `${(n / 1024 / 1024).toFixed(1)} MB`
}

/** Reads a text file in whatever encoding it uses: UTF-8, UTF-16 or older Windows text. */
export async function readText(file) {
  const bytes = new Uint8Array(await file.arrayBuffer())
  if (bytes[0] === 0xff && bytes[1] === 0xfe) return new TextDecoder('utf-16le').decode(bytes)
  if (bytes[0] === 0xfe && bytes[1] === 0xff) return new TextDecoder('utf-16be').decode(bytes)
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes)
  } catch {
    return new TextDecoder('windows-1252').decode(bytes)
  }
}

/** Decodes any browser-supported image file into a canvas, honouring EXIF rotation. */
export async function fileToCanvas(file, maxSide = 3200) {
  let bitmap
  try {
    bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' })
  } catch {
    const ext = extOf(file.name)
    if (['heic', 'heif'].includes(ext))
      throw new Error(
        'This browser can’t open HEIC photos. On your phone, share the photo as JPG (or take a screenshot of it) and try again.',
      )
    if (['tif', 'tiff'].includes(ext))
      throw new Error('This browser can’t open TIFF images. Save it as PNG, JPG or PDF and try again.')
    throw new Error('This image couldn’t be opened. Try saving it as PNG or JPG.')
  }
  const scale = Math.min(1, maxSide / Math.max(bitmap.width, bitmap.height))
  const canvas = document.createElement('canvas')
  canvas.width = Math.round(bitmap.width * scale)
  canvas.height = Math.round(bitmap.height * scale)
  const ctx = canvas.getContext('2d')
  ctx.fillStyle = '#fff'
  ctx.fillRect(0, 0, canvas.width, canvas.height)
  ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
  bitmap.close?.()
  return canvas
}

export function canvasToBlob(canvas, type = 'image/png', quality) {
  return new Promise((resolve, reject) =>
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('Could not encode image'))), type, quality),
  )
}

export async function canvasToBytes(canvas, type = 'image/png', quality) {
  const blob = await canvasToBlob(canvas, type, quality)
  return new Uint8Array(await blob.arrayBuffer())
}

export function cloneCanvas(src, maxSide = Infinity) {
  const scale = Math.min(1, maxSide / Math.max(src.width, src.height))
  const c = document.createElement('canvas')
  c.width = Math.max(1, Math.round(src.width * scale))
  c.height = Math.max(1, Math.round(src.height * scale))
  const ctx = c.getContext('2d')
  ctx.imageSmoothingQuality = 'high'
  ctx.drawImage(src, 0, 0, c.width, c.height)
  return c
}

export function dataUrlToBytes(dataUrl) {
  const base64 = dataUrl.split(',')[1] || ''
  const bin = atob(base64)
  const out = new Uint8Array(bin.length)
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i)
  return out
}

export class CancelledError extends Error {
  constructor() {
    super('Cancelled')
    this.name = 'CancelledError'
  }
}
