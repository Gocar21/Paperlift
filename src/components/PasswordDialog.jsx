import { useEffect, useState } from 'react'
import { Modal } from './ui.jsx'

/** Asks for the password of a protected PDF. `request` is { wrong, resolve } or null. */
export default function PasswordDialog({ request, onDone }) {
  const [value, setValue] = useState('')
  useEffect(() => setValue(''), [request])

  const finish = (password) => {
    request?.resolve(password)
    onDone()
  }

  return (
    <Modal
      open={!!request}
      onClose={() => finish(null)}
      title="This PDF needs a password"
      description="Enter it to open the file. It stays on this device."
      size="sm"
    >
      <form
        onSubmit={(e) => {
          e.preventDefault()
          if (value) finish(value)
        }}
      >
        <div className="form-field">
          <label htmlFor="pdf-password">Password</label>
          <input
            id="pdf-password"
            type="password"
            autoComplete="off"
            autoFocus
            value={value}
            aria-invalid={request?.wrong || undefined}
            aria-describedby={request?.wrong ? 'pdf-password-error' : undefined}
            onChange={(e) => setValue(e.target.value)}
          />
          {request?.wrong && (
            <p id="pdf-password-error" className="notice notice-warn" role="alert">
              That password didn’t work. Check it and try again.
            </p>
          )}
        </div>
        <div className="modal-foot modal-foot-inline">
          <button type="button" className="btn" onClick={() => finish(null)}>
            Cancel
          </button>
          <button className="btn btn-primary">Open PDF</button>
        </div>
      </form>
    </Modal>
  )
}
