import { Component, type ReactNode } from 'react'

type Props = { children: ReactNode }
type State = { error: Error | null }

export class RouteErrorBoundary extends Component<Props, State> {
  state: State = { error: null }

  static getDerivedStateFromError(error: Error): State {
    return { error }
  }

  render() {
    if (!this.state.error) return this.props.children
    return (
      <section className="card-kraft route-error">
        <h1>This page hit an error</h1>
        <p>{this.state.error.message || 'Unexpected render failure.'}</p>
        <button type="button" onClick={() => this.setState({ error: null })}>
          Try again
        </button>
        <style>{`
          .route-error { padding: 28px; }
          .route-error h1 { font-family: var(--font-display); margin: 0 0 8px; }
          .route-error p { color: var(--text-muted); }
          .route-error button {
            margin-top: 12px; border: 0; border-radius: 999px; padding: 10px 16px;
            background: var(--accent); color: var(--on-accent); font-weight: 700;
          }
        `}</style>
      </section>
    )
  }
}
