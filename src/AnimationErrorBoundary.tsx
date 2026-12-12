import { Component, type ErrorInfo, type ReactNode } from 'react'
import type { Language } from './i18n'

type Props = { children: ReactNode; language: Language; onBack: () => void }
/** Keep the loaded file and map usable if a lazy module or animation render fails. */
export default class AnimationErrorBoundary extends Component<Props, { error: Error | null }> {
  state: { error: Error | null } = { error: null }
  static getDerivedStateFromError(error: Error) { return { error } }
  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('Timeline animation error:', error, info.componentStack)
  }
  render() {
    if (!this.state.error) return this.props.children
    const nb = this.props.language === 'nb'
    return <section className="animation-failure" role="alert">
      <h2>{nb ? 'Kunne ikke åpne animasjonen' : 'Could not open the animation'}</h2>
      <p>{nb ? 'Gå tilbake til kartet uten å laste inn filen på nytt.' : 'Return to the map without importing your file again.'}</p>
      <button type="button" className="primary-button" onClick={this.props.onBack}>{nb ? 'Tilbake til kartet' : 'Back to map'}</button>
      <details><summary>{nb ? 'Feildetaljer' : 'Error details'}</summary><pre>{this.state.error.message}</pre></details>
    </section>
  }
}
