// Exports editor content (Tiptap JSON) to Word, Markdown, HTML and plain text.

function hex(color) {
  if (!color) return undefined
  const c = String(color).trim()
  let m = /^#([0-9a-f]{3})$/i.exec(c)
  if (m) return m[1].split('').map((x) => x + x).join('').toUpperCase()
  m = /^#([0-9a-f]{6})/i.exec(c)
  if (m) return m[1].toUpperCase()
  m = /^rgba?\(\s*(\d+)[,\s]+(\d+)[,\s]+(\d+)/i.exec(c)
  if (m) return [m[1], m[2], m[3]].map((n) => Number(n).toString(16).padStart(2, '0')).join('').toUpperCase()
  const named = { red: 'FF0000', blue: '0000FF', green: '008000', yellow: 'FFFF00', black: '000000', white: 'FFFFFF', gray: '808080', orange: 'FFA500', purple: '800080' }
  return named[c.toLowerCase()]
}

function halfPoints(size) {
  if (!size) return undefined
  const m = /^([\d.]+)\s*(px|pt)?$/.exec(String(size).trim())
  if (!m) return undefined
  const pt = m[2] === 'pt' ? Number(m[1]) : Number(m[1]) * 0.75
  return Math.round(pt * 2)
}

async function imageInfo(src) {
  const res = await fetch(src)
  const blob = await res.blob()
  const bitmap = await createImageBitmap(blob)
  const { width, height } = bitmap
  let type = (blob.type.split('/')[1] || '').replace('jpeg', 'jpg')
  let data
  if (['png', 'jpg', 'gif', 'bmp'].includes(type)) {
    data = new Uint8Array(await blob.arrayBuffer())
  } else {
    const c = document.createElement('canvas')
    c.width = width
    c.height = height
    c.getContext('2d').drawImage(bitmap, 0, 0)
    const png = await new Promise((r) => c.toBlob(r, 'image/png'))
    data = new Uint8Array(await png.arrayBuffer())
    type = 'png'
  }
  bitmap.close?.()
  const scale = Math.min(1, 620 / width, 840 / height)
  return { data, type, width: Math.round(width * scale), height: Math.round(height * scale) }
}

/** Control characters (some PDFs contain them) make Word refuse the file. */
// eslint-disable-next-line no-control-regex
const xmlSafe = (s) => String(s).replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\uFFFE\uFFFF]/g, '')

function walk(node, fn) {
  fn(node)
  for (const c of node.content || []) walk(c, fn)
}

export async function toDocx(json, { title = 'Document' } = {}) {
  const d = await import('docx')
  const {
    Document, Packer, Paragraph, TextRun, HeadingLevel, AlignmentType, Table, TableRow, TableCell,
    WidthType, ExternalHyperlink, ImageRun, BorderStyle, ShadingType, LevelFormat, PageOrientation,
  } = d

  const images = new Map()
  const srcs = []
  walk(json, (n) => n.type === 'image' && n.attrs?.src && srcs.push(n.attrs.src))
  await Promise.all(
    [...new Set(srcs)].map(async (src) => {
      try {
        images.set(src, await imageInfo(src))
      } catch {
        /* unreachable image: skipped */
      }
    }),
  )

  const HEADING = { 1: HeadingLevel.HEADING_1, 2: HeadingLevel.HEADING_2, 3: HeadingLevel.HEADING_3, 4: HeadingLevel.HEADING_4, 5: HeadingLevel.HEADING_5, 6: HeadingLevel.HEADING_6 }
  const ALIGN = { left: AlignmentType.LEFT, center: AlignmentType.CENTER, right: AlignmentType.RIGHT, justify: AlignmentType.JUSTIFIED }
  let instance = 0
  const starts = new Set([1])
  walk(json, (n) => n.type === 'orderedList' && starts.add(n.attrs?.start || 1))

  const runProps = (marks = []) => {
    const p = {}
    for (const m of marks) {
      if (m.type === 'bold') p.bold = true
      else if (m.type === 'italic') p.italics = true
      else if (m.type === 'underline') p.underline = {}
      else if (m.type === 'strike') p.strike = true
      else if (m.type === 'code') p.font = 'Consolas'
      else if (m.type === 'highlight') {
        const fill = hex(m.attrs?.color)
        if (fill) p.shading = { type: ShadingType.CLEAR, color: 'auto', fill }
        else p.highlight = 'yellow'
      } else if (m.type === 'textStyle') {
        const a = m.attrs || {}
        if (a.color) p.color = hex(a.color)
        if (a.fontFamily) p.font = a.fontFamily.split(',')[0].replace(/["']/g, '').trim()
        if (a.fontSize) p.size = halfPoints(a.fontSize)
        if (a.backgroundColor && hex(a.backgroundColor))
          p.shading = { type: ShadingType.CLEAR, color: 'auto', fill: hex(a.backgroundColor) }
      }
    }
    return p
  }

  const inlines = (content = [], extra = {}) => {
    const out = []
    for (const n of content) {
      if (n.type === 'text') {
        const props = { ...extra, ...runProps(n.marks) }
        const link = n.marks?.find((m) => m.type === 'link')
        if (link?.attrs?.href)
          out.push(new ExternalHyperlink({ link: link.attrs.href, children: [new TextRun({ text: xmlSafe(n.text), ...props, style: 'Hyperlink' })] }))
        else out.push(new TextRun({ text: xmlSafe(n.text), ...props }))
      } else if (n.type === 'hardBreak') out.push(new TextRun({ text: '', break: 1 }))
      else if (n.type === 'image') {
        const img = images.get(n.attrs?.src)
        if (img) out.push(new ImageRun({ type: img.type, data: img.data, transformation: { width: img.width, height: img.height } }))
      }
    }
    return out
  }

  const align = (n) => ALIGN[n.attrs?.textAlign] || undefined

  const blocks = (nodes = [], ctx = {}) => {
    const out = []
    for (const n of nodes) {
      switch (n.type) {
        case 'paragraph':
          out.push(new Paragraph({ alignment: align(n), children: inlines(n.content, ctx.run), ...(ctx.para || {}) }))
          break
        case 'heading':
          out.push(new Paragraph({ heading: HEADING[n.attrs?.level || 1], alignment: align(n), children: inlines(n.content, ctx.run), ...(ctx.para || {}) }))
          break
        case 'bulletList':
        case 'orderedList':
          out.push(...list(n, (ctx.level ?? -1) + 1, ctx.run))
          break
        case 'blockquote':
          out.push(
            ...blocks(n.content, {
              ...ctx,
              run: { ...(ctx.run || {}), italics: true },
              para: { indent: { left: 567 }, border: { left: { style: BorderStyle.SINGLE, size: 12, color: 'BFBFBF', space: 10 } } },
            }),
          )
          break
        case 'codeBlock': {
          const text = (n.content || []).map((t) => t.text || '').join('')
          out.push(
            new Paragraph({
              shading: { type: ShadingType.CLEAR, color: 'auto', fill: 'F3F3F3' },
              children: text.split('\n').map((line, i) => new TextRun({ text: xmlSafe(line), font: 'Consolas', size: 20, break: i ? 1 : 0 })),
            }),
          )
          break
        }
        case 'horizontalRule':
          out.push(new Paragraph({ border: { bottom: { style: BorderStyle.SINGLE, size: 6, color: 'A6A6A6', space: 1 } }, children: [] }))
          break
        case 'image': {
          const img = images.get(n.attrs?.src)
          if (img) out.push(new Paragraph({ children: [new ImageRun({ type: img.type, data: img.data, transformation: { width: img.width, height: img.height } })] }))
          break
        }
        case 'table':
          out.push(table(n))
          out.push(new Paragraph({ children: [] }))
          break
        default:
          if (n.content) out.push(...blocks(n.content, ctx))
      }
    }
    return out
  }

  const list = (node, level, run) => {
    const ordered = node.type === 'orderedList'
    const inst = ordered ? ++instance : 0
    const out = []
    for (const item of node.content || []) {
      let first = true
      for (const child of item.content || []) {
        if (child.type === 'bulletList' || child.type === 'orderedList') {
          out.push(...list(child, Math.min(8, level + 1), run))
          continue
        }
        if (child.type === 'paragraph' || child.type === 'heading') {
          out.push(
            new Paragraph({
              alignment: align(child),
              children: inlines(child.content, run),
              ...(first
                ? { numbering: { reference: ordered ? `pl-numbers-${node.attrs?.start || 1}` : 'pl-bullets', level: Math.min(8, level), ...(ordered ? { instance: inst } : {}) } }
                : { indent: { left: 720 * (level + 1) } }),
            }),
          )
          first = false
        } else out.push(...blocks([child], { level, run }))
      }
    }
    return out
  }

  const table = (node) => {
    const rows = (node.content || []).map(
      (row) =>
        new TableRow({
          children: (row.content || []).map((cell) => {
            const kids = blocks(cell.content, cell.type === 'tableHeader' ? { run: { bold: true } } : {})
            return new TableCell({
              columnSpan: cell.attrs?.colspan > 1 ? cell.attrs.colspan : undefined,
              rowSpan: cell.attrs?.rowspan > 1 ? cell.attrs.rowspan : undefined,
              shading: cell.type === 'tableHeader' ? { type: ShadingType.CLEAR, color: 'auto', fill: 'F2F2F2' } : undefined,
              children: kids.length ? kids : [new Paragraph({ children: [] })],
            })
          }),
        }),
    )
    return new Table({ width: { size: 100, type: WidthType.PERCENTAGE }, rows })
  }

  const levels = (ordered, start = 1) =>
    Array.from({ length: 9 }, (_, l) => ({
      level: l,
      start: l ? 1 : start,
      format: ordered ? [LevelFormat.DECIMAL, LevelFormat.LOWER_LETTER, LevelFormat.LOWER_ROMAN][l % 3] : LevelFormat.BULLET,
      text: ordered ? `%${l + 1}.` : ['•', '◦', '▪'][l % 3],
      alignment: AlignmentType.LEFT,
      style: { paragraph: { indent: { left: 720 * (l + 1), hanging: 360 } } },
    }))

  // Wide tables get a landscape page, as wide as Word allows (22 in) if they need it.
  let columns = 0
  walk(json, (n) => {
    if (n.type === 'tableRow') columns = Math.max(columns, (n.content || []).reduce((sum, c) => sum + (c.attrs?.colspan || 1), 0))
  })
  const wide = columns > 8
  const margin = wide ? 1080 : 1440
  const page = {
    margin: { top: margin, right: margin, bottom: margin, left: margin },
    // docx swaps these two for landscape pages
    ...(wide && { size: { orientation: PageOrientation.LANDSCAPE, width: 12240, height: Math.min(31680, Math.max(15840, columns * 1100 + 2 * margin)) } }),
  }

  const children = blocks(json.content)
  const doc = new Document({
    title: xmlSafe(title),
    creator: 'Paperlift',
    styles: { default: { document: { run: { font: 'Calibri', size: 22 }, paragraph: { spacing: { after: 100, line: 276 } } } } },
    numbering: {
      config: [
        { reference: 'pl-bullets', levels: levels(false) },
        ...[...starts].map((start) => ({ reference: `pl-numbers-${start}`, levels: levels(true, start) })),
      ],
    },
    sections: [
      {
        properties: { page },
        children: children.length ? children : [new Paragraph({ children: [] })],
      },
    ],
  })
  return Packer.toBlob(doc)
}

// ---------- Markdown ----------
export function toMarkdown(json) {
  const inline = (content = []) =>
    content
      .map((n) => {
        if (n.type === 'hardBreak') return '  \n'
        if (n.type === 'image') return `![${n.attrs?.alt || ''}](${n.attrs?.src?.startsWith('data:') ? 'image' : n.attrs?.src})`
        if (n.type !== 'text') return ''
        let t = n.text.replace(/([*_`[\]\\])/g, '\\$1')
        const marks = (n.marks || []).map((m) => m.type)
        if (marks.includes('code')) t = '`' + n.text + '`'
        if (marks.includes('bold')) t = `**${t}**`
        if (marks.includes('italic')) t = `_${t}_`
        if (marks.includes('strike')) t = `~~${t}~~`
        const link = n.marks?.find((m) => m.type === 'link')
        if (link) t = `[${t}](${link.attrs.href})`
        return t
      })
      .join('')

  const block = (n, indent = '') => {
    switch (n.type) {
      case 'paragraph':
        return indent + inline(n.content)
      case 'heading':
        return `${'#'.repeat(n.attrs?.level || 1)} ${inline(n.content)}`
      case 'bulletList':
      case 'orderedList':
        return (n.content || [])
          .map((li, i) => {
            const bullet = n.type === 'orderedList' ? `${(n.attrs?.start || 1) + i}.` : '-'
            const parts = (li.content || []).map((c, j) =>
              j === 0 ? `${indent}${bullet} ${block(c).trim()}` : block(c, indent + '   '),
            )
            return parts.join('\n')
          })
          .join('\n')
      case 'blockquote':
        return (n.content || []).map((c) => '> ' + block(c)).join('\n>\n')
      case 'codeBlock':
        return '```\n' + (n.content || []).map((t) => t.text).join('') + '\n```'
      case 'horizontalRule':
        return '---'
      case 'image':
        return inline([n])
      case 'table': {
        const rows = (n.content || []).map((r) => (r.content || []).map((c) => (c.content || []).map((p) => inline(p.content)).join(' ').replace(/\|/g, '\\|')))
        if (!rows.length) return ''
        const w = Math.max(...rows.map((r) => r.length))
        const fmt = (r) => `| ${Array.from({ length: w }, (_, i) => r[i] || '').join(' | ')} |`
        return [fmt(rows[0]), `| ${Array(w).fill('---').join(' | ')} |`, ...rows.slice(1).map(fmt)].join('\n')
      }
      default:
        return (n.content || []).map((c) => block(c, indent)).join('\n\n')
    }
  }
  return (json.content || []).map((n) => block(n)).join('\n\n').trim() + '\n'
}

export function toHtmlFile(html, title) {
  const esc = String(title).replace(/&/g, '&amp;').replace(/</g, '&lt;')
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc}</title>
<style>body{font:16px/1.6 Calibri,Carlito,"Segoe UI",system-ui,sans-serif;max-width:760px;margin:48px auto;padding:0 24px;color:#1f1d1a}
table{border-collapse:collapse;width:100%}td,th{border:1px solid #bbb;padding:6px 8px;vertical-align:top}th{background:#f2f2f2}
img{max-width:100%;height:auto}blockquote{border-left:3px solid #ccc;margin-left:0;padding-left:16px;color:#555}mark{background:#fff3a3}</style>
</head><body>
${html}
</body></html>`
}
