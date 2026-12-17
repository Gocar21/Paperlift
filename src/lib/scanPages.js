import { detectQuad } from './scan.js'
import { cloneCanvas } from './files.js'

let seq = 0

/** A page in the scanner: the original photo, its crop corners and a clean-up filter. */
export function makeScanPage(canvas) {
  const thumb = cloneCanvas(canvas, 240)
  return {
    id: `s${Date.now().toString(36)}${seq++}`,
    canvas,
    quad: detectQuad(canvas),
    filter: 'enhance',
    thumb: thumb.toDataURL('image/jpeg', 0.7),
  }
}
