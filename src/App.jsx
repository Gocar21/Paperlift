import { useCallback, useEffect, useRef, useState } from 'react'
import { FilePen, FileText, ScanLine, House, Upload } from 'lucide-react'
import Home from './components/Home.jsx'
import EditorView from './components/EditorView.jsx'
import FillView from './components/FillView.jsx'
import ScanView from './components/ScanView.jsx'
import ImportDialog from './components/ImportDialog.jsx'
import ProfileDialog from './components/ProfileDialog.jsx'
import PasswordDialog from './components/PasswordDialog.jsx'
import { ProgressDialog, Toast } from './components/ui.jsx'
import { ACCEPT, CancelledError, baseName, download, fileKind, fileToCanvas, safeFileName } from './lib/files.js'
import { loadProfile } from './lib/profile.js'
import { setPasswordPrompt } from './lib/password.js'
import { loadFillFromFile, loadFillFromCanvases } from './lib/fillLoad.js'

const ROUTES = ['home', 'edit', 'fill', 'scan']
const DRAFT_KEY = 'paperlift.draft'

/** After an update, a tab that was already open asks for files that no longer exist. */
function friendlyError(err) {
  if (/dynamically imported module|importing a module script|preload CSS/i.test(err?.message || ''))
    return navigator.onLine
      ? 'Paperlift was updated. Save your work, reload the page and try again.'
      : 'You’re offline. Connect to the internet and try again.'
  return err?.message || 'Something went wrong. Please try again.'
}

function readRoute() {
  const r = location.hash.replace(/^#\/?/, '')
  return ROUTES.includes(r) ? r : 'home'
}

function loadDraft() {
  try {
    const d = JSON.parse(localStorage.getItem(DRAFT_KEY) || 'null')
    if (d && typeof d.html === 'string') return { title: d.title || 'Untitled document', html: d.html, version: 1, savedAt: d.savedAt }
  } catch {
    /* ignore */
  }
  return { title: 'Untitled document', html: '', version: 1 }
}

export default function App() {
  const [route, setRoute] = useState(readRoute)
  const [doc, setDoc] = useState(loadDraft)
  const [fill, setFill] = useState(null)
  const [scanPages, setScanPages] = useState([])
  const [pending, setPending] = useState(null)
  const [task, setTask] = useState(null)
  const [toast, setToastState] = useState(null)
  const [profile, setProfile] = useState(loadProfile)
  const [profileOpen, setProfileOpen] = useState(false)
  const [dragging, setDragging] = useState(false)
  const [password, setPassword] = useState(null)
  const [startCamera, setStartCamera] = useState(false)
  const signalRef = useRef(null)
  const taskRef = useRef(0)
  const fileInput = useRef(null)
  const editorApi = useRef(null)

  useEffect(() => {
    const on = () => setRoute(readRoute())
    window.addEventListener('hashchange', on)
    return () => window.removeEventListener('hashchange', on)
  }, [])

  useEffect(() => {
    const titles = { home: 'Paperlift: edit, convert and fill any document', edit: `${doc.title} · Paperlift`, fill: `${fill?.name ? `${fill.name} · ` : ''}Fill a form · Paperlift`, scan: 'Scan · Paperlift' }
    document.title = titles[route]
  }, [route, doc.title, fill?.name])

  useEffect(() => {
    setPasswordPrompt((info) => new Promise((resolve) => setPassword({ ...info, resolve })))
    return () => setPasswordPrompt(null)
  }, [])

  // Page images are kept as object URLs: release the previous form's once a new one is open.
  const shownPages = useRef(null)
  const fillPages = fill?.pages
  useEffect(() => {
    const old = shownPages.current
    if (old && old !== fillPages) old.forEach((p) => URL.revokeObjectURL(p.url))
    shownPages.current = fillPages
  }, [fillPages])

  // Unlike the editor, forms and scans are not saved in the browser: warn before they are lost.
  const unsavedWork = scanPages.length > 0 || (!!fill && fill.fields !== fill.savedFields)
  useEffect(() => {
    if (!unsavedWork) return
    const warn = (e) => {
      e.preventDefault()
      e.returnValue = ''
    }
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [unsavedWork])

  const navigate = useCallback((r) => {
    if (readRoute() !== r) location.hash = `/${r}`
    window.scrollTo(0, 0)
  }, [])

  const showToast = useCallback((message, opts = {}) => {
    setToastState({ id: Date.now(), message, ...opts })
  }, [])
  const cameraStarted = useCallback(() => setStartCamera(false), [])
  const closeToast = useCallback(() => setToastState(null), [])

  /** Runs a long job with a progress dialog, cancel support and friendly errors. */
  const runTask = useCallback(
    async (title, fn, { cancellable = true } = {}) => {
      const signal = { cancelled: false }
      const id = ++taskRef.current // a stopped job may still be winding down when the next one starts
      signalRef.current = cancellable ? signal : null
      setTask({ title, label: 'Starting…', progress: null })
      const report = (p) => {
        if (!signal.cancelled) setTask((t) => (t ? { ...t, ...p } : t))
      }
      try {
        return await fn({ report, signal, check: () => {
          if (signal.cancelled) throw new CancelledError()
        } })
      } catch (err) {
        if (signal.cancelled) return undefined // cancelTask already said so
        if (err instanceof CancelledError) showToast('Stopped. Nothing was changed.')
        else {
          console.error(err)
          showToast(friendlyError(err), { tone: 'error' })
        }
        return undefined
      } finally {
        if (taskRef.current === id) {
          signalRef.current = null
          setTask(null)
        }
      }
    },
    [showToast],
  )

  const cancelTask = useCallback(async () => {
    if (signalRef.current) signalRef.current.cancelled = true
    signalRef.current = null
    taskRef.current++
    setTask(null)
    showToast('Stopped. Nothing was changed.')
    try {
      const { cancelOcr } = await import('./lib/ocr.js')
      cancelOcr()
    } catch {
      /* text recognition was never loaded */
    }
  }, [showToast])

  // ---------- open in editor ----------
  const openInEditor = useCallback(
    (result) => {
      const previous = editorApi.current?.snapshot?.() || null
      const hadContent = previous && previous.text.trim().length > 0
      setDoc({ title: result.title || 'Untitled document', html: result.html || '<p></p>', version: Date.now() })
      navigate('edit')
      const undo = hadContent
        ? { label: 'Undo', run: () => setDoc({ title: previous.title, html: previous.html, version: Date.now() }) }
        : undefined
      if (!result.html?.replace(/<[^>]+>/g, '').trim())
        showToast(
          result.ocrPages
            ? 'No text was found. Try “Clean up as a scan first”, or check the OCR language.'
            : 'This file has no text in it.',
          { tone: 'warn', action: undo },
        )
      else if (result.note) showToast(result.note, { tone: 'warn', action: undo, sticky: true })
      else if (result.uncertain > 0)
        showToast(
          `Done. ${result.uncertain} word${result.uncertain === 1 ? '' : 's'} we weren’t sure about ${result.uncertain === 1 ? 'is' : 'are'} highlighted. Check ${result.uncertain === 1 ? 'it' : 'them'}, then remove highlights from the toolbar.`,
          { tone: 'success', action: undo, sticky: false },
        )
      else showToast(result.ocrPages ? 'Done. Text was read from the scan and is ready to edit.' : 'Done. Your document is ready to edit.', { tone: 'success', action: undo })
    },
    [navigate, showToast],
  )

  const convertToEditor = useCallback(
    async (file, { forceOcr } = {}) => {
      const r = await runTask(fileKind(file) === 'image' || forceOcr ? 'Reading your document' : 'Making it editable', async ({ report, signal, check }) => {
        const { importFile } = await import('./lib/convert.js')
        const result = await importFile(file, { onProgress: report, signal, forceOcr })
        check()
        return result
      })
      if (r) openInEditor(r)
    },
    [runTask, openInEditor],
  )

  const convertToWord = useCallback(
    async (file, { forceOcr } = {}) => {
      const ok = await runTask('Converting to Word', async ({ report, signal, check }) => {
        const [{ importFile }, { toDocx }, { generateJSON }, { buildExtensions }] = await Promise.all([
          import('./lib/convert.js'),
          import('./lib/exportDoc.js'),
          import('@tiptap/react'),
          import('./lib/extensions.js'),
        ])
        const r = await importFile(file, { onProgress: report, signal, forceOcr, toFile: true })
        check()
        report({ label: 'Building Word file', progress: null, detail: undefined })
        const json = generateJSON(r.html || '<p></p>', buildExtensions())
        const blob = await toDocx(json, { title: r.title })
        check()
        download(blob, `${safeFileName(baseName(file.name))}.docx`)
        return r
      })
      if (ok)
        showToast(`Saved “${safeFileName(baseName(file.name))}.docx” to your downloads.${ok.note ? ` ${ok.note}` : ''}`, {
          tone: ok.note ? 'warn' : 'success',
          sticky: Boolean(ok.note),
          // Spreadsheets are read again: the editor can hold less than a file can.
          action: { label: 'Open in editor', run: () => (['xlsx', 'csv'].includes(fileKind(file)) ? convertToEditor(file) : openInEditor(ok)) },
        })
    },
    [runTask, showToast, openInEditor, convertToEditor],
  )

  const openFill = useCallback(
    async (file) => {
      const doc = await runTask('Finding the blanks', ({ report, check }) => loadFillFromFile(file, { report, check }))
      if (doc) {
        setFill({ ...doc, savedFields: doc.fields })
        navigate('fill')
        const n = doc.fields.length
        showToast(
          n
            ? `Found ${n} field${n === 1 ? '' : 's'}. Click a blank to type, or use Auto-fill.`
            : 'No blanks were detected. Pick Text in the toolbar and click anywhere on the page to type.',
          { tone: n ? 'success' : 'warn' },
        )
      }
    },
    [runTask, navigate, showToast],
  )

  const fillFromScans = useCallback(
    async (canvases, name) => {
      const doc = await runTask('Finding the blanks', ({ report, check }) => loadFillFromCanvases(canvases, name, { report, check }))
      if (doc) {
        setFill(doc)
        navigate('fill')
        showToast(`Found ${doc.fields.length} field${doc.fields.length === 1 ? '' : 's'} on your scan.`, { tone: 'success' })
      }
    },
    [runTask, navigate, showToast],
  )

  const startScanWith = useCallback(
    async (files) => {
      const { makeScanPage } = await import('./lib/scanPages.js')
      const added = []
      for (const f of files) {
        try {
          added.push(makeScanPage(await fileToCanvas(f)))
        } catch (err) {
          showToast(err.message, { tone: 'error' })
        }
      }
      if (added.length) {
        setScanPages((p) => [...p, ...added])
        navigate('scan')
      }
    },
    [navigate, showToast],
  )

  const handleIntent = useCallback(
    (file, intent, opts) => {
      setPending(null)
      if (intent === 'edit') convertToEditor(file, opts)
      else if (intent === 'word') convertToWord(file, opts)
      else if (intent === 'fill') openFill(file)
      else if (intent === 'scan') startScanWith([file])
    },
    [convertToEditor, convertToWord, openFill, startScanWith],
  )

  /** Entry point for every file the user gives us. `intent` skips the "what next?" step. */
  const openFile = useCallback(
    (file, intent) => {
      if (!file) return
      const kind = fileKind(file)
      if (kind === 'legacy' || kind === 'unknown') {
        import('./lib/convert.js')
          .then(({ importFile }) => importFile(file))
          .catch((err) => showToast(friendlyError(err), { tone: 'error' }))
        return
      }
      if (intent === 'fill' && !['pdf', 'image'].includes(kind)) {
        showToast('Form filling works with PDFs and photos or scans of a form. This file opens in the editor instead.', { tone: 'warn' })
        return handleIntent(file, 'edit')
      }
      if (intent === 'word' && kind === 'docx') {
        showToast('That’s already a Word file. It’s open in the editor.', { tone: 'info' })
        return handleIntent(file, 'edit')
      }
      if (intent) return handleIntent(file, intent)
      if (!['pdf', 'image'].includes(kind)) return handleIntent(file, 'edit')
      setPending(file)
    },
    [handleIntent, showToast],
  )

  const openPicker = useCallback((intent) => {
    const input = fileInput.current
    input.dataset.intent = intent || ''
    input.accept = intent === 'fill' ? '.pdf,image/*' : ACCEPT
    input.value = ''
    input.click()
  }, [])

  // Whole-window drag and drop
  useEffect(() => {
    let depth = 0
    const hasFiles = (e) => [...(e.dataTransfer?.types || [])].includes('Files')
    const enter = (e) => {
      if (!hasFiles(e)) return
      depth++
      setDragging(true)
    }
    const leave = (e) => {
      if (!hasFiles(e)) return
      depth = Math.max(0, depth - 1)
      if (!depth) setDragging(false)
    }
    const over = (e) => {
      if (hasFiles(e)) e.preventDefault()
    }
    const drop = (e) => {
      if (!hasFiles(e)) return
      e.preventDefault()
      depth = 0
      setDragging(false)
      const files = [...e.dataTransfer.files]
      if (!files.length) return
      const r = readRoute()
      const photos = files.filter((f) => fileKind(f) === 'image')
      if (r === 'scan' && photos.length) startScanWith(photos)
      else openFile(files[0], r === 'fill' ? 'fill' : undefined)
    }
    window.addEventListener('dragenter', enter)
    window.addEventListener('dragleave', leave)
    window.addEventListener('dragover', over)
    window.addEventListener('drop', drop)
    return () => {
      window.removeEventListener('dragenter', enter)
      window.removeEventListener('dragleave', leave)
      window.removeEventListener('dragover', over)
      window.removeEventListener('drop', drop)
    }
  }, [openFile, startScanWith])

  const nav = [
    { id: 'home', label: 'Home', icon: <House size={16} /> },
    { id: 'edit', label: 'Editor', icon: <FileText size={16} /> },
    { id: 'fill', label: 'Fill a form', icon: <FilePen size={16} /> },
    { id: 'scan', label: 'Scan', icon: <ScanLine size={16} /> },
  ]

  return (
    <div className={`app route-${route}`}>
      <a className="skip-link" href="#main">
        Skip to content
      </a>
      <header className="topbar">
        <a href="#/home" className="brand" aria-label="Paperlift home">
          <svg width="26" height="26" viewBox="0 0 32 32" aria-hidden="true">
            <rect width="32" height="32" rx="7" fill="currentColor" />
            <path d="M10 7h9l5 5v13a1 1 0 0 1-1 1H10a1 1 0 0 1-1-1V8a1 1 0 0 1 1-1z" fill="var(--bg)" />
            <path d="M19 7v5h5" fill="none" stroke="var(--accent)" strokeWidth="1.6" strokeLinejoin="round" />
            <path d="M12.5 16.5h7M12.5 19.5h7M12.5 22.5h4.5" stroke="var(--accent)" strokeWidth="1.6" strokeLinecap="round" />
          </svg>
          <span>Paperlift</span>
        </a>
        <nav aria-label="Main">
          <ul className="nav">
            {nav.map((n) => (
              <li key={n.id}>
                <a href={`#/${n.id}`} className="nav-link" aria-current={route === n.id ? 'page' : undefined}>
                  {n.icon}
                  <span>{n.label}</span>
                </a>
              </li>
            ))}
          </ul>
        </nav>
        <button className="btn btn-ghost topbar-open" onClick={() => openPicker()}>
          <Upload size={16} />
          <span>Open file</span>
        </button>
      </header>

      <main id="main" tabIndex={-1}>
        {route === 'home' && (
          <Home
            onPick={openPicker}
            onScan={() => {
              setStartCamera(true)
              navigate('scan')
            }}
            draft={doc.html.replace(/<[^>]+>/g, '').trim() ? doc : null}
            onContinue={() => navigate('edit')}
          />
        )}
        <div hidden={route !== 'edit'} className="view-edit">
          <EditorView
            doc={doc}
            setDoc={setDoc}
            apiRef={editorApi}
            onOpen={() => openPicker()}
            showToast={showToast}
            runTask={runTask}
            active={route === 'edit'}
            draftKey={DRAFT_KEY}
          />
        </div>
        {route === 'fill' && (
          <FillView
            fill={fill}
            setFill={setFill}
            onOpen={() => openPicker('fill')}
            profile={profile}
            onEditProfile={() => setProfileOpen(true)}
            showToast={showToast}
            runTask={runTask}
          />
        )}
        {route === 'scan' && (
          <ScanView
            pages={scanPages}
            setPages={setScanPages}
            showToast={showToast}
            runTask={runTask}
            startCamera={startCamera}
            onCameraStarted={cameraStarted}
            onAddFiles={startScanWith}
            onEditable={async (canvases) => {
              const r = await runTask('Reading your scan', async ({ report, check }) => {
                const { canvasesToHtml } = await import('./lib/convert.js')
                return canvasesToHtml(canvases, { report, check })
              })
              if (r) openInEditor({ ...r, title: 'Scanned document' })
            }}
            onFill={(canvases) => fillFromScans(canvases, 'Scanned form')}
          />
        )}
      </main>

      <input
        ref={fileInput}
        type="file"
        hidden
        accept={ACCEPT}
        onChange={(e) => {
          const f = e.target.files?.[0]
          const intent = e.target.dataset.intent || undefined
          if (f) openFile(f, intent)
        }}
      />

      {dragging && (
        <div className="drop-overlay" aria-hidden="true">
          <div>
            <Upload size={28} />
            <p>Drop to open</p>
            <span>PDF, Word, photos and scans, text and more</span>
          </div>
        </div>
      )}

      <ImportDialog file={pending} onClose={() => setPending(null)} onChoose={handleIntent} />
      <ProfileDialog
        open={profileOpen}
        profile={profile}
        onClose={() => setProfileOpen(false)}
        onSave={(p) => {
          setProfile(p)
          setProfileOpen(false)
          showToast('Saved. Your info stays in this browser only.', { tone: 'success' })
        }}
      />
      <ProgressDialog task={task} onCancel={signalRef.current ? cancelTask : undefined} />
      <PasswordDialog request={password} onDone={() => setPassword(null)} />
      <Toast toast={toast} onClose={closeToast} />
    </div>
  )
}
