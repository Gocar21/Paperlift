import { ArrowRight, FilePen, FileText, ScanLine, ShieldCheck, Upload } from 'lucide-react'

export default function Home({ onPick, onScan, draft, onContinue }) {
  return (
    <div className="home">
      <section className="hero" aria-labelledby="hero-title">
        <p className="eyebrow">PDF to Word · Scan to text · Fill any form</p>
        <h1 id="hero-title">Make any document editable.</h1>
        <p className="lede">
          Turn PDFs, scans and phone photos into documents you can edit, download as Word, or fill out and sign,
          right in your browser.
        </p>

        <div className="drop-card">
          <div className="drop-card-main">
            <Upload size={22} aria-hidden="true" />
            <div>
              <p className="drop-title">Drop a file anywhere on this page</p>
              <p className="muted small">PDF, Word, photos and scans, ODT, RTF, PowerPoint, Excel, text and Markdown</p>
            </div>
          </div>
          <div className="drop-actions">
            <button className="btn btn-primary btn-lg" onClick={() => onPick()}>
              <Upload size={18} />
              Choose a file
            </button>
            <button className="btn btn-lg" onClick={onScan}>
              <ScanLine size={18} />
              Scan with camera
            </button>
          </div>
        </div>

        {draft && (
          <button className="resume" onClick={onContinue}>
            <FileText size={18} aria-hidden="true" />
            <span>
              Continue editing <strong>{draft.title}</strong>
            </span>
            <ArrowRight size={16} aria-hidden="true" />
          </button>
        )}
      </section>

      <section className="paths" aria-label="What you can do">
        <button className="path" onClick={() => onPick('word')}>
          <span className="path-icon" aria-hidden="true">
            <FileText size={20} />
          </span>
          <span className="path-text">
            <strong>Convert to Word</strong>
            <span>PDF or scan in, editable .docx out, with headings, lists and bold kept.</span>
          </span>
          <ArrowRight size={16} className="path-arrow" aria-hidden="true" />
        </button>
        <button className="path" onClick={() => onPick('edit')}>
          <span className="path-icon" aria-hidden="true">
            <ScanLine size={20} />
          </span>
          <span className="path-text">
            <strong>Edit a PDF or photo</strong>
            <span>Text is read from scans with OCR. Words it isn’t sure about are highlighted for you.</span>
          </span>
          <ArrowRight size={16} className="path-arrow" aria-hidden="true" />
        </button>
        <button className="path" onClick={() => onPick('fill')}>
          <span className="path-icon" aria-hidden="true">
            <FilePen size={20} />
          </span>
          <span className="path-text">
            <strong>Fill out a form</strong>
            <span>Blanks, boxes and checkboxes are found for you. Auto-fill them, sign, and download the PDF.</span>
          </span>
          <ArrowRight size={16} className="path-arrow" aria-hidden="true" />
        </button>
      </section>

      <p className="privacy">
        <ShieldCheck size={16} aria-hidden="true" />
        Your files never leave this device. Everything runs in your browser.
      </p>
      <p className="guide-link">
        <a href="https://github.com/Gocar21/Paperlift#how-to-use-it" target="_blank" rel="noreferrer">
          How to use Paperlift
        </a>
      </p>
    </div>
  )
}
