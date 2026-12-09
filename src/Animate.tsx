import { lazy, Suspense, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import type { TimelineDataset } from './timelineIndex'
import { selectTimelineRange } from './timelineIndex'
import { attachedCamera, automaticFollowWindow, followCamera, playbackTiming, preparePlayback, samplePlayback } from './journeyPlayback'
import { buildRouteSegments } from './routes'
import { locales, translations, type Language } from './i18n'
import { formatDistance, formatPlaybackDate, type DistanceUnits } from './formatting'
import { useSlidingIndicator } from './useSlidingIndicator'
import { useMobileLayout } from './useMobileLayout'
import Icon from './Icon'
import VideoExportDialog from './VideoExportDialog'
import type { VideoFormat } from './videoCamera'
import './Animate.css'

const ignoreSelection = () => {}
// Leaflet needs a browser. Keep it out of tab-module imports used by Node tests.
const TimelineMap = lazy(() => import('./TimelineMap'))
const copy = {
  en: { title: 'Animate', draft: 'WORK IN PROGRESS', period: 'Period', length: 'Video length', format: 'Format', landscape: 'Landscape', portrait: 'Portrait', square: 'Square', appearance: 'On the video', heading: 'Title & date', distance: 'Distance', preview: 'Preview', export: 'Export video', note: 'Map style and zoom may differ slightly between preview and export.', camera: 'Camera', window: 'Camera window', auto: 'Auto', custom: 'Custom', hardAttach: 'Hard attach', dailyZoom: 'Daily distance', zoom: 'Zoom', fixed: 'Fixed', further: 'Further away', closer: 'Closer', before: 'Days passed', after: 'Days ahead', overview: 'Overview', follow: 'Follow', play: 'Play', pause: 'Pause', restart: 'Replay', seek: 'Playback position', noPoints: 'No recorded points in this period.', reset: 'Use selected period', seconds: 'seconds' },
  nb: { title: 'Animer', draft: 'WORK IN PROGRESS', period: 'Periode', length: 'Videolengde', format: 'Format', landscape: 'Liggende', portrait: 'Stående', square: 'Kvadratisk', appearance: 'På videoen', heading: 'Tittel og dato', distance: 'Distanse', preview: 'Forhåndsvisning', export: 'Eksporter video', note: 'Kartstil og zoomnivå kan avvike litt mellom forhåndsvisning og eksport.', camera: 'Kamera', window: 'Kameravindu', auto: 'Auto', custom: 'Egendefinert', hardAttach: 'Hard attach', dailyZoom: 'Dagsdistanse', zoom: 'Zoom', fixed: 'Fast', further: 'Lenger unna', closer: 'Nærmere', before: 'Foregående dager', after: 'Dager etter', overview: 'Oversikt', follow: 'Følg', play: 'Spill av', pause: 'Pause', restart: 'Spill igjen', seek: 'Avspillingsposisjon', noPoints: 'Ingen registrerte punkter i denne perioden.', reset: 'Bruk valgt periode', seconds: 'sekunder' },
}

function Choice({ label, value, options, onChange }: { label: string; value: string; options: { value: string; label: string; icon?: 'map' | 'globe' }[]; onChange: (value: string) => void }) {
  const indicator = useSlidingIndicator<HTMLDivElement>(value)
  return <div className="animate-field"><span>{label}</span><div ref={indicator} className="animate-choice sliding-indicator" role="group" aria-label={label}>
    {options.map(option => <button key={option.value} type="button" aria-pressed={value === option.value} onClick={() => onChange(option.value)}>{option.icon && <Icon name={option.icon} />}{option.label}</button>)}
  </div></div>
}

function CameraDaysField({ label, value, onChange }: { label: string; value: number; onChange: (value: number) => void }) {
  const [draft, setDraft] = useState<string | null>(null)
  const commit = (raw: string) => {
    const next = Math.max(0, Math.min(730, Math.trunc(Number(raw))))
    if (!Number.isFinite(next)) return
    setDraft(String(next)); onChange(next)
  }
  return <label>{label}<input type="text" inputMode="numeric" pattern="[0-9]*" value={draft ?? String(value)} onFocus={event => event.target.select()} onChange={event => {
    if (!/^\d*$/.test(event.target.value)) return
    if (event.target.value === '') setDraft('')
    else commit(event.target.value)
  }} onBlur={event => { commit(event.currentTarget.value); setDraft(null) }} /></label>
}

export default function Animate({ dataset, initialFrom, initialTo, language, isDark, distanceUnits, settings, trip }: {
  dataset: TimelineDataset; initialFrom: string; initialTo: string; language: Language; isDark: boolean; distanceUnits: DistanceUnits; settings: ReactNode; trip?: { name: string; from: string; to: string }
}) {
  const mobile = useMobileLayout()
  const c = copy[language]
  const t = translations[language]
  const [from, setFrom] = useState(initialFrom)
  const [to, setTo] = useState(initialTo)
  const [duration, setDuration] = useState('60')
  const [format, setFormat] = useState('landscape')
  const [camera, setCamera] = useState('overview')
  const [windowMode, setWindowMode] = useState('auto')
  const [attachZoomMode, setAttachZoomMode] = useState('daily')
  const [fixedZoom, setFixedZoom] = useState(10)
  const activeFixedZoom = windowMode === 'attach' && attachZoomMode === 'fixed' ? fixedZoom : undefined
  const [customBefore, setCustomBefore] = useState(10)
  const [customAfter, setCustomAfter] = useState(3)
  const [playing, setPlaying] = useState(false)
  const [progress, setProgress] = useState(0)
  const progressRef = useRef(0)
  const [showHeading, setShowHeading] = useState(true)
  const [showDistance, setShowDistance] = useState(true)
  const [exportOpen, setExportOpen] = useState(false)
  const tripTitle = trip && from === trip.from && to === trip.to ? trip.name : undefined
  const points = useMemo(() => selectTimelineRange(dataset, from, to), [dataset, from, to])
  const route = useMemo(() => buildRouteSegments(points), [points])
  const journey = useMemo(() => preparePlayback(route.segments), [route])
  const timing = playbackTiming(progress, Number(duration))
  const journeyProgress = timing.journeyProgress
  const frame = useMemo(() => samplePlayback(journey, journeyProgress), [journey, journeyProgress])
  const chunk = frame?.chunk ?? 0
  const completed = useMemo(() => journey.chunks.slice(0, chunk), [journey, chunk])
  const periodDays = Math.max(1, (Date.parse(to) - Date.parse(from)) / 86_400_000 + 1)
  const autoWindow = useMemo(() => automaticFollowWindow(periodDays), [periodDays])
  const cameraOptions = useMemo(() => ({ ...(windowMode === 'auto' ? autoWindow : { beforeDays: customBefore, afterDays: customAfter, exact: true }),
    playbackSeconds: Math.max(1, Number(duration) - 2), anticipationSeconds: windowMode === 'custom' ? 0 : periodDays > 7 ? 2 : .6 }), [windowMode, autoWindow, customBefore, customAfter, duration, periodDays])
  const cameraFrame = useMemo(() => camera === 'follow' && windowMode !== 'attach' ? followCamera(journey, journeyProgress, cameraOptions) : undefined, [journey, journeyProgress, camera, cameraOptions, windowMode])
  const attachedFrame = useMemo(() => camera === 'follow' && windowMode === 'attach' ? attachedCamera(journey, journeyProgress) : undefined, [journey, journeyProgress, camera, windowMode])
  const transitionSeconds = Math.max(.18, Math.min(.55, Number(duration) * (cameraOptions.beforeDays + cameraOptions.afterDays) / periodDays * .25))
  const playback = useMemo(() => frame ? { point: frame.point, tail: frame.tail, camera: cameraFrame, ending: timing.ending, outroProgress: timing.outroProgress, playing, transitionSeconds, hardAttach: windowMode === 'attach', attached: attachedFrame, fixedZoom: activeFixedZoom, follow: camera === 'follow' } : undefined, [frame, camera, cameraFrame, transitionSeconds, windowMode, attachedFrame, activeFixedZoom, timing.ending, timing.outroProgress, playing])
  function resetPlayback() {
    progressRef.current = 0
    setProgress(0)
    setPlaying(false)
  }
  useEffect(() => {
    if (!playing) return
    let request = 0
    let previous = performance.now()
    let lastPaint = previous
    const tick = (now: number) => {
      // Limit frames to 30 fps, and do not race ahead after a suspended tab.
      if (now - lastPaint >= 1000 / 30) {
        const next = Math.min(1, progressRef.current + Math.min(100, now - previous) / (Number(duration) * 1000))
        progressRef.current = next
        setProgress(next)
        previous = now
        lastPaint = now
        if (next >= 1) { setPlaying(false); return }
      }
      request = requestAnimationFrame(tick)
    }
    const visibility = () => { if (document.hidden) setPlaying(false) }
    document.addEventListener('visibilitychange', visibility)
    request = requestAnimationFrame(tick)
    return () => { cancelAnimationFrame(request); document.removeEventListener('visibilitychange', visibility) }
  }, [playing, duration, journey])
  function togglePlayback() {
    if (progressRef.current >= 1) { progressRef.current = 0; setProgress(0) }
    setPlaying(value => !value)
  }
  const currentDate = frame ? formatPlaybackDate(frame.point, locales[language], periodDays) : ''
  const elapsed = Math.round(progress * Number(duration))
  const clock = (seconds: number) => `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`
  const minimum = dataset.days[0]?.day
  const maximum = dataset.days.at(-1)?.day
  const distance = formatDistance(frame?.distanceKm ?? 0, locales[language], distanceUnits)
  const periodLabel = [from, to].map(day => {
    const [year, month, date] = day.split('-').map(Number)
    return new Date(year!, month! - 1, date!).toLocaleDateString(locales[language], { day: 'numeric', month: 'short', year: 'numeric' })
  }).join(' – ')

  return <section className="animate-page"><div className="animate-container">
    <header className="animate-heading report-heading"><h1>{c.title}<span className="animate-draft">{c.draft}</span></h1>{settings}</header>
    <div className="animate-layout">
      <aside className="animate-options">
        <div className="animate-options-title"><Icon name="calendar" /><h2>{c.period}</h2></div>
        <div className="animate-dates">
          <label>{t.from}<input type="date" value={from} min={minimum} max={maximum} onChange={event => { if (!event.target.value) return; resetPlayback(); setFrom(event.target.value); if (event.target.value > to) setTo(event.target.value) }} /></label>
          <label>{t.to}<input type="date" value={to} min={from} max={maximum} onChange={event => { if (event.target.value) { resetPlayback(); setTo(event.target.value) } }} /></label>
        </div>
        <button type="button" className="animate-reset" onClick={() => { resetPlayback(); setFrom(initialFrom); setTo(initialTo) }}>{c.reset}</button>
        <div className="animate-divider" />
        <Choice label={c.length} value={duration} onChange={setDuration} options={['30', '60', '120'].map(value => ({ value, label: `${value} s` }))} />
        <Choice label={c.camera} value={camera} onChange={setCamera} options={[{ value: 'overview', label: c.overview }, { value: 'follow', label: c.follow }]} />
        {camera === 'follow' && <div className="animate-camera-window">
          <Choice label={c.window} value={windowMode} onChange={value => { if (value === 'custom') { setCustomBefore(autoWindow.beforeDays); setCustomAfter(autoWindow.afterDays) } setWindowMode(value) }} options={[{ value: 'auto', label: c.auto }, { value: 'custom', label: c.custom }, { value: 'attach', label: c.hardAttach }]} />
          {windowMode === 'custom' ? <div className="animate-dates animate-window-inputs">
            <CameraDaysField label={c.before} value={customBefore} onChange={setCustomBefore} />
            <CameraDaysField label={c.after} value={customAfter} onChange={setCustomAfter} />
          </div> : windowMode === 'attach' ? <div className="animate-attach-zoom">
            <Choice label={c.zoom} value={attachZoomMode} onChange={setAttachZoomMode} options={[{ value: 'daily', label: c.dailyZoom }, { value: 'fixed', label: c.fixed }]} />
            {attachZoomMode === 'fixed' && <label className="animate-zoom-slider"><span>{c.zoom}<output>{fixedZoom.toFixed(1)}</output></span><input type="range" min="3" max="16" step="0.1" value={fixedZoom} aria-label={`${c.hardAttach} ${c.zoom}`} onChange={event => setFixedZoom(Number(event.target.value))} /><span className="animate-zoom-scale"><span>{c.further}</span><span>{c.closer}</span></span></label>}
          </div> : <div className="animate-camera-summary">{c.before}: {autoWindow.beforeDays} · {c.after}: {autoWindow.afterDays}</div>}
        </div>}
        <Choice label={c.format} value={format} onChange={value => { setPlaying(false); setFormat(value) }} options={[{ value: 'landscape', label: '16:9' }, { value: 'portrait', label: '9:16' }, { value: 'square', label: '1:1' }]} />
        <div className="animate-divider" />
        <fieldset className="animate-overlays"><legend>{c.appearance}</legend>
          <label><Icon name="calendar" />{c.heading}<input type="checkbox" checked={showHeading} onChange={event => setShowHeading(event.target.checked)} /></label>
          <label><Icon name="route" />{c.distance}<input type="checkbox" checked={showDistance} onChange={event => setShowDistance(event.target.checked)} /></label>
        </fieldset>
      </aside>
      <div className="animate-preview-panel">
        <div className="animate-preview-heading"><h2>{c.preview}</h2><span>{c[format as 'landscape' | 'portrait' | 'square']} · {duration} {c.seconds}</span></div>
        <div className="animate-stage"><div className="animate-video" data-format={format} data-map-view="map">
          {points.length > 0 ? <Suspense fallback={null}><TimelineMap embedded key={`${format}-${mobile}`} points={points} routeSegments={frame ? completed : route.segments} playback={playback} selectedPointId={null} language={language} isDark={isDark} onSelect={ignoreSelection} /></Suspense> : <div className="animate-empty"><Icon name="route" />{c.noPoints}</div>}
          {showHeading && <div className="animate-video-title">{tripTitle && <strong>{tripTitle}</strong>}<small title={periodLabel}>{progress > 0 && frame ? currentDate : periodLabel}</small></div>}
          {showDistance && points.length > 0 && <div className="animate-video-distance"><Icon name="route" /><strong>{distance}</strong></div>}
        </div></div>
        <div className="animate-playback-controls">
          <button type="button" className="animate-play" onClick={togglePlayback} disabled={!frame} aria-label={playing ? c.pause : progress >= 1 ? c.restart : c.play} title={playing ? c.pause : progress >= 1 ? c.restart : c.play}><Icon name={playing ? 'pause' : 'play'} /></button>
          <input type="range" min="0" max="1" step="0.0001" value={progress} disabled={!frame} aria-label={c.seek} aria-valuetext={`${clock(elapsed)} / ${clock(Number(duration))}`} onChange={event => { setPlaying(false); const value = Number(event.target.value); progressRef.current = value; setProgress(value) }} />
          <span className="animate-time">{clock(elapsed)} / {clock(Number(duration))}</span>
        </div>
        <div className="animate-preview-footer"><span>720p / 1080p · 30 fps</span><button type="button" className="primary-button" disabled={!frame} onClick={() => { setPlaying(false); setExportOpen(true) }}><Icon name="download" />{c.export}</button></div>
        <p className="animate-note">{c.note}</p>
      </div>
    </div>
  </div>{exportOpen && <VideoExportDialog journey={journey} format={format as VideoFormat} filename={`Timeline-${from}_${to}`} options={{ duration: Number(duration), camera, windowMode, cameraWindow: cameraOptions, fixedZoom: activeFixedZoom, dark: isDark, title: tripTitle, showHeading, showDistance, periodDays, language, units: distanceUnits }} onClose={() => setExportOpen(false)} />}</section>
}
