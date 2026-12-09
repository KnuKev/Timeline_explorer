import { useEffect, useRef, useState } from 'react'
import type { TimelinePoint } from './timeline'
import { locales, translations, type Language } from './i18n'
import { formatPointInterval } from './formatting'
import Icon from './Icon'

export default function SelectedPointCard({ point, language, suspect, onClose }: {
  point: TimelinePoint; language: Language; suspect: boolean; onClose: () => void
}) {
  const t = translations[language]
  const coordinates = `${point.lat.toFixed(6)}, ${point.lng.toFixed(6)}`
  const [copyState, setCopyState] = useState<'idle' | 'copied' | 'failed'>('idle')
  const coordinateText = useRef<HTMLSpanElement>(null)
  useEffect(() => {
    if (copyState === 'idle') return
    const timer = window.setTimeout(() => setCopyState('idle'), 2000)
    return () => window.clearTimeout(timer)
  }, [copyState])

  async function copyCoordinates() {
    try {
      await navigator.clipboard.writeText(coordinates)
      setCopyState('copied')
    } catch {
      // Keep manual copying available when the browser denies clipboard access.
      const selection = window.getSelection()
      if (selection && coordinateText.current) {
        const range = document.createRange()
        range.selectNodeContents(coordinateText.current)
        selection.removeAllRanges()
        selection.addRange(range)
      }
      setCopyState('failed')
    }
  }

  return <div className="selected-card">
    <span className="selected-point-date">{formatPointInterval(point, locales[language], true)}</span>
    <button type="button" className="selected-card-action app-close-button" aria-label={t.closeDetails} onClick={onClose}><Icon name="close" /></button>
    <span className="selected-coordinates" ref={coordinateText} dir="ltr">{coordinates}</span>
    <button type="button" className="selected-card-action" aria-label={copyState === 'copied' ? t.coordinatesCopied : t.copyCoordinates}
      title={copyState === 'copied' ? t.coordinatesCopied : t.copyCoordinates} onClick={copyCoordinates}>
      <Icon name={copyState === 'copied' ? 'check' : 'copy'} />
    </button>
    {suspect && <small className="suspect-point-label">{t.suspectPointLabel}</small>}
    <span className={copyState === 'failed' ? 'coordinate-copy-error' : 'coordinate-copy-status'} role="status">{copyState === 'copied' ? t.coordinatesCopied : copyState === 'failed' ? t.copyCoordinatesManually : ''}</span>
  </div>
}
