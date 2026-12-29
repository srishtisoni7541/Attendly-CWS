import { Component } from 'react'

export class ErrorBoundary extends Component {
  constructor(props) {
    super(props)
    this.state = { hasError: false }
  }

  static getDerivedStateFromError() {
    return { hasError: true }
  }

  componentDidCatch(error, errorInfo) {
    console.error('Attendance app render error', error, errorInfo)
  }

  render() {
    if (this.state.hasError) {
      return (
        <main className="login-layout">
          <section className="login-card">
            <h1>App interrupted</h1>
            <p>Refresh the page and try again.</p>
            <button type="button" onClick={() => window.location.reload()}>
              Refresh
            </button>
          </section>
        </main>
      )
    }
    return this.props.children
  }
}
