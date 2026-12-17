// Document-scanner image processing: find the page edges, flatten the
// perspective, and clean up lighting so text is crisp for reading and OCR.

/** Finds the four corners of a bright sheet of paper; falls back to the full image. */
export function detectQuad(canvas) {
  const S = 360
  const scale = Math.min(1, S / Math.max(canvas.width, canvas.height))
  const w = Math.max(8, Math.round(canvas.width * scale))
  const h = Math.max(8, Math.round(canvas.height * scale))
  const c = document.createElement('canvas')
  c.width = w
  c.height = h
  const ctx = c.getContext('2d', { willReadFrequently: true })
  ctx.drawImage(canvas, 0, 0, w, h)
  const px = ctx.getImageData(0, 0, w, h).data
  const gray = new Float32Array(w * h)
  const hist = new Array(256).fill(0)
  for (let i = 0, j = 0; i < gray.length; i++, j += 4) {
    const v = Math.round(px[j] * 0.299 + px[j + 1] * 0.587 + px[j + 2] * 0.114)
    gray[i] = v
    hist[v]++
  }
  // Otsu threshold
  const total = w * h
  let sum = 0
  for (let i = 0; i < 256; i++) sum += i * hist[i]
  let sumB = 0
  let wB = 0
  let best = 0
  let thr = 128
  for (let t = 0; t < 256; t++) {
    wB += hist[t]
    if (!wB) continue
    const wF = total - wB
    if (!wF) break
    sumB += t * hist[t]
    const mB = sumB / wB
    const mF = (sum - sumB) / wF
    const between = wB * wF * (mB - mF) ** 2
    if (between > best) {
      best = between
      thr = t
    }
  }
  // Largest bright connected region (the paper).
  const bright = new Uint8Array(total)
  for (let i = 0; i < total; i++) bright[i] = gray[i] > thr ? 1 : 0
  const label = new Int32Array(total).fill(-1)
  let bestRegion = null
  const stack = []
  for (let i = 0; i < total; i++) {
    if (!bright[i] || label[i] !== -1) continue
    let count = 0
    const region = { tl: [0, 0, Infinity], tr: [0, 0, -Infinity], br: [0, 0, -Infinity], bl: [0, 0, Infinity], touches: 0 }
    stack.push(i)
    label[i] = i
    while (stack.length) {
      const p = stack.pop()
      count++
      const x = p % w
      const y = (p / w) | 0
      if (x === 0 || y === 0 || x === w - 1 || y === h - 1) region.touches++
      if (x + y < region.tl[2]) region.tl = [x, y, x + y]
      if (x + y > region.br[2]) region.br = [x, y, x + y]
      if (x - y > region.tr[2]) region.tr = [x, y, x - y]
      if (x - y < region.bl[2]) region.bl = [x, y, x - y]
      const nb = [p - 1, p + 1, p - w, p + w]
      for (let k = 0; k < 4; k++) {
        const q = nb[k]
        if (q < 0 || q >= total) continue
        if ((k === 0 && x === 0) || (k === 1 && x === w - 1)) continue
        if (bright[q] && label[q] === -1) {
          label[q] = i
          stack.push(q)
        }
      }
    }
    if (!bestRegion || count > bestRegion.count) bestRegion = { ...region, count }
  }
  const full = fullQuad(canvas)
  if (!bestRegion) return full
  const frac = bestRegion.count / total
  // Paper filling (almost) the whole frame, or a tiny blob: keep the full image.
  if (frac < 0.18 || frac > 0.93) return full
  const inv = 1 / scale
  const q = [bestRegion.tl, bestRegion.tr, bestRegion.br, bestRegion.bl].map(([x, y]) => ({ x: x * inv, y: y * inv }))
  if (quadArea(q) < canvas.width * canvas.height * 0.15) return full
  const cx = (q[0].x + q[1].x + q[2].x + q[3].x) / 4
  const cy = (q[0].y + q[1].y + q[2].y + q[3].y) / 4
  return q.map((p) => ({ x: p.x + (cx - p.x) * 0.012, y: p.y + (cy - p.y) * 0.012 }))
}

export function fullQuad(canvas) {
  return [
    { x: 0, y: 0 },
    { x: canvas.width, y: 0 },
    { x: canvas.width, y: canvas.height },
    { x: 0, y: canvas.height },
  ]
}

function quadArea(q) {
  let a = 0
  for (let i = 0; i < 4; i++) {
    const p = q[i]
    const n = q[(i + 1) % 4]
    a += p.x * n.y - n.x * p.y
  }
  return Math.abs(a / 2)
}

const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y)

// Solves the 8 unknowns of the homography mapping dst → src.
function homography(src, dst) {
  const A = []
  const b = []
  for (let i = 0; i < 4; i++) {
    const { x: X, y: Y } = dst[i]
    const { x, y } = src[i]
    A.push([X, Y, 1, 0, 0, 0, -x * X, -x * Y])
    b.push(x)
    A.push([0, 0, 0, X, Y, 1, -y * X, -y * Y])
    b.push(y)
  }
  // Gaussian elimination
  const n = 8
  for (let col = 0; col < n; col++) {
    let piv = col
    for (let r = col + 1; r < n; r++) if (Math.abs(A[r][col]) > Math.abs(A[piv][col])) piv = r
    ;[A[col], A[piv]] = [A[piv], A[col]]
    ;[b[col], b[piv]] = [b[piv], b[col]]
    const d = A[col][col] || 1e-12
    for (let r = 0; r < n; r++) {
      if (r === col) continue
      const f = A[r][col] / d
      if (!f) continue
      for (let c = col; c < n; c++) A[r][c] -= f * A[col][c]
      b[r] -= f * b[col]
    }
  }
  return b.map((v, i) => v / (A[i][i] || 1e-12))
}

/** Flattens the quadrilateral `quad` (tl, tr, br, bl) of `canvas` into a rectangle. */
export function warp(canvas, quad, maxSide = 2400) {
  const [tl, tr, br, bl] = quad
  let W = Math.max(dist(tl, tr), dist(bl, br))
  let H = Math.max(dist(tl, bl), dist(tr, br))
  const s = Math.min(1, maxSide / Math.max(W, H))
  W = Math.max(1, Math.round(W * s))
  H = Math.max(1, Math.round(H * s))
  const isFull =
    Math.abs(tl.x) < 1 && Math.abs(tl.y) < 1 && Math.abs(br.x - canvas.width) < 1 && Math.abs(br.y - canvas.height) < 1 &&
    Math.abs(tr.x - canvas.width) < 1 && Math.abs(bl.y - canvas.height) < 1
  const out = document.createElement('canvas')
  out.width = W
  out.height = H
  const octx = out.getContext('2d')
  if (isFull) {
    octx.imageSmoothingQuality = 'high'
    octx.drawImage(canvas, 0, 0, W, H)
    return out
  }
  const sctx = canvas.getContext('2d', { willReadFrequently: true })
  const src = sctx.getImageData(0, 0, canvas.width, canvas.height)
  const sw = canvas.width
  const sh = canvas.height
  const sp = src.data
  const dst = octx.createImageData(W, H)
  const dp = dst.data
  const [a, b, c, d, e, f, g, h] = homography(quad, [
    { x: 0, y: 0 },
    { x: W, y: 0 },
    { x: W, y: H },
    { x: 0, y: H },
  ])
  let o = 0
  for (let Y = 0; Y < H; Y++) {
    for (let X = 0; X < W; X++, o += 4) {
      const den = g * X + h * Y + 1
      const x = (a * X + b * Y + c) / den
      const y = (d * X + e * Y + f) / den
      const x0 = Math.floor(x)
      const y0 = Math.floor(y)
      if (x0 < 0 || y0 < 0 || x0 >= sw - 1 || y0 >= sh - 1) {
        dp[o] = dp[o + 1] = dp[o + 2] = 255
        dp[o + 3] = 255
        continue
      }
      const fx = x - x0
      const fy = y - y0
      const i00 = (y0 * sw + x0) * 4
      const i10 = i00 + 4
      const i01 = i00 + sw * 4
      const i11 = i01 + 4
      for (let k = 0; k < 3; k++) {
        const top = sp[i00 + k] + (sp[i10 + k] - sp[i00 + k]) * fx
        const bot = sp[i01 + k] + (sp[i11 + k] - sp[i01 + k]) * fx
        dp[o + k] = top + (bot - top) * fy
      }
      dp[o + 3] = 255
    }
  }
  octx.putImageData(dst, 0, 0)
  return out
}

/**
 * mode: 'original' | 'enhance' (even lighting, whiter paper, keeps colour) | 'bw' (high-contrast grayscale)
 */
export function enhance(canvas, mode) {
  if (mode === 'original') return canvas
  const W = canvas.width
  const H = canvas.height
  // Estimate the paper's lighting with a heavily blurred copy.
  const sw = Math.max(1, Math.round(W / 24))
  const sh = Math.max(1, Math.round(H / 24))
  const small = document.createElement('canvas')
  small.width = sw
  small.height = sh
  const sctx = small.getContext('2d', { willReadFrequently: true })
  sctx.filter = 'blur(2px)'
  sctx.drawImage(canvas, 0, 0, sw, sh)
  const bg = document.createElement('canvas')
  bg.width = W
  bg.height = H
  const bctx = bg.getContext('2d', { willReadFrequently: true })
  bctx.imageSmoothingQuality = 'high'
  bctx.drawImage(small, 0, 0, W, H)
  const bgd = bctx.getImageData(0, 0, W, H).data

  const out = document.createElement('canvas')
  out.width = W
  out.height = H
  const octx = out.getContext('2d', { willReadFrequently: true })
  const img = canvas.getContext('2d', { willReadFrequently: true }).getImageData(0, 0, W, H)
  const d = img.data
  for (let i = 0; i < d.length; i += 4) {
    if (mode === 'bw') {
      const g = d[i] * 0.299 + d[i + 1] * 0.587 + d[i + 2] * 0.114
      const bgl = Math.max(30, bgd[i] * 0.299 + bgd[i + 1] * 0.587 + bgd[i + 2] * 0.114)
      let v = (g / bgl) * 255
      v = (v - 90) * (255 / 140)
      v = v < 0 ? 0 : v > 255 ? 255 : v
      d[i] = d[i + 1] = d[i + 2] = v
    } else {
      for (let k = 0; k < 3; k++) {
        let v = (d[i + k] / Math.max(30, bgd[i + k])) * 255
        v = (v - 40) * (255 / 205)
        d[i + k] = v < 0 ? 0 : v > 255 ? 255 : v
      }
    }
  }
  octx.putImageData(img, 0, 0)
  return out
}

export function rotate(canvas, dir) {
  const out = document.createElement('canvas')
  out.width = canvas.height
  out.height = canvas.width
  const ctx = out.getContext('2d')
  ctx.translate(out.width / 2, out.height / 2)
  ctx.rotate((dir * Math.PI) / 2)
  ctx.drawImage(canvas, -canvas.width / 2, -canvas.height / 2)
  return out
}

export function rotateQuad(quad, canvas, dir) {
  // corners follow the image when it turns 90°
  const W = canvas.width
  const H = canvas.height
  const pts = quad.map(({ x, y }) => (dir > 0 ? { x: H - y, y: x } : { x: y, y: W - x }))
  // re-order to tl, tr, br, bl
  return dir > 0 ? [pts[3], pts[0], pts[1], pts[2]] : [pts[1], pts[2], pts[3], pts[0]]
}

/**
 * For photos of paper: if a page is found on a background, crop, straighten
 * and brighten it. Screenshots and flat scans are returned unchanged.
 */
export function autoClean(canvas) {
  const q = detectQuad(canvas)
  const full = fullQuad(canvas)
  const moved = q.some((p, i) => Math.hypot(p.x - full[i].x, p.y - full[i].y) > Math.max(canvas.width, canvas.height) * 0.02)
  if (!moved) return { canvas, cleaned: false }
  return { canvas: enhance(warp(canvas, q), 'enhance'), cleaned: true }
}

/** Full processing pipeline for one scanned page. */
export function processPage(page, maxSide = 2400) {
  const flat = warp(page.canvas, page.quad, maxSide)
  return enhance(flat, page.filter)
}
