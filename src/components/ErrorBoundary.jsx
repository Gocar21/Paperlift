import { Component } from 'react'

/** Shows a way back instead of a blank page if a screen crashes. */
export default class ErrorBoundary extends Component {
  state = { failed: false }

  static getDerivedStateFromError() {
    return { failed: true }
  }

  componentDidCatch(error) {
    console.error(error)
  }

  render() {
    if (!this.state.failed) return this.props.children
    return (
      <main className="empty-view">
        <div className="empty-card">
          <h1>Something went wrong</h1>
          <p className="muted">Reload the page to continue. The last saved version of your document is still in this browser.</p>
          <div className="empty-actions">
            <button className="btn btn-primary btn-lg" onClick={() => location.reload()}>
              Reload
            </button>
          </div>
        </div>
      </main>
    )
  }
}
