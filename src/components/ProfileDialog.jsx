import { useEffect, useState } from 'react'
import { Plus, Trash2, ShieldCheck } from 'lucide-react'
import { Modal } from './ui.jsx'
import { PROFILE_FIELDS, saveProfile } from '../lib/profile.js'

export default function ProfileDialog({ open, profile, onClose, onSave }) {
  const [draft, setDraft] = useState(profile)
  useEffect(() => {
    if (open) setDraft({ ...profile, custom: [...(profile.custom || [])] })
  }, [open, profile])

  const set = (k, v) => setDraft((d) => ({ ...d, [k]: v }))
  const setCustom = (i, patch) => setDraft((d) => ({ ...d, custom: d.custom.map((c, j) => (j === i ? { ...c, ...patch } : c)) }))

  const submit = (e) => {
    e.preventDefault()
    const clean = {
      ...Object.fromEntries(PROFILE_FIELDS.map((f) => [f.key, (draft[f.key] || '').trim()])),
      custom: (draft.custom || []).map((c) => ({ label: c.label.trim(), value: c.value.trim() })).filter((c) => c.label && c.value),
    }
    try {
      saveProfile(clean)
    } catch {
      /* storage blocked: keep for this session */
    }
    onSave(clean)
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="My info for auto-fill"
      description="Fill in what you use on forms. Leave anything blank."
      size="lg"
    >
      <form id="profile-form" className="profile-form" onSubmit={submit}>
        <p className="notice notice-quiet small">
          <ShieldCheck size={16} aria-hidden="true" />
          Saved only in this browser on this device. It’s never uploaded.
        </p>
        <div className="form-grid">
          {PROFILE_FIELDS.map((f) => (
            <div className={`form-field ${['address', 'fullName', 'email'].includes(f.key) ? 'span-2' : ''}`} key={f.key}>
              <label htmlFor={`pf-${f.key}`}>{f.label}</label>
              <input
                id={`pf-${f.key}`}
                name={f.key}
                type={f.type || 'text'}
                autoComplete={f.autoComplete}
                inputMode={f.type === 'tel' ? 'tel' : f.type === 'email' ? 'email' : undefined}
                spellCheck={f.type === 'email' ? 'false' : undefined}
                placeholder={f.placeholder}
                value={draft[f.key] || ''}
                onChange={(e) => set(f.key, e.target.value)}
              />
            </div>
          ))}
        </div>
        <fieldset className="custom-fields">
          <legend>Other details</legend>
          <p className="subtle small">For anything else forms ask for, like an ID number. The label is matched against the form’s wording.</p>
          {(draft.custom || []).map((c, i) => (
            <div className="custom-row" key={i}>
              <div className="form-field">
                <label htmlFor={`cl-${i}`}>Label on the form</label>
                <input id={`cl-${i}`} value={c.label} placeholder="e.g. TIN…" onChange={(e) => setCustom(i, { label: e.target.value })} />
              </div>
              <div className="form-field">
                <label htmlFor={`cv-${i}`}>Your answer</label>
                <input id={`cv-${i}`} value={c.value} onChange={(e) => setCustom(i, { value: e.target.value })} />
              </div>
              <button type="button" className="icon-btn" aria-label={`Remove ${c.label || 'detail'}`} onClick={() => setDraft((d) => ({ ...d, custom: d.custom.filter((_, j) => j !== i) }))}>
                <Trash2 size={16} />
              </button>
            </div>
          ))}
          <button type="button" className="btn btn-sm" onClick={() => setDraft((d) => ({ ...d, custom: [...(d.custom || []), { label: '', value: '' }] }))}>
            <Plus size={14} />
            Add a detail
          </button>
        </fieldset>
      </form>
      <div className="modal-foot modal-foot-inline">
        <button className="btn" type="button" onClick={onClose}>
          Cancel
        </button>
        <button className="btn btn-primary" type="submit" form="profile-form">
          Save my info
        </button>
      </div>
    </Modal>
  )
}
