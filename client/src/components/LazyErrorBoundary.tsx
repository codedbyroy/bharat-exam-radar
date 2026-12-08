import { Component, type ReactNode } from 'react'

interface LazyErrorBoundaryProps {
  label: string
  onRetry: () => void
  children?: ReactNode
}

interface LazyErrorBoundaryState {
  error: Error | null
}

/**
 * Recovers from a failed lazy-chunk download (e.g. the connection dropped while
 * opening Roadmaps, Search, Preferences, or a notice). Without this, a rejected
 * dynamic import would blank out the whole app; here the user gets a retry that
 * re-downloads the chunk and a reload fallback, while already-loaded content
 * elsewhere on the page stays untouched.
 */
export class LazyErrorBoundary extends Component<LazyErrorBoundaryProps, LazyErrorBoundaryState> {
  state: LazyErrorBoundaryState = { error: null }

  static getDerivedStateFromError(error: Error): Partial<LazyErrorBoundaryState> {
    return { error }
  }

  componentDidCatch(error: Error) {
    console.error(`Failed to load the ${this.props.label} screen:`, error)
  }

  handleRetry = () => {
    this.setState({ error: null })
    this.props.onRetry()
  }

  handleReload = () => {
    if (typeof window !== 'undefined' && typeof window.location.reload === 'function') {
      window.location.reload()
    }
  }

  render() {
    if (this.state.error) {
      return (
        <div className="lazy-error-boundary wrap" role="alert">
          <h3>Couldn’t load {this.props.label}</h3>
          <p>
            The {this.props.label.toLowerCase()} screen failed to download — this can happen when the
            connection drops mid-load. Notices you already loaded stay available.
          </p>
          <div className="lazy-error-actions">
            <button type="button" className="secondary-button" onClick={this.handleRetry}>
              Retry
            </button>
            <button type="button" className="secondary-button" onClick={this.handleReload}>
              Reload page
            </button>
          </div>
        </div>
      )
    }
    return this.props.children
  }
}

export default LazyErrorBoundary
