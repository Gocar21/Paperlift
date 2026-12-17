import { useEffect, useState } from 'react'
import { FileDown, FilePen, FileText, ScanLine } from 'lucide-react'
import { Modal } from './ui.jsx'
import { fileKind, formatBytes } from '../lib/files.js'
import { OCR_LANGS, getOcrLang, setOcrLang } from '../lib/ocrLang.js'

export default function ImportDialog({ file, onClose, onChoose }) {
  const [forceOcr, setForceOcr] = useState(false)
  const [lang, setLang] = useState(getOcrLang)
  useEffect(() => {
    if (file) setForceOcr(false)
  }, [file])
  const kind = file ? fileKind(file) : null
  const isImage = kind === 'image'

  const choices = [
    {
      id: 'edit',
      icon: <FileText size={20} />,
      title: isImage ? 'Make it editable' : 'Edit as a document',
      body: isImage ? 'Read the text in the photo and open it in the editor.' : 'Open it in the editor with headings, lists and formatting kept.',
      primary: true,
    },
    {
      id: 'word',
      icon: <FileDown size={20} />,
      title: 'Download as Word',
      body: 'Convert straight to an editable .docx file.',
    },
    {
      id: 'fill',
      icon: <FilePen size={20} />,
      title: 'Fill it out',
      body: 'Find the blanks and checkboxes, type your answers, sign, and save a PDF.',
    },
    ...(isImage
      ? [
          {
            id: 'scan',
            icon: <ScanLine size={20} />,
            title: 'Clean up as a scan first',
            body: 'Crop to the page, straighten it and brighten the paper.',
          },
        ]
      : []),
  ]

  return (
    <Modal
      open={!!file}
      onClose={onClose}
      title="What do you want to do?"
      description={file ? `${file.name} · ${formatBytes(file.size)}` : ''}
    >
      <div className="choices">
        {choices.map((c) => (
          <button
            key={c.id}
            className={`choice ${c.primary ? 'choice-primary' : ''}`}
            onClick={() => onChoose(file, c.id, { forceOcr })}
            autoFocus={c.primary && matchMedia('(pointer: fine)').matches}
          >
            <span className="choice-icon" aria-hidden="true">
              {c.icon}
            </span>
            <span>
              <strong>{c.title}</strong>
              <span className="muted">{c.body}</span>
            </span>
          </button>
        ))}
      </div>
      <div className="import-options">
        {kind === 'pdf' && (
          <label className="check-row">
            <input type="checkbox" checked={forceOcr} onChange={(e) => setForceOcr(e.target.checked)} />
            <span>
              Read every page as a scan (OCR)
              <small className="muted">Scanned pages are detected automatically. Turn this on if the text comes out garbled.</small>
            </span>
          </label>
        )}
        <label className="field-row">
          <span>Text language for scans</span>
          <select
            value={lang}
            onChange={(e) => {
              setLang(e.target.value)
              setOcrLang(e.target.value)
            }}
          >
            {OCR_LANGS.map(([v, l]) => (
              <option key={v} value={v}>
                {l}
              </option>
            ))}
          </select>
        </label>
      </div>
    </Modal>
  )
}
