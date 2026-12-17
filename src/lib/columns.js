// Splits a page into blocks in reading order, so text set in columns is read one column
// at a time instead of straight across the page.

const letters = (s) => (s.match(/[\p{L}\p{N}]/gu) || []).length
const median = (a) => [...a].sort((x, y) => x - y)[a.length >> 1] ?? 0

export function extent(items) {
  return { left: Math.min(...items.map((i) => i.x)), right: Math.max(...items.map((i) => i.x + i.w)) }
}

function toRows(items) {
  const rows = []
  for (const it of [...items].sort((a, b) => a.base - b.base)) {
    const last = rows[rows.length - 1]
    if (last && it.base - last.base <= it.size * 0.3) last.items.push(it)
    else rows.push({ base: it.base, items: [it] })
  }
  for (const r of rows) r.items.sort((a, b) => a.x - b.x)
  return rows
}

/**
 * Finds the run of rows that has an empty vertical strip with running text on both sides.
 * Tables and forms also have empty strips, but short texts that line up row by row: those
 * must still be read across, so they are rejected here.
 */
function findGutter(rows, body, slack) {
  const strip = body * 1.2
  const edges = []
  for (const r of rows)
    r.items.forEach((it, i) => {
      const prev = r.items[i - 1]
      if (prev && it.x - (prev.x + prev.w) < strip) return
      const e = edges.find((o) => Math.abs(o.x - it.x) < body * 0.25)
      if (e) e.n++
      else edges.push({ x: it.x, n: 1 })
    })

  let best = null
  for (const edge of edges) {
    if (edge.n < 3) continue
    const x1 = edge.x - body * 0.3
    const x0 = edge.x - strip
    const free = (r) => !r.items.some((it) => it.x < x1 && it.x + it.w > x0)
    for (let i = 0; i < rows.length; i++) {
      if (!free(rows[i])) continue
      let j = i
      while (j + 1 < rows.length && free(rows[j + 1])) j++
      const found = measure(rows, i, j, x1, slack)
      if (found && (!best || found.score > best.score)) best = found
      i = j
    }
  }
  return best
}

function measure(rows, from, to, x, slack) {
  const sides = [[], []]
  for (let i = from; i <= to; i++) {
    const chars = [0, 0]
    const ends = [-Infinity, -Infinity]
    for (const it of rows[i].items) {
      const s = it.x < x ? 0 : 1
      ends[s] = Math.max(ends[s], it.x + it.w)
      chars[s] += letters(it.str)
    }
    for (const s of [0, 1]) if (ends[s] > -Infinity) sides[s].push({ row: i, chars: chars[s], end: ends[s] })
  }
  const [l, r] = sides
  if (!l.length || !r.length) return null

  // Both columns must run side by side for a few lines.
  const top = Math.max(l[0].row, r[0].row)
  const end = Math.min(l[l.length - 1].row, r[r.length - 1].row)
  const inside = sides.map((s) => s.filter((e) => e.row >= top && e.row <= end))
  if (inside[0].length < 3 || inside[1].length < 3) return null

  const typical = inside.map((s) => median(s.map((e) => e.chars)))
  // Cells of one table row sit on exactly the same baseline; lines of two columns rarely do.
  const level = (row) =>
    rows[row].items.some((a) => a.x < x && rows[row].items.some((b) => b.x >= x && Math.abs(a.base - b.base) <= slack))
  const shared = inside[0].filter((e) => level(e.row)).length / Math.min(inside[0].length, inside[1].length)
  // Running text fills its column line after line; table cells end wherever their text does.
  const fills = (s, start) => {
    const edge = Math.max(...s.map((e) => e.end))
    return s.filter((e) => edge - e.end < (edge - start) * 0.2).length >= s.length * 0.6
  }
  const starts = [Math.min(...rows.slice(from, to + 1).flatMap((r) => r.items.map((i) => i.x))), x]
  const narrow = Math.min(...typical) >= 14 && Math.min(inside[0].length, inside[1].length) >= 6 && inside.every((s, i) => fills(s, starts[i]))
  const prose = Math.min(...typical) >= 20 || narrow
  const sidebar = Math.max(...typical) >= 25 && shared < 0.6
  if (!prose && !sidebar) return null

  // Lines above the point where the right column starts belong to the page, not to a column.
  const start = l[0].row < r[0].row ? r[0].row : from
  return { from: start, to, x, score: inside[0].length + inside[1].length }
}

/**
 * @param {Array} items positioned text (and table placeholders)
 * @param {number} body usual text size
 * @param {number} slack how far apart two baselines can be and still count as the same line
 * @returns {Array<{items: Array, frame: {left: number, right: number}}>} blocks in reading order
 */
export function readingOrder(items, body, slack, frame = extent(items), depth = 0) {
  if (!items.length) return []
  const rows = toRows(items)
  const cut = depth < 5 && items.length >= 6 ? findGutter(rows, body, slack) : null
  if (!cut) return [{ items, frame }]
  const pick = (a, b) => rows.slice(a, b).flatMap((r) => r.items)
  const band = pick(cut.from, cut.to + 1)
  const left = band.filter((it) => it.x < cut.x)
  const right = band.filter((it) => it.x >= cut.x)
  const next = (part, f) => (part.length ? readingOrder(part, body, slack, f ?? extent(part), depth + 1) : [])
  return [...next(pick(0, cut.from), frame), ...next(left), ...next(right), ...next(pick(cut.to + 1), frame)]
}
