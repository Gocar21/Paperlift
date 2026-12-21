import { useEffect, useMemo, useRef, useState } from 'react'
import { EditorContent, useEditor, useEditorState } from '@tiptap/react'
import {
  AlignCenter, AlignJustify, AlignLeft, AlignRight, Bold, ChevronDown, Download, FileDown, FilePlus2, FolderOpen,
  Highlighter, Image as ImageIcon, Italic, Link as LinkIcon, List, ListOrdered, Minus, Printer, Quote, Redo2,
  RemoveFormatting, Strikethrough, Table as TableIcon, Underline as UnderlineIcon, Undo2, Eraser, Baseline,
} from 'lucide-react'
import { buildExtensions } from '../lib/extensions.js'
import { download, safeFileName } from '../lib/files.js'
import { MenuButton } from './ui.jsx'

const FONTS = [
  ['', 'Default (Calibri)'],
  ['Arial, Helvetica, sans-serif', 'Arial'],
  ['Georgia, serif', 'Georgia'],
  ['"Times New Roman", Times, serif', 'Times New Roman'],
  ['Verdana, sans-serif', 'Verdana'],
  ['"Courier New", monospace', 'Courier New'],
]
const SIZES = ['10', '11', '12', '14', '16', '18', '20', '24', '28', '36']
const TEXT_COLORS = ['#1f1d1a', '#5f5a52', '#b42318', '#c2410c', '#a16207', '#15803d', '#1d4ed8', '#7e22ce']
const MARK_COLORS = ['#fff3a3', '#fde2c8', '#d8f3dc', '#d6e4ff', '#f6d5f7']

function ToolButton({ label, shortcut, active, disabled, onClick, children }) {
  return (
    <button
      type="button"
      className={`tool ${active ? 'is-active' : ''}`}
      aria-label={label}
      aria-pressed={active === undefined ? undefined : !!active}
      title={shortcut ? `${label} (${shortcut})` : label}
      disabled={disabled}
      onMouseDown={(e) => e.preventDefault()}
      onClick={onClick}
    >
      {children}
    </button>
  )
}

function ColorPop({ label, icon, colors, onPick, onClear, clearLabel }) {
  const [open, setOpen] = useState(false)
  const ref = useRef(null)
  useEffect(() => {
    if (!open) return
    const close = (e) => !ref.current?.contains(e.target) && setOpen(false)
    const key = (e) => e.key === 'Escape' && setOpen(false)
    document.addEventListener('pointerdown', close)
    document.addEventListener('keydown', key)
    return () => {
      document.removeEventListener('pointerdown', close)
      document.removeEventListener('keydown', key)
    }
  }, [open])
  return (
    <div className="menu-wrap" ref={ref}>
      <button
        type="button"
        className="tool tool-wide"
        aria-label={label}
        title={label}
        aria-expanded={open}
        onMouseDown={(e) => e.preventDefault()}
        onClick={() => setOpen((o) => !o)}
      >
        {icon}
        <ChevronDown size={12} />
      </button>
      {open && (
        <div className="menu menu-start swatches" role="group" aria-label={label}>
          {colors.map((c) => (
            <button
              key={c}
              type="button"
              className="swatch"
              style={{ background: c }}
              aria-label={c}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => {
                onPick(c)
                setOpen(false)
              }}
            />
          ))}
          <button
            type="button"
            className="swatch-clear"
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => {
              onClear()
              setOpen(false)
            }}
          >
            {clearLabel}
          </button>
        </div>
      )}
    </div>
  )
}

function Toolbar({ editor, onLink, onImage }) {
  const s = useEditorState({
    editor,
    selector: ({ editor: e }) => {
      if (!e) return {}
      const ts = e.getAttributes('textStyle')
      return {
        canUndo: e.can().undo(),
        canRedo: e.can().redo(),
        block: e.isActive('heading', { level: 1 })
          ? 'h1'
          : e.isActive('heading', { level: 2 })
            ? 'h2'
            : e.isActive('heading', { level: 3 })
              ? 'h3'
              : 'p',
        bold: e.isActive('bold'),
        italic: e.isActive('italic'),
        underline: e.isActive('underline'),
        strike: e.isActive('strike'),
        highlight: e.isActive('highlight'),
        link: e.isActive('link'),
        bullet: e.isActive('bulletList'),
        ordered: e.isActive('orderedList'),
        quote: e.isActive('blockquote'),
        table: e.isActive('table'),
        align: ['center', 'right', 'justify'].find((a) => e.isActive({ textAlign: a })) || 'left',
        font: ts.fontFamily || '',
        size: ts.fontSize ? String(Math.round(parseFloat(ts.fontSize) * 0.75)) : '',
      }
    },
  })
  if (!editor) return null
  const c = () => editor.chain().focus()
  return (
    <div className="toolbar-wrap">
      <div className="toolbar" role="toolbar" aria-label="Formatting">
        <div className="tool-group">
          <ToolButton label="Undo" shortcut="Ctrl+Z" disabled={!s.canUndo} onClick={() => c().undo().run()}>
            <Undo2 size={17} />
          </ToolButton>
          <ToolButton label="Redo" shortcut="Ctrl+Y" disabled={!s.canRedo} onClick={() => c().redo().run()}>
            <Redo2 size={17} />
          </ToolButton>
        </div>
        <div className="tool-group">
          <select
            className="tool-select"
            aria-label="Text style"
            value={s.block}
            onChange={(e) => {
              const v = e.target.value
              if (v === 'p') c().setParagraph().run()
              else c().setHeading({ level: Number(v[1]) }).run()
            }}
          >
            <option value="p">Normal text</option>
            <option value="h1">Heading 1</option>
            <option value="h2">Heading 2</option>
            <option value="h3">Heading 3</option>
          </select>
          <select
            className="tool-select tool-select-font"
            aria-label="Font"
            value={FONTS.some(([v]) => v === s.font) ? s.font : ''}
            onChange={(e) => (e.target.value ? c().setFontFamily(e.target.value).run() : c().unsetFontFamily().run())}
          >
            {FONTS.map(([v, l]) => (
              <option key={l} value={v}>
                {l}
              </option>
            ))}
          </select>
          <select
            className="tool-select tool-select-size"
            aria-label="Font size (points)"
            value={SIZES.includes(s.size) ? s.size : ''}
            onChange={(e) =>
              e.target.value ? c().setFontSize(`${Math.round(Number(e.target.value) / 0.75 * 100) / 100}px`).run() : c().unsetFontSize().run()
            }
          >
            <option value="">Size</option>
            {SIZES.map((z) => (
              <option key={z} value={z}>
                {z}
              </option>
            ))}
          </select>
        </div>
        <div className="tool-group">
          <ToolButton label="Bold" shortcut="Ctrl+B" active={s.bold} onClick={() => c().toggleBold().run()}>
            <Bold size={17} />
          </ToolButton>
          <ToolButton label="Italic" shortcut="Ctrl+I" active={s.italic} onClick={() => c().toggleItalic().run()}>
            <Italic size={17} />
          </ToolButton>
          <ToolButton label="Underline" shortcut="Ctrl+U" active={s.underline} onClick={() => c().toggleUnderline().run()}>
            <UnderlineIcon size={17} />
          </ToolButton>
          <ToolButton label="Strikethrough" active={s.strike} onClick={() => c().toggleStrike().run()}>
            <Strikethrough size={17} />
          </ToolButton>
          <ColorPop
            label="Text color"
            icon={<Baseline size={17} />}
            colors={TEXT_COLORS}
            onPick={(col) => c().setColor(col).run()}
            onClear={() => c().unsetColor().run()}
            clearLabel="Default color"
          />
          <ColorPop
            label="Highlight"
            icon={<Highlighter size={17} />}
            colors={MARK_COLORS}
            onPick={(col) => c().setHighlight({ color: col }).run()}
            onClear={() => c().unsetHighlight().run()}
            clearLabel="No highlight"
          />
        </div>
        <div className="tool-group">
          {[
            ['left', 'Align left', AlignLeft],
            ['center', 'Center', AlignCenter],
            ['right', 'Align right', AlignRight],
            ['justify', 'Justify', AlignJustify],
          ].map(([a, l, Icon]) => (
            <ToolButton key={a} label={l} active={s.align === a} onClick={() => c().setTextAlign(a).run()}>
              <Icon size={17} />
            </ToolButton>
          ))}
        </div>
        <div className="tool-group">
          <ToolButton label="Bulleted list" active={s.bullet} onClick={() => c().toggleBulletList().run()}>
            <List size={17} />
          </ToolButton>
          <ToolButton label="Numbered list" active={s.ordered} onClick={() => c().toggleOrderedList().run()}>
            <ListOrdered size={17} />
          </ToolButton>
          <ToolButton label="Quote" active={s.quote} onClick={() => c().toggleBlockquote().run()}>
            <Quote size={17} />
          </ToolButton>
        </div>
        <div className="tool-group">
          <ToolButton label="Link" shortcut="Ctrl+K" active={s.link} onClick={onLink}>
            <LinkIcon size={17} />
          </ToolButton>
          <ToolButton label="Insert image" onClick={onImage}>
            <ImageIcon size={17} />
          </ToolButton>
          <ToolButton label="Insert table" onClick={() => c().insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run()}>
            <TableIcon size={17} />
          </ToolButton>
          <ToolButton label="Horizontal line" onClick={() => c().setHorizontalRule().run()}>
            <Minus size={17} />
          </ToolButton>
          <ToolButton label="Clear formatting" onClick={() => c().unsetAllMarks().clearNodes().run()}>
            <RemoveFormatting size={17} />
          </ToolButton>
        </div>
      </div>
      {s.table && (
        <div className="toolbar toolbar-sub" role="toolbar" aria-label="Table">
          <span className="subtle small">Table</span>
          <button type="button" className="chip" onMouseDown={(e) => e.preventDefault()} onClick={() => c().addRowAfter().run()}>
            + Row
          </button>
          <button type="button" className="chip" onMouseDown={(e) => e.preventDefault()} onClick={() => c().addColumnAfter().run()}>
            + Column
          </button>
          <button type="button" className="chip" onMouseDown={(e) => e.preventDefault()} onClick={() => c().deleteRow().run()}>
            Delete row
          </button>
          <button type="button" className="chip" onMouseDown={(e) => e.preventDefault()} onClick={() => c().deleteColumn().run()}>
            Delete column
          </button>
          <button type="button" className="chip chip-danger" onMouseDown={(e) => e.preventDefault()} onClick={() => c().deleteTable().run()}>
            Delete table
          </button>
        </div>
      )}
    </div>
  )
}

function countHighlights(json) {
  let n = 0
  const walk = (node) => {
    if (node.marks?.some((m) => m.type === 'highlight')) n++
    node.content?.forEach(walk)
  }
  walk(json)
  return n
}

export default function EditorView({ doc, setDoc, apiRef, onOpen, showToast, runTask, active, draftKey }) {
  const [title, setTitle] = useState(doc.title)
  const [saveState, setSaveState] = useState(doc.savedAt ? 'saved' : 'idle')
  const [linkOpen, setLinkOpen] = useState(false)
  const [linkUrl, setLinkUrl] = useState('')
  const [highlights, setHighlights] = useState(0)
  const imageInput = useRef(null)
  const saveTimer = useRef(null)
  const titleRef = useRef(title)
  titleRef.current = title
  const editorRef = useRef(null)

  const extensions = useMemo(() => buildExtensions(), [])
  const editor = useEditor({
    extensions,
    content: doc.html || '',
    shouldRerenderOnTransaction: false,
    editorProps: {
      attributes: { class: 'doc-content', 'aria-label': 'Document', spellcheck: 'true' },
      handleKeyDown: (_view, e) => {
        if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
          e.preventDefault()
          openLink()
          return true
        }
        return false
      },
    },
    onUpdate: ({ editor: e }) => scheduleSave(e),
  })

  editorRef.current = editor

  // Load new content when a file is converted.
  const lastVersion = useRef(doc.version)
  useEffect(() => {
    if (!editor || lastVersion.current === doc.version) return
    lastVersion.current = doc.version
    editor.commands.setContent(doc.html || '', { emitUpdate: false })
    setTitle(doc.title)
    setHighlights(countHighlights(editor.getJSON()))
    scheduleSave(editor)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [doc.version, editor])

  useEffect(() => {
    if (editor) setHighlights(countHighlights(editor.getJSON()))
  }, [editor])

  useEffect(() => {
    apiRef.current = {
      snapshot: () => (editor ? { title: titleRef.current, html: editor.getHTML(), text: editor.getText() } : null),
    }
  }, [editor, apiRef])

  // Closing the tab right after typing must not lose the last words.
  const unsaved = useRef(null)
  useEffect(() => {
    const flush = () => unsaved.current?.()
    const onHide = () => document.visibilityState === 'hidden' && flush()
    window.addEventListener('pagehide', flush)
    document.addEventListener('visibilitychange', onHide)
    return () => {
      window.removeEventListener('pagehide', flush)
      document.removeEventListener('visibilitychange', onHide)
    }
  }, [])

  function scheduleSave(e) {
    setSaveState('saving')
    clearTimeout(saveTimer.current)
    const save = () => {
      clearTimeout(saveTimer.current)
      unsaved.current = null
      try {
        localStorage.setItem(draftKey, JSON.stringify({ title: titleRef.current, html: e.getHTML(), savedAt: Date.now() }))
        setSaveState('saved')
      } catch {
        setSaveState('toolarge')
      }
      setHighlights(countHighlights(e.getJSON()))
    }
    unsaved.current = save
    saveTimer.current = setTimeout(save, 600)
  }

  useEffect(() => {
    if (editor) scheduleSave(editor)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [title])

  // Ctrl+S downloads Word while the editor is open
  useEffect(() => {
    if (!active) return
    const onKey = (e) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
        e.preventDefault()
        exportDocx()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  })

  function openLink() {
    const ed = editorRef.current
    if (!ed) return
    setLinkUrl(ed.getAttributes('link').href || '')
    setLinkOpen(true)
  }

  function applyLink(e) {
    e.preventDefault()
    const url = linkUrl.trim()
    const chain = editor.chain().focus().extendMarkRange('link')
    const href = /^(https?:|mailto:|tel:|#|\/)/i.test(url) ? url : /^[^\s/@]+@[^\s/@]+$/.test(url) ? `mailto:${url}` : `https://${url}`
    if (!url) chain.unsetLink().run()
    // nothing selected: put the address itself in the text
    else if (editor.state.selection.empty && !editor.isActive('link'))
      chain.insertContent({ type: 'text', text: url, marks: [{ type: 'link', attrs: { href } }] }).run()
    else chain.setLink({ href }).run()
    setLinkOpen(false)
  }

  const fileName = () => safeFileName(title || 'document')

  async function exportDocx() {
    if (!editor) return
    const ok = await runTask(
      'Saving as Word',
      async () => {
        const { toDocx } = await import('../lib/exportDoc.js')
        const blob = await toDocx(editor.getJSON(), { title })
        download(blob, `${fileName()}.docx`)
        return true
      },
      { cancellable: false },
    )
    if (ok) showToast(`Saved “${fileName()}.docx” to your downloads.`, { tone: 'success' })
  }

  async function exportOther(kind) {
    const { toMarkdown, toHtmlFile } = await import('../lib/exportDoc.js')
    if (kind === 'md') download(new Blob([toMarkdown(editor.getJSON())], { type: 'text/markdown' }), `${fileName()}.md`)
    if (kind === 'txt') download(new Blob([editor.getText({ blockSeparator: '\n\n' })], { type: 'text/plain' }), `${fileName()}.txt`)
    if (kind === 'html') download(new Blob([toHtmlFile(editor.getHTML(), title)], { type: 'text/html' }), `${fileName()}.html`)
    showToast('Saved to your downloads.', { tone: 'success' })
  }

  function newDoc() {
    const prev = { title, html: editor.getHTML() }
    setDoc({ title: 'Untitled document', html: '', version: Date.now() })
    showToast('Started a new document.', {
      action: { label: 'Undo', run: () => setDoc({ ...prev, version: Date.now() }) },
    })
  }

  function insertImage(file) {
    if (!file) return
    if (!file.type.startsWith('image/')) {
      showToast('Choose an image file (PNG, JPG, GIF or WebP).', { tone: 'error' })
      return
    }
    const reader = new FileReader()
    reader.onload = () => editor.chain().focus().setImage({ src: reader.result, alt: file.name }).run()
    reader.readAsDataURL(file)
  }

  const words = useEditorState({
    editor,
    selector: ({ editor: e }) => (e ? e.storage.characterCount.words() : 0),
  })

  return (
    <div className="editor-view">
      <div className="editor-head">
        <div className="title-row">
          <label className="sr-only" htmlFor="doc-title">
            Document title
          </label>
          <input
            id="doc-title"
            className="title-input"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            onBlur={() => !title.trim() && setTitle('Untitled document')}
            spellCheck="false"
          />
          <span className="save-state subtle small" aria-live="polite">
            {saveState === 'saving' && 'Saving…'}
            {saveState === 'saved' && (
              <>
                Saved<span className="hide-sm"> in this browser</span>
              </>
            )}
            {saveState === 'toolarge' && (
              <>
                Not autosaved<span className="hide-sm">: too large, download it to keep it</span>
              </>
            )}
          </span>
        </div>
        <div className="head-actions">
          <button className="btn btn-ghost" onClick={onOpen}>
            <FolderOpen size={16} />
            <span className="hide-sm">Open…</span>
          </button>
          <button className="btn btn-ghost" onClick={newDoc} aria-label="New document">
            <FilePlus2 size={16} />
            <span className="hide-sm">New</span>
          </button>
          <div className="split">
            <button className="btn btn-primary" onClick={exportDocx} title="Download as Word (Ctrl+S)">
              <FileDown size={16} />
              Download .docx
            </button>
            <MenuButton
              className="btn btn-primary split-toggle"
              label={<span className="sr-only">More formats</span>}
              icon={<ChevronDown size={16} />}
              items={[
                { label: 'PDF', hint: 'Opens print: choose “Save as PDF”', icon: <Printer size={16} />, onSelect: () => window.print() },
                { label: 'Web page (.html)', icon: <Download size={16} />, onSelect: () => exportOther('html') },
                { label: 'Markdown (.md)', icon: <Download size={16} />, onSelect: () => exportOther('md') },
                { label: 'Plain text (.txt)', icon: <Download size={16} />, onSelect: () => exportOther('txt') },
              ]}
            />
          </div>
        </div>
      </div>

      <Toolbar editor={editor} onLink={openLink} onImage={() => imageInput.current?.click()} />

      {highlights > 0 && (
        <div className="notice notice-warn" role="status">
          <Highlighter size={16} aria-hidden="true" />
          <span>
            {highlights} highlighted passage{highlights === 1 ? '' : 's'}. Check words the scanner wasn’t sure about.
          </span>
          <button
            className="btn btn-sm"
            onClick={() => {
              editor.chain().focus().selectAll().unsetHighlight().setTextSelection(1).run()
              setHighlights(0)
            }}
          >
            <Eraser size={14} />
            Remove all highlights
          </button>
        </div>
      )}

      {linkOpen && (
        <form className="link-bar" onSubmit={applyLink}>
          <label htmlFor="link-url">Link address</label>
          <input
            id="link-url"
            type="text"
            inputMode="url"
            autoFocus
            placeholder="https://example.com…"
            value={linkUrl}
            onChange={(e) => setLinkUrl(e.target.value)}
            onKeyDown={(e) => e.key === 'Escape' && setLinkOpen(false)}
            spellCheck="false"
          />
          <button className="btn btn-primary btn-sm" type="submit">
            {linkUrl.trim() ? 'Apply link' : 'Remove link'}
          </button>
          <button className="btn btn-sm" type="button" onClick={() => setLinkOpen(false)}>
            Cancel
          </button>
        </form>
      )}

      <div className="paper-scroll">
        <div className="paper">
          <EditorContent editor={editor} />
        </div>
      </div>

      <footer className="status-bar">
        <span className="tabular">
          {words.toLocaleString()} word{words === 1 ? '' : 's'}
        </span>
        <span className="subtle">Ctrl+S downloads .docx</span>
      </footer>

      <input
        ref={imageInput}
        type="file"
        accept="image/*"
        hidden
        onChange={(e) => {
          insertImage(e.target.files?.[0])
          e.target.value = ''
        }}
      />
    </div>
  )
}
