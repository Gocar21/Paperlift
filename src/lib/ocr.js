// Text recognition with tesseract.js. The engine and language data download once
// (from a CDN) and are cached by the browser; the images never leave the device.
import { createWorker } from 'tesseract.js'

import { CancelledError } from './files.js'
import { getOcrLang } from './ocrLang.js'
export { OCR_LANGS, getOcrLang, setOcrLang } from './ocrLang.js'

let workerPromise = null
let workerLang = null
let listener = null

function engineLangs(lang) {
  return lang === 'eng' ? 'eng' : `${lang}+eng`
}

async function getWorker() {
  const lang = getOcrLang()
  if (workerPromise && workerLang === lang) return workerPromise
  if (workerPromise) {
    const old = workerPromise
    workerPromise = null
    old.then((w) => w.terminate()).catch(() => {})
  }
  workerLang = lang
  workerPromise = createWorker(engineLangs(lang), 1, {
    logger: (m) => listener?.(m),
    errorHandler: () => {},
  }).catch((err) => {
    workerPromise = null
    throw new Error(
      navigator.onLine
        ? 'The text-recognition engine couldn’t load. Check your connection and try again.'
        : 'You’re offline. Text recognition needs an internet connection the first time it runs.',
      { cause: err },
    )
  })
  return workerPromise
}

const STATUS = {
  'loading tesseract core': 'Loading the text-recognition engine',
  'initializing tesseract': 'Starting the text-recognition engine',
  'loading language traineddata': 'Downloading language data',
  'loading language traineddata (from cache)': 'Loading language data',
  'initializing api': 'Starting the text-recognition engine',
  'recognizing text': 'Reading text',
}

/**
 * Recognises text in a canvas. onProgress receives ({ label, progress }).
 * Returns tesseract's data (text + blocks with word boxes).
 */
export async function recognize(canvas, onProgress) {
  listener = (m) => {
    if (!onProgress) return
    const label = STATUS[m.status] || null
    if (label) onProgress({ label, progress: typeof m.progress === 'number' ? m.progress : null })
  }
  try {
    const started = getWorker()
    const job = workerPromise
    const worker = await started
    if (job !== workerPromise) throw new CancelledError() // stopped while the engine was loading
    const { data } = await worker.recognize(canvas, {}, { text: true, blocks: true })
    return data
  } finally {
    listener = null
  }
}

/** Stops any running recognition right away. */
export function cancelOcr() {
  if (!workerPromise) return
  const p = workerPromise
  workerPromise = null
  workerLang = null
  p.then((w) => w.terminate()).catch(() => {})
}

/** Flattens tesseract output into word boxes (canvas pixels). */
export function ocrWords(data) {
  const words = []
  for (const b of data?.blocks || [])
    for (const p of b.paragraphs || [])
      for (const l of p.lines || [])
        for (const w of l.words || []) {
          if (!w.text?.trim() || w.confidence < 40 || !/[\p{L}\p{N}]/u.test(w.text)) continue
          words.push({ text: w.text, x0: w.bbox.x0, y0: w.bbox.y0, x1: w.bbox.x1, y1: w.bbox.y1, conf: w.confidence })
        }
  return words
}
