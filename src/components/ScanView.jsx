import { useEffect, useRef, useState } from 'react'
import { Camera, Crop, FileDown, FilePen, FileText, ImagePlus, Maximize, RotateCcw, RotateCw, ScanLine, Trash2, Wand2, SwitchCamera, ChevronLeft, ChevronRight } from 'lucide-react'
import { Modal } from './ui.jsx'
import { detectQuad, fullQuad, processPage, rotate, rotateQuad } from '../lib/scan.js'
import { makeScanPage } from '../lib/scanPages.js'
import { cloneCanvas, download } from '../lib/files.js'

const FILTERS = [
  ['enhance', 'Clean'],
  ['bw', 'Black & white'],
  ['original', 'Original'],
]

function CameraDialog({ open, onClose, onCapture }) {
  const videoRef = useRef(null)
  const [error, setError] = useState('')
  const [facing, setFacing] = useState('environment')
  const [count, setCount] = useState(0)
  const [flash, setFlash] = useState(false)

  useEffect(() => {
    if (!open) return
    setCount(0)
    setError('')
    let stream
    let cancelled = false
    navigator.mediaDevices
      ?.getUserMedia({ video: { facingMode: { ideal: facing }, width: { ideal: 2560 }, height: { ideal: 1440 } }, audio: false })
      .then((s) => {
        if (cancelled) return s.getTracks().forEach((t) => t.stop())
        stream = s
        if (videoRef.current) {
          videoRef.current.srcObject = s
          videoRef.current.play().catch(() => {})
        }
      })
      .catch((err) =>
        setError(
          err?.name === 'NotAllowedError'
            ? 'Camera access was blocked. Allow the camera in your browser’s site settings, or upload photos instead.'
            : 'No camera was found. Upload photos of the document instead.',
        ),
      )
    if (!navigator.mediaDevices?.getUserMedia) setError('This browser can’t use the camera here. Upload photos instead.')
    return () => {
      cancelled = true
      stream?.getTracks().forEach((t) => t.stop())
    }
  }, [open, facing])

  const capture = () => {
    const v = videoRef.current
    if (!v?.videoWidth) return
    const c = document.createElement('canvas')
    c.width = v.videoWidth
    c.height = v.videoHeight
    c.getContext('2d').drawImage(v, 0, 0)
    onCapture(c)
    setCount((n) => n + 1)
    setFlash(true)
    setTimeout(() => setFlash(false), 160)
  }

  return (
    <Modal open={open} onClose={onClose} title="Scan with camera" description="Lay the page flat in good light. A darker background helps find the edges." size="lg">
      {error ? (
        <p className="notice notice-warn">{error}</p>
      ) : (
        <div className={`camera ${flash ? 'is-flash' : ''}`}>
          <video ref={videoRef} playsInline muted aria-label="Camera preview" />
        </div>
      )}
      <div className="modal-foot modal-foot-inline">
        <button className="btn" onClick={() => setFacing((f) => (f === 'environment' ? 'user' : 'environment'))} disabled={!!error}>
          <SwitchCamera size={16} />
          <span className="hide-sm">Switch camera</span>
        </button>
        <span className="spacer" />
        <span className="subtle small tabular" aria-live="polite">
          {count ? `${count} page${count === 1 ? '' : 's'} captured` : ''}
        </span>
        <button className="btn btn-primary btn-capture" onClick={capture} disabled={!!error}>
          <Camera size={18} />
          Capture page
        </button>
        <button className="btn" onClick={onClose}>
          Done
        </button>
      </div>
    </Modal>
  )
}

function CornerEditor({ page, onQuad }) {
  const wrap = useRef(null)
  const [quad, setQuad] = useState(page.quad)
  const [url, setUrl] = useState('')
  useEffect(() => setQuad(page.quad), [page.quad])
  useEffect(() => {
    const c = cloneCanvas(page.canvas, 1400)
    setUrl(c.toDataURL('image/jpeg', 0.85))
  }, [page.canvas])

  const W = page.canvas.width
  const H = page.canvas.height

  const startDrag = (i) => (e) => {
    e.preventDefault()
    const el = e.currentTarget
    el.setPointerCapture(e.pointerId)
    const rect = wrap.current.getBoundingClientRect()
    let latest = quad
    const move = (ev) => {
      const x = Math.max(0, Math.min(W, ((ev.clientX - rect.left) / rect.width) * W))
      const y = Math.max(0, Math.min(H, ((ev.clientY - rect.top) / rect.height) * H))
      latest = latest.map((p, j) => (j === i ? { x, y } : p))
      setQuad(latest)
    }
    const up = () => {
      el.removeEventListener('pointermove', move)
      el.removeEventListener('pointerup', up)
      el.removeEventListener('pointercancel', up)
      onQuad(latest)
    }
    el.addEventListener('pointermove', move)
    el.addEventListener('pointerup', up)
    el.addEventListener('pointercancel', up)
  }

  const nudge = (i) => (e) => {
    const step = (e.shiftKey ? 40 : 8) * (W / 1000)
    const d = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] }[e.key]
    if (!d) return
    e.preventDefault()
    const next = quad.map((p, j) => (j === i ? { x: Math.max(0, Math.min(W, p.x + d[0])), y: Math.max(0, Math.min(H, p.y + d[1])) } : p))
    setQuad(next)
    onQuad(next)
  }

  const names = ['top-left', 'top-right', 'bottom-right', 'bottom-left']
  const pts = quad.map((p) => `${(p.x / W) * 100},${(p.y / H) * 100}`).join(' ')
  return (
    <div className="corner-editor" ref={wrap} style={{ aspectRatio: `${W} / ${H}` }}>
      {url && <img src={url} alt="Original photo" draggable={false} />}
      <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
        <defs>
          <mask id="qmask">
            <rect width="100" height="100" fill="white" />
            <polygon points={pts} fill="black" />
          </mask>
        </defs>
        <rect width="100" height="100" fill="rgb(0 0 0 / 0.45)" mask="url(#qmask)" />
        <polygon points={pts} fill="none" stroke="var(--accent)" strokeWidth="0.5" vectorEffect="non-scaling-stroke" style={{ strokeWidth: 2 }} />
      </svg>
      {quad.map((p, i) => (
        <button
          key={i}
          type="button"
          className="corner"
          style={{ left: `${(p.x / W) * 100}%`, top: `${(p.y / H) * 100}%` }}
          aria-label={`Move ${names[i]} corner (drag, or use arrow keys)`}
          onPointerDown={startDrag(i)}
          onKeyDown={nudge(i)}
        />
      ))}
    </div>
  )
}

export default function ScanView(props) {
  const [camera, setCamera] = useState(props.startCamera)
  const { startCamera, onCameraStarted, setPages } = props
  useEffect(() => {
    if (startCamera) onCameraStarted()
  }, [startCamera, onCameraStarted])

  // The camera lives outside the page layout, which changes after the first capture: it must keep running.
  return (
    <>
      <ScanPages {...props} openCamera={() => setCamera(true)} />
      <CameraDialog open={camera} onClose={() => setCamera(false)} onCapture={(canvas) => setPages((ps) => [...ps, makeScanPage(canvas)])} />
    </>
  )
}

function ScanPages({ pages, setPages, showToast, runTask, openCamera, onAddFiles, onEditable, onFill }) {
  const [current, setCurrent] = useState(0)
  const [preview, setPreview] = useState('')
  const [view, setView] = useState('crop')
  const fileRef = useRef(null)
  const page = pages[Math.min(current, pages.length - 1)]

  useEffect(() => {
    if (current > pages.length - 1) setCurrent(Math.max(0, pages.length - 1))
  }, [pages.length, current])

  // small live preview of the cleaned-up page
  useEffect(() => {
    if (!page) return
    let alive = true
    const t = setTimeout(() => {
      const small = { ...page, canvas: page.canvas }
      const out = processPage(small, 900)
      if (alive) setPreview(out.toDataURL('image/jpeg', 0.85))
    }, 60)
    return () => {
      alive = false
      clearTimeout(t)
    }
  }, [page])

  const update = (patch) => setPages((ps) => ps.map((p) => (p.id === page.id ? { ...p, ...patch } : p)))

  // jump to a page as soon as it's added
  const prevCount = useRef(pages.length)
  useEffect(() => {
    if (pages.length > prevCount.current) setCurrent(pages.length - 1)
    prevCount.current = pages.length
  }, [pages.length])

  const processAll = async () => {
    const out = []
    for (const p of pages) {
      out.push(processPage(p))
      await new Promise((r) => setTimeout(r, 0))
    }
    return out
  }

  const savePdf = async () => {
    const bytes = await runTask(
      'Saving your scan',
      async ({ report }) => {
        report({ label: 'Cleaning up pages', progress: null })
        const canvases = await processAll()
        report({ label: 'Building PDF', progress: null })
        const { imagesToPdf } = await import('../lib/fillExport.js')
        return imagesToPdf(canvases)
      },
      { cancellable: false },
    )
    if (bytes) {
      download(new Blob([bytes], { type: 'application/pdf' }), 'scan.pdf')
      showToast('Saved “scan.pdf” to your downloads.', { tone: 'success' })
    }
  }

  const removePage = () => {
    const removed = page
    const idx = current
    setPages((ps) => ps.filter((p) => p.id !== removed.id))
    showToast('Page removed.', {
      action: { label: 'Undo', run: () => setPages((ps) => [...ps.slice(0, idx), removed, ...ps.slice(idx)]) },
    })
  }

  const turn = (dir) => {
    const canvas = rotate(page.canvas, dir)
    const quad = rotateQuad(page.quad, page.canvas, dir)
    update({ canvas, quad, thumb: cloneCanvas(canvas, 240).toDataURL('image/jpeg', 0.7) })
  }

  if (!pages.length) {
    return (
      <div className="empty-view">
        <div className="empty-card">
          <span className="empty-icon" aria-hidden="true">
            <ScanLine size={26} />
          </span>
          <h1>Scan a paper document</h1>
          <p className="muted">
            Take photos of each page or upload them. Paperlift crops to the page, straightens it and brightens the paper. Then make
            it editable, fill it out, or save it as a PDF.
          </p>
          <div className="empty-actions">
            <button className="btn btn-primary btn-lg" onClick={openCamera}>
              <Camera size={18} />
              Use camera
            </button>
            <button className="btn btn-lg" onClick={() => fileRef.current?.click()}>
              <ImagePlus size={18} />
              Upload photos
            </button>
          </div>
          <p className="subtle small">On a phone, “Upload photos” can also open your camera.</p>
        </div>
        <input ref={fileRef} type="file" accept="image/*" multiple hidden onChange={(e) => { onAddFiles([...e.target.files]); e.target.value = '' }} />
      </div>
    )
  }

  return (
    <div className="scan-view">
      <div className="scan-head">
        <div>
          <h1>Scan</h1>
          <span className="subtle small tabular">
            Page {current + 1} of {pages.length}
          </span>
        </div>
        <div className="scan-head-actions">
          <button className="btn" onClick={openCamera}>
            <Camera size={16} />
            <span className="hide-sm">Add with camera</span>
          </button>
          <button className="btn" onClick={() => fileRef.current?.click()}>
            <ImagePlus size={16} />
            <span className="hide-sm">Add photos</span>
          </button>
        </div>
      </div>

      <div className="scan-strip" role="listbox" aria-label="Pages" aria-orientation="horizontal">
        {pages.map((p, i) => (
          <button key={p.id} role="option" aria-selected={i === current} className={`thumb ${i === current ? 'is-active' : ''}`} onClick={() => setCurrent(i)}>
            <img src={p.thumb} alt="" />
            <span className="tabular">{i + 1}</span>
          </button>
        ))}
      </div>

      <div className="scan-work">
        <div className="scan-stage">
          <div className="seg seg-inline" role="tablist" aria-label="View">
            <button role="tab" aria-selected={view === 'crop'} className={`seg-btn ${view === 'crop' ? 'is-active' : ''}`} onClick={() => setView('crop')}>
              <Crop size={15} /> Adjust corners
            </button>
            <button role="tab" aria-selected={view === 'result'} className={`seg-btn ${view === 'result' ? 'is-active' : ''}`} onClick={() => setView('result')}>
              <Wand2 size={15} /> Result
            </button>
          </div>
          {view === 'crop' ? (
            <CornerEditor key={page.id} page={page} onQuad={(quad) => update({ quad })} />
          ) : (
            <div className="scan-result">{preview && <img src={preview} alt={`Cleaned-up page ${current + 1}`} />}</div>
          )}
          <div className="pager">
            <button className="icon-btn" aria-label="Previous page" disabled={current === 0} onClick={() => setCurrent((c) => c - 1)}>
              <ChevronLeft size={18} />
            </button>
            <button className="icon-btn" aria-label="Next page" disabled={current === pages.length - 1} onClick={() => setCurrent((c) => c + 1)}>
              <ChevronRight size={18} />
            </button>
          </div>
        </div>

        <aside className="scan-side" aria-label="Page settings">
          {view === 'crop' && preview && (
            <figure className="mini-preview">
              <img src={preview} alt="" />
              <figcaption className="subtle small">Result preview</figcaption>
            </figure>
          )}
          <div className="side-group">
            <h2 className="side-label">Crop</h2>
            <div className="btn-row">
              <button className="btn btn-sm" onClick={() => update({ quad: detectQuad(page.canvas) })}>
                <Wand2 size={14} /> Find edges
              </button>
              <button className="btn btn-sm" onClick={() => update({ quad: fullQuad(page.canvas) })}>
                <Maximize size={14} /> Whole photo
              </button>
            </div>
          </div>
          <div className="side-group">
            <h2 className="side-label">Rotate</h2>
            <div className="btn-row">
              <button className="btn btn-sm" onClick={() => turn(-1)}>
                <RotateCcw size={14} /> Left
              </button>
              <button className="btn btn-sm" onClick={() => turn(1)}>
                <RotateCw size={14} /> Right
              </button>
            </div>
          </div>
          <div className="side-group">
            <h2 className="side-label" id="filter-label">Look</h2>
            <div className="seg seg-inline seg-wrap" role="radiogroup" aria-labelledby="filter-label">
              {FILTERS.map(([v, l]) => (
                <button key={v} role="radio" aria-checked={page.filter === v} className={`seg-btn ${page.filter === v ? 'is-active' : ''}`} onClick={() => update({ filter: v })}>
                  {l}
                </button>
              ))}
            </div>
          </div>
          <button className="btn btn-sm btn-danger-ghost" onClick={removePage}>
            <Trash2 size={14} /> Remove this page
          </button>
        </aside>
      </div>

      <div className="scan-actions">
        <p className="subtle small hide-sm">
          {pages.length} page{pages.length === 1 ? '' : 's'} ready
        </p>
        <button className="btn" onClick={savePdf}>
          <FileDown size={16} />
          Save as PDF
        </button>
        <button className="btn" onClick={async () => onFill(await processAll())}>
          <FilePen size={16} />
          Fill it out
        </button>
        <button className="btn btn-primary" onClick={async () => onEditable(await processAll())}>
          <FileText size={16} />
          Make editable
        </button>
      </div>

      <input ref={fileRef} type="file" accept="image/*" multiple hidden onChange={(e) => { onAddFiles([...e.target.files]); e.target.value = '' }} />
    </div>
  )
}
