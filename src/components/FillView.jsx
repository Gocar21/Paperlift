import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  Calendar, Check, FileDown, FilePen, GripVertical, MousePointer2, PenLine, Sparkles, Trash2, Type, Upload, UserRound,
  X, ZoomIn, ZoomOut, Minus, Plus, Eraser,
} from 'lucide-react'
import SignatureDialog from './SignatureDialog.jsx'
import { newId } from '../lib/fields.js'
import { profileIsEmpty, todayString, valueForLabel } from '../lib/profile.js'
import { download, safeFileName } from '../lib/files.js'

const TOOLS = [
  { id: 'select', label: 'Select and type', icon: MousePointer2, key: 'V' },
  { id: 'text', label: 'Add text', icon: Type, key: 'T' },
  { id: 'check', label: 'Add checkmark', icon: Check, key: 'C' },
  { id: 'cross', label: 'Add cross', icon: X, key: 'X' },
  { id: 'date', label: 'Add today’s date', icon: Calendar, key: 'D' },
  { id: 'signature', label: 'Add signature', icon: PenLine, key: 'S' },
]

function FieldBox({ f, page, selected, onSelect, onChange, onRemove, onSign, autoFocus }) {
  const ref = useRef(null)
  const inputRef = useRef(null)
  useEffect(() => {
    if (autoFocus) inputRef.current?.focus()
  }, [autoFocus])

  const style = {
    left: `${(f.x / page.width) * 100}%`,
    top: `${(f.y / page.height) * 100}%`,
    width: `${(f.w / page.width) * 100}%`,
    height: `${(f.h / page.height) * 100}%`,
    '--fs': f.fontSize ? f.fontSize / page.width : 0.018,
  }

  const drag = (mode) => (e) => {
    e.preventDefault()
    e.stopPropagation()
    onSelect(f.id)
    const pageEl = ref.current.closest('.fill-page')
    const rect = pageEl.getBoundingClientRect()
    const k = page.width / rect.width
    const start = { x: e.clientX, y: e.clientY, fx: f.x, fy: f.y, fw: f.w, fh: f.h }
    const target = e.currentTarget
    target.setPointerCapture(e.pointerId)
    const move = (ev) => {
      const dx = (ev.clientX - start.x) * k
      const dy = (ev.clientY - start.y) * k
      if (mode === 'move')
        onChange(f.id, {
          x: Math.max(0, Math.min(page.width - start.fw, start.fx + dx)),
          y: Math.max(0, Math.min(page.height - start.fh, start.fy + dy)),
        })
      else onChange(f.id, { w: Math.max(8, Math.min(page.width - start.fx, start.fw + dx)), h: Math.max(8, Math.min(page.height - start.fy, start.fh + dy)) })
    }
    const up = () => {
      target.removeEventListener('pointermove', move)
      target.removeEventListener('pointerup', up)
      target.removeEventListener('pointercancel', up)
    }
    target.addEventListener('pointermove', move)
    target.addEventListener('pointerup', up)
    target.addEventListener('pointercancel', up)
  }

  const nudge = (mode) => (e) => {
    const step = e.shiftKey ? 10 : 1
    const d = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] }[e.key]
    if (!d) {
      if (e.key === 'Delete' || e.key === 'Backspace') {
        e.preventDefault()
        onRemove(f.id)
      }
      return
    }
    e.preventDefault()
    if (mode === 'move') onChange(f.id, { x: Math.max(0, f.x + d[0]), y: Math.max(0, f.y + d[1]) })
    else onChange(f.id, { w: Math.max(8, f.w + d[0]), h: Math.max(8, f.h + d[1]) })
  }

  const label = f.label || (f.type === 'check' ? 'Checkbox' : f.type === 'signature' ? 'Signature' : 'Text field')
  const filled = f.type === 'check' ? !!f.value : !!String(f.value || '').trim()
  const multi = f.type === 'text' && (f.multiline || f.h > (f.fontSize || 11) * 2.4)

  let control
  if (f.type === 'check') {
    control = (
      <button
        ref={inputRef}
        type="button"
        role="checkbox"
        aria-checked={!!f.value}
        aria-label={label}
        className="fb-check"
        disabled={f.readOnly}
        onFocus={() => onSelect(f.id)}
        onClick={() => onChange(f.id, { value: f.value ? '' : f.source === 'manual-x' ? 'x' : '1' })}
      >
        {f.value === 'x' ? <X strokeWidth={3} /> : f.value ? <Check strokeWidth={3} /> : null}
      </button>
    )
  } else if (f.type === 'signature') {
    control = f.value ? (
      <button ref={inputRef} type="button" className="fb-sig has-sig" aria-label={`${label}: signed. Change signature`} onFocus={() => onSelect(f.id)} onClick={() => onSign(f.id)}>
        <img src={f.value} alt="" draggable={false} />
      </button>
    ) : (
      <button ref={inputRef} type="button" className="fb-sig" aria-label={`${label}: add signature`} onFocus={() => onSelect(f.id)} onClick={() => onSign(f.id)}>
        <PenLine size={14} aria-hidden="true" />
        <span>Sign</span>
      </button>
    )
  } else if (f.type === 'choice') {
    control = (
      <select ref={inputRef} aria-label={label} value={f.value} onFocus={() => onSelect(f.id)} onChange={(e) => onChange(f.id, { value: e.target.value })} disabled={f.readOnly}>
        <option value="" />
        {f.options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
    )
  } else if (multi) {
    control = (
      <textarea
        ref={inputRef}
        aria-label={label}
        value={f.value}
        maxLength={f.maxLen}
        readOnly={f.readOnly}
        onFocus={() => onSelect(f.id)}
        onChange={(e) => onChange(f.id, { value: e.target.value })}
      />
    )
  } else {
    control = (
      <input
        ref={inputRef}
        aria-label={label}
        value={f.value}
        maxLength={f.maxLen}
        readOnly={f.readOnly}
        autoComplete="off"
        onFocus={() => onSelect(f.id)}
        onChange={(e) => onChange(f.id, { value: e.target.value })}
      />
    )
  }

  const movable = f.source !== 'form'
  return (
    <div
      ref={ref}
      className={`fb fb-${f.type} ${selected ? 'is-selected' : ''} ${filled ? 'is-filled' : ''}`}
      style={style}
      data-field={f.id}
      onPointerDown={(e) => e.stopPropagation()}
    >
      {control}
      {selected && movable && (
        <>
          <div className="fb-bar" role="group" aria-label={`${label} controls`}>
            <button type="button" className="fb-grip" aria-label="Move field (drag, or use arrow keys)" title="Drag to move" onPointerDown={drag('move')} onKeyDown={nudge('move')}>
              <GripVertical size={14} />
            </button>
            {f.type === 'text' && (
              <>
                <button type="button" aria-label="Smaller text" title="Smaller text" onClick={() => onChange(f.id, { fontSize: Math.max(5, (f.fontSize || 11) - 1) })}>
                  <Minus size={13} />
                </button>
                <span className="fb-size tabular" aria-label="Text size">{Math.round(f.fontSize || 11)}</span>
                <button type="button" aria-label="Larger text" title="Larger text" onClick={() => onChange(f.id, { fontSize: Math.min(40, (f.fontSize || 11) + 1) })}>
                  <Plus size={13} />
                </button>
              </>
            )}
            <button type="button" aria-label="Delete field" title="Delete field" onClick={() => onRemove(f.id)}>
              <Trash2 size={13} />
            </button>
          </div>
          {f.type !== 'check' && <button type="button" className="fb-resize" aria-label="Resize field (drag, or use arrow keys)" onPointerDown={drag('resize')} onKeyDown={nudge('resize')} />}
        </>
      )}
    </div>
  )
}

export default function FillView({ fill, setFill, onOpen, profile, onEditProfile, showToast, runTask }) {
  const [tool, setTool] = useState('select')
  const [zoom, setZoom] = useState(1)
  const [selected, setSelected] = useState(null)
  const [focusId, setFocusId] = useState(null)
  const [mobilePanel, setMobilePanel] = useState('pages')
  const [sign, setSign] = useState(null) // { fieldId } or { page, x, y }
  const fieldsRef = useRef(fill?.fields)
  fieldsRef.current = fill?.fields

  const updateFields = useCallback((fn) => setFill((d) => (d ? { ...d, fields: fn(d.fields) } : d)), [setFill])
  const changeField = useCallback((id, patch) => updateFields((fs) => fs.map((f) => (f.id === id ? { ...f, ...patch } : f))), [updateFields])

  const changeValue = useCallback(
    (id, patch) => {
      const f = fieldsRef.current?.find((x) => x.id === id)
      if (f?.acroName && 'value' in patch) {
        // Boxes that share a name are one field: the same text, or one choice out of several.
        updateFields((fs) =>
          fs.map((x) => {
            if (x.acroName !== f.acroName) return x
            if (x.type !== 'check') return { ...x, value: patch.value }
            return { ...x, value: x.exportValue === f.exportValue ? patch.value : '' }
          }),
        )
      } else changeField(id, patch)
    },
    [changeField, updateFields],
  )

  const removeField = useCallback(
    (id) => {
      const f = fieldsRef.current.find((x) => x.id === id)
      updateFields((fs) => fs.filter((x) => x.id !== id))
      setSelected(null)
      if (f) showToast('Field removed.', { action: { label: 'Undo', run: () => updateFields((fs) => [...fs, f]) } })
    },
    [updateFields, showToast],
  )

  // Keyboard shortcuts for tools (when not typing)
  useEffect(() => {
    const onKey = (e) => {
      if (e.target.closest?.('input,textarea,select,[contenteditable],dialog') || e.ctrlKey || e.metaKey || e.altKey) return
      if (e.key === 'Escape') {
        setTool('select')
        setSelected(null)
        return
      }
      const t = TOOLS.find((x) => x.key === e.key.toUpperCase())
      if (t && fill) setTool(t.id)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [fill])

  const sorted = useMemo(
    () => (fill ? [...fill.fields].sort((a, b) => a.page - b.page || a.y - b.y || a.x - b.x) : []),
    [fill],
  )
  const filledCount = sorted.filter((f) => (f.type === 'check' || f.type === 'signature' ? !!f.value : String(f.value || '').trim())).length

  if (!fill) {
    return (
      <div className="empty-view">
        <div className="empty-card">
          <span className="empty-icon" aria-hidden="true">
            <FilePen size={26} />
          </span>
          <h1>Fill out a form</h1>
          <p className="muted">
            Open a PDF, or a photo or scan of a paper form. Paperlift finds the blank lines, boxes and checkboxes so you can type,
            tick and sign, then download a filled PDF.
          </p>
          <div className="empty-actions">
            <button className="btn btn-primary btn-lg" onClick={onOpen}>
              <Upload size={18} />
              Open a form
            </button>
            <a className="btn btn-lg" href="#/scan">
              Scan a paper form
            </a>
          </div>
          <p className="subtle small">Works with fillable PDFs, flat PDFs, scans and phone photos.</p>
        </div>
      </div>
    )
  }

  const placeAt = (e, pageIndex, page) => {
    if (tool === 'select') {
      setSelected(null)
      return
    }
    const rect = e.currentTarget.getBoundingClientRect()
    const k = page.width / rect.width
    const x = (e.clientX - rect.left) * k
    const y = (e.clientY - rect.top) * k
    if (tool === 'signature') {
      setSign({ page: pageIndex, x, y })
      setTool('select')
      return
    }
    const base = { id: newId(), page: pageIndex, source: 'manual', label: '' }
    let f
    if (tool === 'check' || tool === 'cross') f = { ...base, type: 'check', w: 12, h: 12, x: x - 6, y: y - 6, value: tool === 'cross' ? 'x' : '1', source: tool === 'cross' ? 'manual-x' : 'manual' }
    else f = { ...base, type: 'text', w: tool === 'date' ? 90 : 170, h: 16, x: x - 2, y: y - 9, fontSize: 11, value: tool === 'date' ? todayString() : '', label: tool === 'date' ? 'Date' : '' }
    f.x = Math.max(0, Math.min(page.width - f.w, f.x))
    f.y = Math.max(0, Math.min(page.height - f.h, f.y))
    updateFields((fs) => [...fs, f])
    setSelected(f.id)
    setFocusId(f.id)
    setTool('select')
  }

  const autoFill = () => {
    if (profileIsEmpty(profile)) {
      onEditProfile()
      return
    }
    let n = 0
    const prev = fill.fields
    const next = fill.fields.map((f) => {
      // table cells (e.g. emergency contacts) are about other people: never auto-fill them
      if (f.type !== 'text' || f.table || String(f.value || '').trim() || f.readOnly) return f
      const v = valueForLabel(f.label, profile)
      if (!v) return f
      n++
      return { ...f, value: v }
    })
    if (!n) {
      showToast('Nothing matched your saved info. Field labels may be unclear on this form, so fill those in by hand.', { tone: 'warn' })
      return
    }
    updateFields(() => next)
    showToast(`Filled ${n} field${n === 1 ? '' : 's'} from My info. Check them before downloading.`, {
      tone: 'success',
      action: { label: 'Undo', run: () => updateFields(() => prev) },
    })
  }

  const clearAll = () => {
    const prev = fill.fields
    updateFields((fs) => fs.filter((f) => f.source === 'form' || f.source === 'detected').map((f) => ({ ...f, value: '' })))
    showToast('Cleared all answers.', { action: { label: 'Undo', run: () => updateFields(() => prev) } })
  }

  const exportPdf = async () => {
    const bytes = await runTask(
      'Saving your filled form',
      async ({ report }) => {
        report({ label: 'Writing your answers into the PDF', progress: null })
        const { buildFilledPdf } = await import('../lib/fillExport.js')
        return buildFilledPdf(fill, fill.fields)
      },
      { cancellable: false },
    )
    if (!bytes) return
    const name = `${safeFileName(fill.name)}-filled.pdf`
    download(new Blob([bytes], { type: 'application/pdf' }), name)
    setFill((d) => (d ? { ...d, savedFields: fill.fields } : d))
    showToast(`Saved “${name}” to your downloads.`, { tone: 'success' })
  }

  const locate = (f) => {
    const el = document.querySelector(`[data-field="${f.id}"]`)
    el?.scrollIntoView({ block: 'center', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' })
    setSelected(f.id)
  }

  const onSignSave = (dataUrl) => {
    if (sign?.fieldId) changeField(sign.fieldId, { value: dataUrl })
    else if (sign) {
      const page = fill.pages[sign.page]
      const w = 150
      const h = 45
      const f = { id: newId(), page: sign.page, type: 'signature', source: 'manual', label: 'Signature', w, h, x: Math.max(0, Math.min(page.width - w, sign.x - w / 2)), y: Math.max(0, Math.min(page.height - h, sign.y - h / 2)), value: dataUrl }
      updateFields((fs) => [...fs, f])
      setSelected(f.id)
    }
    setSign(null)
  }

  const profileEmpty = profileIsEmpty(profile)

  return (
    <div className={`fill-view using-${tool}`}>
      <div className="fill-head">
        <div className="fill-title">
          <h1 title={fill.name}>{fill.name}</h1>
          <span className="subtle small tabular">
            {fill.pages.length} page{fill.pages.length === 1 ? '' : 's'} · {filledCount}/{sorted.length} filled
          </span>
        </div>
        <div className="seg" role="toolbar" aria-label="Tools">
          {TOOLS.map((t) => (
            <button
              key={t.id}
              type="button"
              className={`seg-btn ${tool === t.id ? 'is-active' : ''}`}
              aria-pressed={tool === t.id}
              aria-label={t.label}
              title={`${t.label} (${t.key})`}
              onClick={() => setTool(t.id)}
            >
              <t.icon size={17} />
            </button>
          ))}
        </div>
        <div className="fill-actions">
          <div className="zoom" role="group" aria-label="Zoom">
            <button className="icon-btn" aria-label="Zoom out" onClick={() => setZoom((z) => Math.max(0.5, +(z - 0.25).toFixed(2)))}>
              <ZoomOut size={17} />
            </button>
            <span className="tabular small" aria-live="polite">
              {Math.round(zoom * 100)}%
            </span>
            <button className="icon-btn" aria-label="Zoom in" onClick={() => setZoom((z) => Math.min(2.5, +(z + 0.25).toFixed(2)))}>
              <ZoomIn size={17} />
            </button>
          </div>
          <button className="btn" onClick={onOpen}>
            <Upload size={16} />
            <span className="hide-sm">Open…</span>
          </button>
          <button className="btn btn-primary" onClick={exportPdf}>
            <FileDown size={16} />
            Download PDF
          </button>
        </div>
      </div>

      {tool !== 'select' && (
        <p className="tool-hint" role="status">
          {tool === 'signature' ? 'Click where the signature goes.' : `Click on the page to place ${tool === 'text' ? 'a text box' : tool === 'date' ? 'today’s date' : tool === 'check' ? 'a checkmark' : 'a cross'}.`}{' '}
          <span className="subtle">Esc to cancel</span>
        </p>
      )}

      <div className="seg seg-mobile" role="tablist" aria-label="View">
        <button role="tab" aria-selected={mobilePanel === 'pages'} className={`seg-btn ${mobilePanel === 'pages' ? 'is-active' : ''}`} onClick={() => setMobilePanel('pages')}>
          Pages
        </button>
        <button role="tab" aria-selected={mobilePanel === 'fields'} className={`seg-btn ${mobilePanel === 'fields' ? 'is-active' : ''}`} onClick={() => setMobilePanel('fields')}>
          Fields ({sorted.length})
        </button>
      </div>

      <div className={`fill-body show-${mobilePanel}`}>
        <div className="fill-pages">
          {fill.pages.map((p, i) => (
            <div
              key={i}
              className="fill-page"
              style={{ aspectRatio: `${p.width} / ${p.height}`, width: `min(100%, ${Math.round(860 * zoom)}px)` }}
              onPointerDown={(e) => placeAt(e, i, p)}
            >
              <img src={p.url} alt={`Page ${i + 1} of ${fill.pages.length}`} draggable={false} />
              {fill.fields
                .filter((f) => f.page === i)
                .map((f) => (
                  <FieldBox
                    key={f.id}
                    f={f}
                    page={p}
                    selected={selected === f.id}
                    autoFocus={focusId === f.id}
                    onSelect={setSelected}
                    onChange={changeValue}
                    onRemove={removeField}
                    onSign={(id) => setSign({ fieldId: id })}
                  />
                ))}
            </div>
          ))}
        </div>

        <aside className="fill-side" aria-label="Fields">
          <div className="side-section">
            <button className="btn btn-accent-soft btn-block" onClick={autoFill}>
              <Sparkles size={16} />
              {profileEmpty ? 'Set up auto-fill' : 'Auto-fill from My info'}
            </button>
            <p className="subtle small">
              {profileEmpty ? 'Save your name, address and other details once. They stay in this browser.' : 'Matches field labels like Name, Email or Address.'}{' '}
              <button className="link-btn" onClick={onEditProfile}>
                <UserRound size={13} aria-hidden="true" />
                {profileEmpty ? 'Add my info' : 'Edit my info'}
              </button>
            </p>
          </div>

          <div className="side-head">
            <h2>
              Fields <span className="count tabular">{sorted.length}</span>
            </h2>
            {sorted.length > 0 && (
              <button className="link-btn" onClick={clearAll}>
                <Eraser size={13} aria-hidden="true" />
                Clear answers
              </button>
            )}
          </div>

          {sorted.length === 0 ? (
            <div className="side-empty">
              <p>No fields yet.</p>
              <p className="muted small">
                Choose <strong>Add text</strong> <Type size={13} aria-label="" /> in the toolbar, then click anywhere on the page to type.
              </p>
            </div>
          ) : (
            <ol className="field-list">
              {sorted.map((f, idx) => {
                const id = `lf-${f.id}`
                const label = f.label || (f.type === 'check' ? 'Checkbox' : f.type === 'signature' ? 'Signature' : `Field ${idx + 1}`)
                return (
                  <li key={f.id} className={selected === f.id ? 'is-selected' : ''}>
                    <div className="lf-head">
                      <label htmlFor={id} onClick={() => locate(f)} title={label}>
                        {label}
                      </label>
                      {fill.pages.length > 1 && <span className="subtle small">p. {f.page + 1}</span>}
                    </div>
                    {f.type === 'check' ? (
                      <label className="check-row">
                        <input id={id} type="checkbox" checked={!!f.value} onFocus={() => locate(f)} onChange={(e) => changeValue(f.id, { value: e.target.checked ? (f.source === 'manual-x' ? 'x' : '1') : '' })} />
                        <span>{f.value ? 'Checked' : 'Not checked'}</span>
                      </label>
                    ) : f.type === 'signature' ? (
                      <button id={id} className="btn btn-sm" onClick={() => setSign({ fieldId: f.id })} onFocus={() => locate(f)}>
                        <PenLine size={14} />
                        {f.value ? 'Change signature' : 'Sign…'}
                      </button>
                    ) : f.type === 'choice' ? (
                      <select id={id} value={f.value} onFocus={() => locate(f)} onChange={(e) => changeValue(f.id, { value: e.target.value })}>
                        <option value="" />
                        {f.options.map((o) => (
                          <option key={o.value} value={o.value}>
                            {o.label}
                          </option>
                        ))}
                      </select>
                    ) : (
                      <input id={id} value={f.value} readOnly={f.readOnly} maxLength={f.maxLen} onFocus={() => locate(f)} onChange={(e) => changeValue(f.id, { value: e.target.value })} autoComplete="off" />
                    )}
                  </li>
                )
              })}
            </ol>
          )}
          {fill.formFields > 0 && <p className="subtle small side-note">This PDF has built-in form fields. Your answers are saved into them, so the PDF stays fillable.</p>}
          {fill.scanned > 0 && <p className="subtle small side-note">Blanks were found on a scanned page. If one is missing, add it with the Text tool.</p>}
        </aside>
      </div>

      <SignatureDialog open={!!sign} onClose={() => setSign(null)} onSave={onSignSave} />
    </div>
  )
}
