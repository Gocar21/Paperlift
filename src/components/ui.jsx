import { useEffect, useRef, useState } from 'react'
import { X } from 'lucide-react'

/** Native <dialog> modal: focus trap, Esc to close and focus return come for free. */
export function Modal({ open, onClose, title, description, children, footer, size = 'md', labelledBy }) {
  const ref = useRef(null)
  useEffect(() => {
    const d = ref.current
    if (!d) return
    if (open && !d.open) d.showModal()
    if (!open && d.open) d.close()
  }, [open])
  const titleId = labelledBy || `dlg-${String(title || 'x').replace(/\W+/g, '-')}`
  return (
    <dialog
      ref={ref}
      className={`modal modal-${size}`}
      aria-labelledby={titleId}
      onCancel={(e) => {
        e.preventDefault()
        onClose?.()
      }}
      onClose={() => {
        // Browsers force a dialog shut on a second Esc: keep the app in step.
        if (!open) return
        if (onClose) onClose()
        else ref.current?.showModal()
      }}
      onClick={(e) => {
        if (e.target === ref.current) onClose?.()
      }}
    >
      {open && (
        <div className="modal-inner">
          <header className="modal-head">
            <div>
              <h2 id={titleId}>{title}</h2>
              {description && <p className="muted">{description}</p>}
            </div>
            {onClose && (
              <button className="icon-btn" onClick={onClose} aria-label="Close">
                <X size={18} />
              </button>
            )}
          </header>
          <div className="modal-body">{children}</div>
          {footer && <footer className="modal-foot">{footer}</footer>}
        </div>
      )}
    </dialog>
  )
}

export function Spinner({ size = 16 }) {
  return <span className="spinner" style={{ width: size, height: size }} aria-hidden="true" />
}

export function ProgressDialog({ task, onCancel }) {
  const [visible, setVisible] = useState(false)
  useEffect(() => {
    if (!task) {
      setVisible(false)
      return
    }
    const t = setTimeout(() => setVisible(true), 220)
    return () => clearTimeout(t)
  }, [task])
  const pct = task?.progress != null ? Math.round(task.progress * 100) : null
  return (
    <Modal open={!!task && visible} title={task?.title || 'Working…'} size="sm">
      <div className="progress-body" aria-live="polite">
        <div className="progress-label">
          <span>{task?.label || 'Working…'}</span>
          {pct != null && <span className="tabular">{pct}%</span>}
        </div>
        <div className={`progress-track ${pct == null ? 'indeterminate' : ''}`}>
          <div className="progress-fill" style={pct != null ? { transform: `scaleX(${Math.max(0.02, pct / 100)})` } : undefined} />
        </div>
        {task?.detail && <p className="muted small">{task.detail}</p>}
        {task?.hint && <p className="subtle small">{task.hint}</p>}
      </div>
      {onCancel && (
        <div className="modal-foot">
          <button className="btn" onClick={onCancel}>
            Cancel
          </button>
        </div>
      )}
    </Modal>
  )
}

export function Toast({ toast, onClose }) {
  useEffect(() => {
    if (!toast || toast.sticky) return
    const t = setTimeout(onClose, toast.action ? 9000 : toast.tone === 'error' ? 9000 : 5000)
    return () => clearTimeout(t)
  }, [toast, onClose])
  return (
    <div className="toast-region" aria-live={toast?.tone === 'error' ? 'assertive' : 'polite'}>
      {toast && (
        <div className={`toast toast-${toast.tone || 'info'}`} role={toast.tone === 'error' ? 'alert' : 'status'} key={toast.id}>
          <p>{toast.message}</p>
          {toast.action && (
            <button
              className="toast-action"
              onClick={() => {
                toast.action.run()
                onClose()
              }}
            >
              {toast.action.label}
            </button>
          )}
          <button className="icon-btn icon-btn-sm" onClick={onClose} aria-label="Dismiss">
            <X size={16} />
          </button>
        </div>
      )}
    </div>
  )
}

/** Button with an attached menu (e.g. more download formats). */
export function MenuButton({ label, icon, items, className = 'btn', align = 'end' }) {
  const [open, setOpen] = useState(false)
  const ref = useRef(null)
  useEffect(() => {
    if (!open) return
    const onDoc = (e) => {
      if (!ref.current?.contains(e.target)) setOpen(false)
    }
    const onKey = (e) => {
      if (e.key === 'Escape') {
        setOpen(false)
        ref.current?.querySelector('button')?.focus()
      }
    }
    document.addEventListener('pointerdown', onDoc)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('pointerdown', onDoc)
      document.removeEventListener('keydown', onKey)
    }
  }, [open])
  useEffect(() => {
    if (open) ref.current?.querySelector('[role=menuitem]')?.focus()
  }, [open])
  const onMenuKey = (e) => {
    const els = [...ref.current.querySelectorAll('[role=menuitem]')]
    const i = els.indexOf(document.activeElement)
    if (e.key === 'ArrowDown') {
      e.preventDefault()
      els[(i + 1) % els.length]?.focus()
    } else if (e.key === 'ArrowUp') {
      e.preventDefault()
      els[(i - 1 + els.length) % els.length]?.focus()
    }
  }
  return (
    <div className="menu-wrap" ref={ref}>
      <button className={className} aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen((o) => !o)}>
        {icon}
        {label}
      </button>
      {open && (
        <div className={`menu menu-${align}`} role="menu" onKeyDown={onMenuKey}>
          {items.map((it) => (
            <button
              key={it.label}
              role="menuitem"
              className="menu-item"
              onClick={() => {
                setOpen(false)
                it.onSelect()
              }}
            >
              {it.icon}
              <span>
                {it.label}
                {it.hint && <small>{it.hint}</small>}
              </span>
            </button>
          ))}
        </div>
      )}
    </div>
  )
}
