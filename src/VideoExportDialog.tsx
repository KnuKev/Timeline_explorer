import { useEffect, useId, useRef, useState } from 'react'
import type { PlaybackJourney } from './journeyPlayback'
import { estimatedVideoBytes, videoSize, type VideoFormat, type VideoResolution } from './videoCamera'
import { locales } from './i18n'
import type { VideoOptions } from './videoRenderer'
import Icon from './Icon'
import './MergeDialog.css'
import './ExportDialog.css'

type Props = { journey: PlaybackJourney; options: Omit<VideoOptions, 'width' | 'height' | 'tiles'>; format: VideoFormat; filename: string; onClose: () => void }
const copy = {
  en: { title: 'Export video', background: 'Map background', resolution: 'Resolution', estimated: 'Estimated size: about', defaultMap: 'OpenFreeMap · detailed map', detailed: 'Detailed map', start: 'Create video', cancel: 'Cancel', close: 'Close', download: 'Download video', ready: 'Your video is ready.', working: 'Creating video', failed: 'Could not create the video. Try again.', unsupported: 'This browser cannot encode this video. Try a recent version of Chrome or Safari.', webgl: 'Video export needs WebGL. Enable graphics acceleration in your browser or try another browser.', tiles: 'The export map could not be loaded. Check your connection and try again.', hint: '30 fps · MP4 when supported, otherwise WebM', finalizing: 'Finishing the video…' },
  nb: { title: 'Eksporter video', background: 'Kartbakgrunn', resolution: 'Oppløsning', estimated: 'Anslått størrelse: ca.', defaultMap: 'OpenFreeMap · detaljert kart', detailed: 'Detaljert kart', start: 'Lag video', cancel: 'Avbryt', close: 'Lukk', download: 'Last ned video', ready: 'Videoen er klar.', working: 'Lager video', failed: 'Kunne ikke lage videoen. Prøv igjen.', unsupported: 'Nettleseren kan ikke kode denne videoen. Prøv en nyere versjon av Chrome eller Safari.', webgl: 'Videoeksport trenger WebGL. Aktiver grafikkakselerasjon i nettleseren, eller prøv en annen nettleser.', tiles: 'Kunne ikke laste eksportkartet. Kontroller nettforbindelsen og prøv igjen.', hint: '30 bilder/s · MP4 hvis støttet, ellers WebM', finalizing: 'Fullfører videoen …' },
}
export default function VideoExportDialog({ journey, options, format, filename, onClose }: Props) {
  const c = copy[options.language]
  const dialog = useRef<HTMLDialogElement>(null), canvas = useRef<HTMLCanvasElement>(null)
  const task = useRef<AbortController | null>(null), objectUrl = useRef<string | null>(null)
  const titleId = useId(), descriptionId = useId(), resolutionName = useId()
  const tileUrl = import.meta.env.VITE_VIDEO_TILE_URL as string | undefined
  const attribution = import.meta.env.VITE_VIDEO_TILE_ATTRIBUTION as string | undefined
  const configured = Boolean(tileUrl && attribution && options.mapView !== 'globe')
  const [resolution, setResolution] = useState<VideoResolution>(720)
  const [detailed, setDetailed] = useState(configured)
  const [busy, setBusy] = useState(false), [progress, setProgress] = useState(0), [error, setError] = useState('')
  const [download, setDownload] = useState<{ url: string; filename: string; bytes: number } | null>(null)
  const size = videoSize(format, resolution)
  const fileSize = (bytes: number) => new Intl.NumberFormat(locales[options.language], { style: 'unit', unit: 'megabyte', maximumFractionDigits: 1 }).format(bytes / 1_000_000)
  useEffect(() => {
    dialog.current!.showModal()
    return () => { task.current?.abort(); if (objectUrl.current) URL.revokeObjectURL(objectUrl.current) }
  }, [])
  function close() { task.current?.abort(); onClose() }
  async function start() {
    if (task.current) return
    const controller = new AbortController()
    task.current = controller; setBusy(true); setError(''); setProgress(0); setDownload(null)
    if (objectUrl.current) { URL.revokeObjectURL(objectUrl.current); objectUrl.current = null }
    try {
      const { exportJourneyVideo } = await import('./videoExport')
      controller.signal.throwIfAborted()
      const result = await exportJourneyVideo(journey, { ...options, ...videoSize(format, resolution), ...(detailed && configured ? { tiles: { url: tileUrl!, attribution: attribution! } } : {}) }, controller.signal, setProgress, canvas.current!)
      controller.signal.throwIfAborted()
      const url = URL.createObjectURL(result.blob)
      objectUrl.current = url
      setDownload({ url, filename: `${filename}.${result.extension}`, bytes: result.blob.size })
    } catch (cause) {
      if (!controller.signal.aborted) {
        const reason = cause instanceof Error ? cause.message : ''
        setError(reason === 'unsupported' ? c.unsupported : reason === 'tiles-webgl' ? c.webgl : reason.startsWith('tiles') || (detailed && cause instanceof TypeError) ? c.tiles : c.failed)
      }
    } finally { if (!controller.signal.aborted) setBusy(false); task.current = null }
  }
  return <dialog ref={dialog} className="merge-dialog export-dialog video-export-dialog" aria-labelledby={titleId} aria-describedby={descriptionId} onCancel={event => { event.preventDefault(); close() }}>
    <div className="merge-dialog-heading"><h2 id={titleId}>{c.title}</h2><button type="button" className="merge-close app-close-button" aria-label={c.close} onClick={close}><Icon name="close" /></button></div>
    <p id={descriptionId} className="merge-description">{resolution}p · {c.hint}</p>
    {!busy && !download && <div className="merge-files">
      <fieldset className="video-resolution-field"><legend>{c.resolution}</legend><div className="video-resolution-options">
        {([720, 1080] as const).map(value => {
          const size = videoSize(format, value)
          return <label key={value} className="merge-file video-resolution-option" data-selected={resolution === value}>
            <span className="merge-file-value">{value}p</span><small>{size.width} × {size.height}</small>
            <input type="radio" name={resolutionName} value={value} checked={resolution === value} onChange={() => setResolution(value)} aria-label={`${value}p`} />
          </label>
        })}
      </div></fieldset>
      <p className="video-size-estimate" aria-live="polite">{c.estimated} {fileSize(estimatedVideoBytes(size.width, size.height, options.duration))}</p>
      {configured && <label className="video-background-label">{c.background}<select value={detailed ? 'detailed' : 'default'} onChange={event => setDetailed(event.target.value === 'detailed')}><option value="default">{c.defaultMap}</option><option value="detailed">{c.detailed}</option></select></label>}
    </div>}
    <canvas ref={canvas} className="video-export-canvas" hidden={!busy && !download} />
    {busy && <div role="status" className="video-export-progress"><progress value={progress} max="1" /><span>{progress >= .98 ? c.finalizing : `${c.working} · ${Math.floor(progress * 100)}%`}</span></div>}
    {error && <p role="alert" className="merge-error">{error}</p>}
    {download && <section className="merge-result" role="status"><h3>{c.ready}</h3><p>{fileSize(download.bytes)}</p></section>}
    <div className="merge-actions video-export-actions"><button type="button" className="merge-secondary" onClick={close}>{busy ? c.cancel : c.close}</button>
      {download ? <a className="primary-button merge-download" href={download.url} download={download.filename}>{c.download}</a> : <button type="button" className="primary-button" disabled={busy} onClick={start}>{c.start}</button>}
    </div>
  </dialog>
}
