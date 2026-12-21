import { useEffect, useRef, useState } from 'react'
import { Modal } from './ui.jsx'
import { forgetSignature, loadSignature, saveSignature } from '../lib/profile.js'

/** Trims transparent edges so the signature fills its box. */
function trimmed(canvas) {
  const ctx = canvas.getContext('2d', { willReadFrequently: true })
  const { width: W, height: H } = canvas
  const d = ctx.getImageData(0, 0, W, H).data
  let x0 = W
  let y0 = H
  let x1 = 0
  let y1 = 0
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++)
      if (d[(y * W + x) * 4 + 3] > 10) {
        if (x < x0) x0 = x
        if (x > x1) x1 = x
        if (y < y0) y0 = y
        if (y > y1) y1 = y
      }
  if (x1 <= x0 || y1 <= y0) return null
  const pad = 6
  const out = document.createElement('canvas')
  out.width = x1 - x0 + pad * 2
  out.height = y1 - y0 + pad * 2
  out.getContext('2d').drawImage(canvas, x0 - pad, y0 - pad, out.width, out.height, 0, 0, out.width, out.height)
  return out.toDataURL('image/png')
}

export default function SignatureDialog({ open, onClose, onSave }) {
  const [mode, setMode] = useState('draw')
  const [typed, setTyped] = useState('')
  const [hasInk, setHasInk] = useState(false)
  const [saved, setSaved] = useState('')
  const [remember, setRemember] = useState(true)
  const canvasRef = useRef(null)
  const drawing = useRef(null)

  useEffect(() => {
    if (!open) return
    setSaved(loadSignature())
    setHasInk(false)
    setTyped('')
  }, [open])

  // size the pad to its box at device resolution
  useEffect(() => {
    if (!open || mode !== 'draw') return
    const c = canvasRef.current
    if (!c) return
    const r = c.getBoundingClientRect()
    const dpr = window.devicePixelRatio || 1
    c.width = Math.round(r.width * dpr)
    c.height = Math.round(r.height * dpr)
    const ctx = c.getContext('2d')
    ctx.scale(dpr, dpr)
    ctx.lineCap = 'round'
    ctx.lineJoin = 'round'
    ctx.strokeStyle = '#0f1733'
  }, [open, mode])

  const point = (e) => {
    const r = canvasRef.current.getBoundingClientRect()
    return { x: e.clientX - r.left, y: e.clientY - r.top, p: e.pressure || 0.5 }
  }
  const down = (e) => {
    e.preventDefault()
    canvasRef.current.setPointerCapture(e.pointerId)
    drawing.current = point(e)
  }
  const move = (e) => {
    if (!drawing.current) return
    const ctx = canvasRef.current.getContext('2d')
    const p = point(e)
    const last = drawing.current
    const speed = Math.hypot(p.x - last.x, p.y - last.y)
    ctx.lineWidth = Math.max(1.4, Math.min(3.2, 3.4 - speed * 0.06))
    ctx.beginPath()
    ctx.moveTo(last.x, last.y)
    ctx.quadraticCurveTo(last.x, last.y, (last.x + p.x) / 2, (last.y + p.y) / 2)
    ctx.lineTo(p.x, p.y)
    ctx.stroke()
    drawing.current = p
    if (!hasInk) setHasInk(true)
  }
  const up = () => {
    drawing.current = null
  }
  const clear = () => {
    const c = canvasRef.current
    c.getContext('2d').clearRect(0, 0, c.width, c.height)
    setHasInk(false)
  }

  const typedDataUrl = () => {
    const c = document.createElement('canvas')
    const ctx = c.getContext('2d')
    const font = '64px "Segoe Script", "Brush Script MT", "Snell Roundhand", "Lucida Handwriting", cursive'
    ctx.font = font
    const w = Math.ceil(ctx.measureText(typed).width) + 24
    c.width = w
    c.height = 100
    ctx.font = font
    ctx.fillStyle = '#0f1733'
    ctx.textBaseline = 'middle'
    ctx.fillText(typed, 12, 52)
    return trimmed(c)
  }

  const use = (dataUrl) => {
    if (!dataUrl) return
    if (remember) saveSignature(dataUrl)
    onSave(dataUrl)
  }

  const canUse = mode === 'draw' ? hasInk : typed.trim().length > 0

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Add your signature"
      description="Draw it with your mouse, finger or stylus, or type your name."
      footer={
        <>
          <label className="check-row small">
            <input type="checkbox" checked={remember} onChange={(e) => setRemember(e.target.checked)} />
            <span>Remember in this browser</span>
          </label>
          <span className="spacer" />
          <button className="btn" onClick={onClose}>
            Cancel
          </button>
          <button className="btn btn-primary" disabled={!canUse} onClick={() => use(mode === 'draw' ? trimmed(canvasRef.current) : typedDataUrl())}>
            Use signature
          </button>
        </>
      }
    >
      {saved && (
        <div className="saved-sig">
          <img src={saved} alt="Your saved signature" />
          <button className="btn btn-sm" onClick={() => onSave(saved)}>
            Use saved signature
          </button>
          <button
            className="btn btn-sm"
            onClick={() => {
              forgetSignature()
              setSaved('')
            }}
          >
            Forget it
          </button>
        </div>
      )}
      <div className="seg seg-inline" role="tablist" aria-label="Signature method">
        <button role="tab" aria-selected={mode === 'draw'} className={`seg-btn ${mode === 'draw' ? 'is-active' : ''}`} onClick={() => setMode('draw')}>
          Draw
        </button>
        <button role="tab" aria-selected={mode === 'type'} className={`seg-btn ${mode === 'type' ? 'is-active' : ''}`} onClick={() => setMode('type')}>
          Type
        </button>
      </div>
      {mode === 'draw' ? (
        <div className="sig-pad-wrap">
          <canvas
            ref={canvasRef}
            className="sig-pad"
            aria-label="Signature pad. Draw your signature here."
            onPointerDown={down}
            onPointerMove={move}
            onPointerUp={up}
            onPointerCancel={up}
          />
          <span className="sig-line" aria-hidden="true" />
          {hasInk && (
            <button className="btn btn-sm sig-clear" onClick={clear}>
              Clear
            </button>
          )}
        </div>
      ) : (
        <div className="sig-type">
          <label htmlFor="sig-typed">Your name</label>
          <input id="sig-typed" value={typed} onChange={(e) => setTyped(e.target.value)} autoComplete="name" placeholder="Juan dela Cruz…" />
          <p className="sig-preview" aria-hidden="true">
            {typed || ' '}
          </p>
        </div>
      )}
    </Modal>
  )
}
