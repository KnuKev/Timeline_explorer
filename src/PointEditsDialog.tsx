import { useEffect, useId, useRef } from 'react'
import type { Language } from './i18n'
import { locales } from './i18n'
import { formatPointDateTime } from './formatting'
import { editCopy } from './editI18n'
import type { useTimelineEdits } from './useTimelineEdits'
import Icon from './Icon'
import './MergeDialog.css'
import './PointEdits.css'

export default function PointEditsDialog({ edits, language, onClose, onApply }: { edits: ReturnType<typeof useTimelineEdits>; language: Language; onClose: () => void; onApply: () => void }) {
  const c = editCopy[language], titleId = useId(), dialog = useRef<HTMLDialogElement>(null)
  useEffect(() => { dialog.current!.showModal() }, [])
  return <dialog ref={dialog} className="merge-dialog point-edits-dialog" aria-labelledby={titleId} onCancel={event => { event.preventDefault(); onClose() }}>
    <div className="merge-dialog-heading"><h2 id={titleId}>{edits.download ? c.ready : c.title}</h2><button type="button" className="merge-close app-close-button" aria-label={c.close} onClick={onClose}><Icon name="close" /></button></div>
    {edits.pending.length > 0 && <><p className="merge-description">{edits.pending.length} {edits.pending.length === 1 ? c.discardedOne : c.discarded}</p>
      <ul className="point-edits-list">{edits.pending.map(point => <li key={point.id}><div><strong>{formatPointDateTime(point.timestamp, point.lat, point.lng, locales[language])}</strong><small>{point.lat.toFixed(6)}, {point.lng.toFixed(6)}</small></div><button type="button" className="selected-card-action" disabled={edits.applying} aria-label={c.undo} title={c.undo} onClick={() => edits.undo(point.id)}><Icon name="undo" /></button></li>)}</ul></>}
    {edits.busy && <p className="merge-progress" role="status"><span className="places-spinner" />{c.working}</p>}
    {edits.error && <p className="merge-error" role="alert">{c.failed} <button type="button" className="edits-retry" onClick={edits.retry}>{c.retry}</button></p>}
    {edits.download && <p className="merge-description point-edits-filename">{edits.download.filename}</p>}
    <div className="merge-actions">
      {edits.pending.length > 0 ? <button className="merge-secondary" type="button" disabled={edits.applying} onClick={() => { edits.discard(); onClose() }}>{c.discard}</button> : <button className="merge-secondary" type="button" onClick={onClose}>{c.close}</button>}
      {edits.download ? <a className="primary-button merge-download" href={edits.download.url} download={edits.download.filename}>{c.download}</a>
        : <button type="button" className="primary-button" disabled={!edits.pending.length || edits.busy || edits.error} onClick={onApply}>{c.apply}</button>}
    </div>
  </dialog>
}
