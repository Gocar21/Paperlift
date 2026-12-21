// Finds the places on a form where something should be written:
// blank lines (underscores or drawn rules), empty table cells, boxes, "Label:" gaps
// and checkboxes. Works on any rendered page, scanned or digital.

let idSeq = 0
export const newId = () => `f${Date.now().toString(36)}${(idSeq++).toString(36)}`

const BLANK_TOKEN = /^[_.…·]{4,}$|_{3,}/

/** Splits words/items into word boxes, cutting out "_____" and "......" runs. */
export function splitBlanks(words) {
  const out = []
  const blanks = []
  for (const w of words) {
    const text = w.text
    if (!/[_.…]{4,}|_{3,}/.test(text)) {
      out.push(w)
      continue
    }
    const total = Math.max(1, text.length)
    const width = w.x1 - w.x0
    const re = /([_]{3,}|[.…·]{4,})|([^_.…·\s]+(?:[.…·]{1,3}[^_.…·\s]+)*[.:]?)/g
    let m
    while ((m = re.exec(text))) {
      const x0 = w.x0 + (width * m.index) / total
      const x1 = w.x0 + (width * (m.index + m[0].length)) / total
      if (m[1]) blanks.push({ x0, x1, y0: w.y0, y1: w.y1 })
      else out.push({ ...w, text: m[0], x0, x1 })
    }
  }
  return { words: out, blanks }
}

function darkMask(canvas, limit = 160) {
  const ctx = canvas.getContext('2d', { willReadFrequently: true })
  const { width: W, height: H } = canvas
  const px = ctx.getImageData(0, 0, W, H).data
  const mask = new Uint8Array(W * H)
  for (let i = 0, j = 0; i < mask.length; i++, j += 4) {
    if (px[j + 3] < 100) continue
    const lum = px[j] * 0.299 + px[j + 1] * 0.587 + px[j + 2] * 0.114
    if (lum < limit) mask[i] = 1
  }
  return { mask, W, H }
}

function horizontalLines(mask, W, H, minLen) {
  const segs = []
  for (let y = 0; y < H; y++) {
    const row = y * W
    let x = 0
    while (x < W) {
      if (!mask[row + x]) {
        x++
        continue
      }
      const start = x
      let end = x
      let gap = 0
      while (x < W) {
        if (mask[row + x]) {
          end = x
          gap = 0
        } else if (++gap > 2) break
        x++
      }
      if (end - start + 1 >= minLen) segs.push({ y, x0: start, x1: end })
    }
  }
  // Merge segments on neighbouring rows into lines with a thickness.
  const lines = []
  let active = []
  for (const s of segs) {
    active = active.filter((l) => l.y1 >= s.y - 1)
    let hit = null
    for (const l of active) {
      const ov = Math.min(l.x1, s.x1) - Math.max(l.x0, s.x0)
      if (l.y1 >= s.y - 1 && ov > 0.7 * Math.min(l.x1 - l.x0, s.x1 - s.x0)) {
        hit = l
        break
      }
    }
    if (hit) {
      hit.y1 = s.y
      hit.x0 = Math.min(hit.x0, s.x0)
      hit.x1 = Math.max(hit.x1, s.x1)
    } else {
      const l = { y0: s.y, y1: s.y, x0: s.x0, x1: s.x1 }
      lines.push(l)
      active.push(l)
    }
  }
  return lines
}

function verticalLines(mask, W, H, minLen) {
  const lines = []
  for (let x = 0; x < W; x++) {
    let y = 0
    while (y < H) {
      if (!mask[y * W + x]) {
        y++
        continue
      }
      const start = y
      let end = y
      let gap = 0
      while (y < H) {
        if (mask[y * W + x]) {
          end = y
          gap = 0
        } else if (++gap > 2) break
        y++
      }
      if (end - start + 1 >= minLen) lines.push({ x, y0: start, y1: end })
    }
  }
  // merge adjacent columns
  const merged = []
  for (const l of lines) {
    const m = merged.find((o) => o.x1 >= l.x - 1 && Math.min(o.y1, l.y1) - Math.max(o.y0, l.y0) > 0.7 * (l.y1 - l.y0))
    if (m) {
      m.x1 = l.x
      m.y0 = Math.min(m.y0, l.y0)
      m.y1 = Math.max(m.y1, l.y1)
    } else merged.push({ x0: l.x, x1: l.x, y0: l.y0, y1: l.y1 })
  }
  return merged.filter((l) => l.x1 - l.x0 <= 6)
}

function findCheckboxes(mask, W, H, textH) {
  const minS = Math.max(7, Math.round(textH * 0.55))
  const maxS = Math.max(minS + 4, Math.round(textH * 2.2))
  const boxes = []
  const dark = (x, y) => mask[y * W + x] === 1
  for (let y = 0; y < H - minS; y++) {
    let x = 0
    while (x < W) {
      if (!dark(x, y)) {
        x++
        continue
      }
      const start = x
      while (x < W && dark(x, y)) x++
      const len = x - start
      if (len < minS || len > maxS) continue
      // top edge found; look for a bottom edge roughly `len` below
      for (let dy = Math.round(len * 0.75); dy <= Math.round(len * 1.3) && y + dy < H; dy++) {
        const yb = y + dy
        let run = 0
        for (let xx = start; xx < start + len; xx++) if (dark(xx, yb)) run++
        if (run < len * 0.85) continue
        let left = 0
        let right = 0
        let inside = 0
        let insideN = 0
        for (let yy = y; yy <= yb; yy++) {
          if (dark(start, yy) || dark(start + 1, yy)) left++
          if (dark(start + len - 1, yy) || dark(start + len - 2, yy)) right++
        }
        for (let yy = y + 3; yy < yb - 2; yy++)
          for (let xx = start + 3; xx < start + len - 3; xx++) {
            insideN++
            if (dark(xx, yy)) inside++
          }
        const h = dy + 1
        if (left > h * 0.85 && right > h * 0.85 && (insideN === 0 || inside / insideN < 0.12)) {
          boxes.push({ x0: start, y0: y, x1: start + len - 1, y1: yb })
          break
        }
      }
    }
  }
  // de-duplicate (thick borders yield several hits)
  const out = []
  for (const b of boxes) {
    if (!out.some((o) => Math.abs(o.x0 - b.x0) < 4 && Math.abs(o.y0 - b.y0) < 4)) out.push(b)
  }
  return out
}

const overlapX = (a, b) => Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0)
const overlapY = (a, b) => Math.min(a.y1, b.y1) - Math.max(a.y0, b.y0)

function iou(a, b) {
  const ix = overlapX(a, b)
  const iy = overlapY(a, b)
  if (ix <= 0 || iy <= 0) return 0
  const inter = ix * iy
  const area = (r) => (r.x1 - r.x0) * (r.y1 - r.y0)
  return inter / Math.min(area(a), area(b))
}

/**
 * @param {HTMLCanvasElement} canvas  rendered page
 * @param {{text:string,x0:number,y0:number,x1:number,y1:number}[]} rawWords  word boxes in canvas px
 * @param {number} pxPerPt  canvas pixels per page unit
 * @returns fields in page units (top-left origin)
 */
export function detectFields(canvas, rawWords, pxPerPt) {
  const { words, blanks } = splitBlanks(rawWords)
  const { mask, W, H } = darkMask(canvas)
  const heights = words.map((w) => w.y1 - w.y0).filter((h) => h > 3)
  heights.sort((a, b) => a - b)
  const textH = heights.length ? heights[heights.length >> 1] : 11 * pxPerPt
  const minLen = Math.max(Math.round(textH * 3.2), Math.round(W * 0.04))
  const maxThick = Math.max(4, Math.round(textH * 0.28))

  const hLines = horizontalLines(mask, W, H, minLen).filter(
    (l) => l.y1 - l.y0 + 1 <= maxThick && l.x1 - l.x0 < W * 0.92 && l.y0 > H * 0.015 && l.y1 < H * 0.985,
  )
  const vLines = verticalLines(mask, W, H, Math.max(Math.round(textH * 1.1), 10))

  // Rules that sit inside a word box are glyph strokes or underlined text: drop.
  const rules = hLines.filter((l) => {
    const mid = (l.y0 + l.y1) / 2
    return !words.some(
      (w) => mid > w.y0 + (w.y1 - w.y0) * 0.15 && mid < w.y1 - (w.y1 - w.y0) * 0.1 && overlapX(w, l) > (l.x1 - l.x0) * 0.5,
    )
  })
  // Text blanks ("____", "......") also count as rules.
  for (const b of blanks) {
    if (!rules.some((r) => Math.abs(r.y0 - b.y1) < textH * 0.6 && overlapX(r, b) > (b.x1 - b.x0) * 0.5))
      rules.push({ x0: b.x0, x1: b.x1, y0: b.y1 - 1, y1: b.y1 })
  }

  const fields = []
  const bandH = textH * 1.7

  for (const r of rules) {
    // the line above (cell top / box top) limits the height
    let top = r.y0 - bandH
    for (const o of hLines) {
      if (o === r || o.y1 >= r.y0 - textH * 0.6) continue
      if (o.y1 > top && overlapX(o, r) > (r.x1 - r.x0) * 0.5) top = o.y1 + 2
    }
    const band = { x0: r.x0, x1: r.x1, y0: top, y1: r.y0 - 1 }
    if (band.y1 - band.y0 < textH * 0.7) continue

    // The top edge of a box or table (verticals only hang below it) is not a writing line.
    const within = (v) => v.x0 >= r.x0 - 4 && v.x1 <= r.x1 + 4
    const hangsBelow = vLines.some((v) => within(v) && Math.abs(v.y0 - r.y0) <= 4 && v.y1 > r.y1 + textH * 0.5)
    const reachesAbove = vLines.some((v) => within(v) && v.y0 < r.y0 - textH * 0.5 && v.y1 >= r.y0 - 4)
    if (hangsBelow && !reachesAbove) continue
    const isEdge = (x) => vLines.some((v) => Math.abs(v.x0 - x) <= 5 && v.y0 < band.y1 - 2 && v.y1 > (band.y0 + band.y1) / 2)

    // vertical rules crossing the band split it into cells
    const cuts = vLines
      .filter((v) => v.x0 > band.x0 + textH && v.x1 < band.x1 - textH && v.y0 < band.y1 - 2 && v.y1 > (band.y0 + band.y1) / 2)
      .map((v) => [v.x0, v.x1])
      .sort((a, b) => a[0] - b[0])
    const cells = []
    let cx = band.x0
    for (const [a, b] of cuts) {
      cells.push([cx, a - 1])
      cx = b + 1
    }
    cells.push([cx, band.x1])

    for (const [cx0, cx1] of cells) {
      const cell = { x0: cx0, x1: cx1, y0: band.y0, y1: band.y1 }
      const bounded = (cx0 !== band.x0 || isEdge(cx0)) && (cx1 !== band.x1 || isEdge(cx1))
      const inside = words
        .filter((w) => {
          const my = (w.y0 + w.y1) / 2
          return my > cell.y0 && my < cell.y1 + textH * 0.2 && overlapX(w, cell) > 0
        })
        .sort((a, b) => a.x0 - b.x0)
      // free gaps between the words in the cell
      const gaps = []
      let x = cell.x0
      for (const w of inside) {
        if (w.x0 - x > 0) gaps.push([x, w.x0])
        x = Math.max(x, w.x1)
      }
      gaps.push([x, cell.x1])
      const cellW = cell.x1 - cell.x0
      // In a table, a cell that already has text is a heading or an answer, not a blank.
      if (bounded && inside.length) continue
      for (const [g0, g1] of gaps) {
        const gw = g1 - g0 - textH * 0.6
        if (gw < Math.max(textH * 3, cellW * (inside.length ? 0.22 : 0))) continue
        const h = Math.min(cell.y1 - cell.y0, textH * 1.6)
        fields.push({
          type: 'text',
          box: { x0: g0 + (g0 === cell.x0 ? 2 : textH * 0.4), x1: g1 - 2, y0: cell.y1 - h, y1: cell.y1 },
          rule: r,
          cell: bounded,
        })
      }
    }
  }

  const boxes = findCheckboxes(mask, W, H, textH)

  // "Label:" followed by empty space on the same line (forms without rules).
  const rightEdge = Math.max(W * 0.6, ...words.map((w) => w.x1))
  for (const w of words) {
    if (!/:$/.test(w.text) || w.text.length < 3 || w.bold) continue
    const sameLine = words
      .filter((o) => o !== w && overlapY(o, w) > (w.y1 - w.y0) * 0.5 && o.x0 >= w.x1)
      .sort((a, b) => a.x0 - b.x0)
    const next = sameLine[0]
    const x0 = w.x1 + textH * 0.5
    const x1 = next ? next.x0 - textH * 0.6 : rightEdge
    if (x1 - x0 < textH * 5) continue
    // "Membership type:" introducing a row of checkboxes is a heading, not a blank
    if (boxes.some((b) => b.y0 > w.y1 && b.y0 - w.y1 < textH * 3 && b.x0 < x1 && b.x1 > w.x0 - textH * 4)) continue
    const box = { x0, x1, y0: w.y0 - textH * 0.25, y1: w.y1 + textH * 0.25 }
    if (fields.some((f) => iou(f.box, box) > 0.2)) continue
    fields.push({ type: 'text', box, labelHint: w })
  }

  for (const b of boxes) {
    if (fields.some((f) => iou(f.box, b) > 0.5)) continue
    // round letters (O, D, Q) inside real words are not checkboxes
    if (words.some((w) => iou(w, b) > 0.3 && (w.text.match(/[\p{L}\p{N}]/gu) || []).length >= 2)) continue
    fields.push({ type: 'check', box: b })
  }

  // remove duplicates, keep larger boxes first
  fields.sort((a, b) => (b.box.x1 - b.box.x0) * (b.box.y1 - b.box.y0) - (a.box.x1 - a.box.x0) * (a.box.y1 - a.box.y0))
  const kept = []
  for (const f of fields) if (!kept.some((k) => iou(k.box, f.box) > 0.5)) kept.push(f)
  kept.sort((a, b) => a.box.y0 - b.box.y0 || a.box.x0 - b.box.x0)

  return kept.map((f) => {
    const label = findLabel(f, words, textH)
    const sig = /signature|sign here|signed by|lagda/i.test(label)
    const box = f.box
    const hPt = (box.y1 - box.y0) / pxPerPt
    return {
      id: newId(),
      type: f.type === 'check' ? 'check' : sig ? 'signature' : 'text',
      x: box.x0 / pxPerPt,
      y: box.y0 / pxPerPt,
      w: (box.x1 - box.x0) / pxPerPt,
      h: hPt,
      fontSize: Math.max(7, Math.min(12, hPt * 0.62)),
      label,
      value: '',
      source: 'detected',
      table: !!f.cell,
    }
  })
}

/** Blank lines and checkboxes on a page (canvas px), for keeping them in converted text. */
export function findMarks(canvas, textH) {
  const { mask, W, H } = darkMask(canvas)
  const th = textH || Math.max(10, Math.round(H / 90))
  const minLen = Math.max(Math.round(th * 3.2), Math.round(W * 0.04))
  const vLines = verticalLines(mask, W, H, Math.max(Math.round(th * 1.1), 10))
  const rules = horizontalLines(mask, W, H, minLen)
    .filter((l) => l.y1 - l.y0 + 1 <= Math.max(4, th * 0.28) && l.x1 - l.x0 < W * 0.92 && l.y0 > H * 0.015 && l.y1 < H * 0.985)
    // skip table and box borders
    .filter((l) => !vLines.some((v) => v.x0 >= l.x0 - 4 && v.x1 <= l.x1 + 4 && v.y0 <= l.y1 + 4 && v.y1 >= l.y0 - 4))
  let tables = findTables(mask, W, H, th)
  // Many documents draw tables with pale grey lines.
  if (!tables.length) tables = findTables(darkMask(canvas, 226).mask, W, H, th)
  return { rules, boxes: findCheckboxes(mask, W, H, th), tables }
}

/** Finds ruled grids with at least 2 rows and 2 columns. Returns their line positions in px. */
function findTables(mask, W, H, th) {
  const thin = Math.max(5, th * 0.35)
  const hs = horizontalLines(mask, W, H, Math.max(Math.round(th * 3), Math.round(W * 0.04))).filter((l) => l.y1 - l.y0 < thin)
  const vs = verticalLines(mask, W, H, Math.max(Math.round(th * 1.1), 10))
  const near = 4
  const touch = (h, v) => v.x1 >= h.x0 - near && v.x0 <= h.x1 + near && v.y0 <= h.y1 + near && v.y1 >= h.y0 - near
  const cluster = (values) => {
    const out = []
    for (const v of values.sort((a, b) => a - b)) if (!out.length || v - out[out.length - 1] > 6) out.push(v)
    return out
  }
  const tables = []
  const used = new Set()
  for (const first of hs) {
    if (used.has(first)) continue
    // Collect every line connected to this one.
    const group = { h: [], v: [] }
    const queue = [['h', first]]
    used.add(first)
    while (queue.length) {
      const [kind, line] = queue.pop()
      group[kind].push(line)
      for (const other of kind === 'h' ? vs : hs) {
        if (used.has(other) || !(kind === 'h' ? touch(line, other) : touch(other, line))) continue
        used.add(other)
        queue.push([kind === 'h' ? 'v' : 'h', other])
      }
    }
    if (group.h.length < 3 || !group.v.length) continue
    const dividers = group.v.map((v) => ({ x: (v.x0 + v.x1) / 2, y0: v.y0, y1: v.y1 }))
    // Tables without side borders still end where their horizontal lines end.
    const xs = cluster([...dividers.map((d) => d.x), Math.min(...group.h.map((h) => h.x0)), Math.max(...group.h.map((h) => h.x1))])
    const ys = cluster(group.h.map((h) => (h.y0 + h.y1) / 2))
    if (xs.length >= 3 && ys.length >= 3) tables.push({ xs, ys, dividers })
  }
  return tables
}

/**
 * Copy of the page with long ruled lines painted white. Table borders and
 * underlines confuse OCR; without them the labels read far more reliably.
 */
export function eraseLines(canvas) {
  const out = document.createElement('canvas')
  out.width = canvas.width
  out.height = canvas.height
  const ctx = out.getContext('2d', { willReadFrequently: true })
  ctx.drawImage(canvas, 0, 0)
  const { mask, W, H } = darkMask(out)
  const img = ctx.getImageData(0, 0, W, H)
  const d = img.data
  const paint = (x, y) => {
    if (x < 0 || y < 0 || x >= W || y >= H) return
    const i = (y * W + x) * 4
    d[i] = d[i + 1] = d[i + 2] = 255
  }
  const minH = Math.max(100, Math.round(W * 0.06))
  for (const l of horizontalLines(mask, W, H, minH)) {
    if (l.y1 - l.y0 > 8) continue
    for (let y = l.y0 - 1; y <= l.y1 + 1; y++) for (let x = l.x0; x <= l.x1; x++) paint(x, y)
  }
  const minV = Math.max(60, Math.round(H * 0.045))
  for (const v of verticalLines(mask, W, H, minV)) {
    for (let x = v.x0 - 1; x <= v.x1 + 1; x++) for (let y = v.y0; y <= v.y1; y++) paint(x, y)
  }
  ctx.putImageData(img, 0, 0)
  return out
}

/** Label for a box (canvas px) from the words around it. */
export function labelNear(box, words, textH, type = 'text') {
  return findLabel({ box, type }, words, textH)
}

function findLabel(f, words, textH) {
  const b = f.box
  const midY = (b.y0 + b.y1) / 2
  const join = (ws) =>
    ws
      .map((w) => w.text)
      .join(' ')
      .replace(/\s+/g, ' ')
      .replace(/[:_.\s]+$/, '')
      .trim()

  // left on the same line
  const left = words
    .filter((w) => w.x1 <= b.x0 + textH * 0.6 && Math.abs((w.y0 + w.y1) / 2 - midY) < Math.max(textH * 0.9, (b.y1 - b.y0) * 0.6))
    .sort((a, c) => c.x1 - a.x1)
  const picked = []
  let edge = b.x0
  for (const w of left) {
    if (edge - w.x1 > textH * (picked.length ? 1.4 : f.type === 'check' ? 2.5 : 12)) break
    picked.unshift(w)
    edge = w.x0
    if (picked.length >= 6 || /[:]$/.test(w.text) && picked.length > 1) break
  }
  // checkboxes are usually labelled on the right
  if (f.type === 'check') {
    const right = words
      .filter((w) => w.x0 >= b.x1 - 2 && w.x0 - b.x1 < textH * 2.5 && Math.abs((w.y0 + w.y1) / 2 - midY) < textH)
      .sort((a, c) => a.x0 - c.x0)
    const ws = []
    let e = b.x1
    for (const w of right) {
      if (w.x0 - e > textH * 1.2) break
      ws.push(w)
      e = w.x1
      if (ws.length >= 5) break
    }
    if (ws.length) return join(ws)
  }
  if (picked.length) return join(picked)

  // table cell: use the column heading above it
  if (f.cell) {
    const above = words
      .filter((w) => w.y1 <= b.y0 + 2 && b.y0 - w.y1 < textH * 10 && overlapX(w, b) > (w.x1 - w.x0) * 0.5)
      .sort((a, c) => c.y1 - a.y1)
    if (above.length) {
      const rowY = above[0].y1
      return join(above.filter((w) => Math.abs(w.y1 - rowY) < textH * 0.5).sort((a, c) => a.x0 - c.x0).slice(0, 6))
    }
  }

  // below the rule ("Signature over printed name")
  const below = words
    .filter((w) => w.y0 >= b.y1 - 2 && w.y0 - b.y1 < textH * 1.6 && overlapX(w, b) > 0)
    .sort((a, c) => a.x0 - c.x0)
  if (below.length) return join(below.slice(0, 6))
  // above
  const above = words
    .filter((w) => w.y1 <= b.y0 + 2 && b.y0 - w.y1 < textH * 1.4 && overlapX(w, b) > 0)
    .sort((a, c) => a.x0 - c.x0)
  if (above.length) return join(above.slice(0, 6))
  return ''
}

/** Reads real (AcroForm) fields from a PDF page. Coordinates in viewport units (scale 1). */
export async function pdfFormFields(page, viewport, pageIndex) {
  const annots = await page.getAnnotations({ intent: 'display' })
  const out = []
  for (const a of annots) {
    if (a.subtype !== 'Widget' || !a.fieldName || a.hidden) continue
    if (a.fieldType === 'Btn' && a.pushButton) continue
    const [x1, y1] = viewport.convertToViewportPoint(a.rect[0], a.rect[1])
    const [x2, y2] = viewport.convertToViewportPoint(a.rect[2], a.rect[3])
    const x = Math.min(x1, x2)
    const y = Math.min(y1, y2)
    const w = Math.abs(x2 - x1)
    const h = Math.abs(y2 - y1)
    if (w < 2 || h < 2) continue
    const base = {
      id: newId(),
      page: pageIndex,
      x,
      y,
      w,
      h,
      label: (a.alternativeText || a.fieldName || '').replace(/[_.]+/g, ' ').trim(),
      acroName: a.fieldName,
      readOnly: !!a.readOnly,
      source: 'form',
    }
    if (a.fieldType === 'Tx') {
      out.push({
        ...base,
        type: 'text',
        multiline: !!a.multiLine,
        maxLen: a.maxLen || undefined,
        value: typeof a.fieldValue === 'string' ? a.fieldValue : '',
        fontSize: a.textContent ? 10 : Math.max(7, Math.min(12, (a.multiLine ? 11 : h * 0.62))),
      })
    } else if (a.fieldType === 'Btn' && (a.checkBox || a.radioButton)) {
      const on = a.radioButton ? a.fieldValue === a.buttonValue : a.fieldValue && a.fieldValue !== 'Off'
      out.push({
        ...base,
        type: 'check',
        radio: !!a.radioButton,
        exportValue: a.buttonValue || a.exportValue || 'Yes',
        value: on ? '1' : '',
      })
    } else if (a.fieldType === 'Sig') {
      // Signed digitally already: leave it alone.
      if (!a.fieldValue) out.push({ ...base, acroName: undefined, type: 'signature', value: '' })
    } else if (a.fieldType === 'Ch') {
      const options = (a.options || []).map((o) => ({ value: o.exportValue ?? o.displayValue, label: o.displayValue ?? o.exportValue }))
      const v = Array.isArray(a.fieldValue) ? a.fieldValue[0] : a.fieldValue
      out.push({ ...base, type: 'choice', options, value: options.find((o) => o.value === v || o.label === v)?.value ?? (v || ''), fontSize: Math.max(7, Math.min(11, h * 0.6)) })
    }
  }
  return out
}
