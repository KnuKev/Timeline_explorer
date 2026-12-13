import { lazy, Suspense, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import type { TimelineDataset } from './timelineIndex'
import { selectTimelineRange } from './timelineIndex'
import { automaticFollowWindow, defaultMaxFlightShare, playbackTiming, retimePlayback, samplePlayback } from './journeyPlayback'
import { usePlaybackPreparation } from './usePlaybackPreparation'
import { animationSettingsKey, storedAnimationSettings } from './animationSettings'
import { locales, translations, type Language } from './i18n'
import { formatDistance, formatPlaybackDate, type DistanceUnits } from './formatting'
import { useSlidingIndicator } from './useSlidingIndicator'
import Icon from './Icon'
import VideoExportDialog from './VideoExportDialog'
import type { VideoFormat } from './videoCamera'
import './Animate.css'

// Leaflet needs a browser. Keep it out of tab-module imports used by Node tests.
const AnimateMap = lazy(() => import('./AnimateMap'))
const copy = {
  en: { title: 'Animate', draft: 'WORK IN PROGRESS', period: 'Period', mapView: 'Map view', map: 'Map', globe: 'Globe', length: 'Video length', format: 'Format', landscape: 'Landscape', portrait: 'Portrait', square: 'Square', appearance: 'On the video', heading: 'Title & date', distance: 'Distance', preview: 'Preview', export: 'Export video', note: 'Map style and zoom may differ slightly between preview and export.', camera: 'Camera', window: 'Camera window', auto: 'Auto', custom: 'Custom', hardAttach: 'Hard attach', dailyZoom: 'Window', zoom: 'Zoom', fixed: 'Fixed', further: 'Further away', closer: 'Closer', before: 'Look back', after: 'Look ahead', timeUnit: 'Time unit', hours: 'Hours', days: 'Days', flightLead: 'Flights: hours before departure', flightShare: 'Maximum flight share', flightShareHint: 'Of the journey playback time. Short flights may use less.', overview: 'Overview', follow: 'Follow', play: 'Play', pause: 'Pause', restart: 'Replay', seek: 'Playback position', noPoints: 'No recorded points in this period.', reset: 'Use selected period', seconds: 'seconds' },
  nb: { title: 'Animer', draft: 'WORK IN PROGRESS', period: 'Periode', mapView: 'Kartvisning', map: 'Kart', globe: 'Klode', length: 'Videolengde', format: 'Format', landscape: 'Liggende', portrait: 'Stående', square: 'Kvadratisk', appearance: 'På videoen', heading: 'Tittel og dato', distance: 'Distanse', preview: 'Forhåndsvisning', export: 'Eksporter video', note: 'Kartstil og zoomnivå kan avvike litt mellom forhåndsvisning og eksport.', camera: 'Kamera', window: 'Kameravindu', auto: 'Auto', custom: 'Egendefinert', hardAttach: 'Hard attach', dailyZoom: 'Vindu', zoom: 'Zoom', fixed: 'Fast', further: 'Lenger unna', closer: 'Nærmere', before: 'Se tilbake', after: 'Se framover', timeUnit: 'Tidsenhet', hours: 'Timer', days: 'Dager', flightLead: 'Fly: timer før avgang', flightShare: 'Maksimal flyandel', flightShareHint: 'Av reisetiden i videoen. Korte flystrekninger kan bruke mindre.', overview: 'Oversikt', follow: 'Følg', play: 'Spill av', pause: 'Pause', restart: 'Spill igjen', seek: 'Avspillingsposisjon', noPoints: 'Ingen registrerte punkter i denne perioden.', reset: 'Bruk valgt periode', seconds: 'sekunder' },
}

function Choice({ label, value, options, onChange }: { label: string; value: string; options: { value: string; label: string; icon?: 'map' | 'globe' }[]; onChange: (value: string) => void }) {
  const indicator = useSlidingIndicator<HTMLDivElement>(value)
  return <div className="animate-field"><span>{label}</span><div ref={indicator} className="animate-choice sliding-indicator" role="group" data-options={options.length} aria-label={label}>
    {options.map(option => <button key={option.value} type="button" aria-pressed={value === option.value} onClick={() => onChange(option.value)}>{option.icon && <Icon name={option.icon} />}{option.label}</button>)}
  </div></div>
}

function CameraTimeField({ label, value, max = 17520, onChange }: { label: string; value: number; max?: number; onChange: (value: number) => void }) {
  const [draft, setDraft] = useState<string | null>(null)
  const commit = (raw: string) => {
    const next = Math.max(0, Math.min(max, Number(raw.replace(',', '.'))))
    if (Number.isFinite(next)) onChange(next)
  }
  return <label>{label}<input type="text" inputMode="decimal" value={draft ?? String(Number(value.toFixed(6)))} onFocus={event => event.target.select()} onChange={event => {
    const raw = event.target.value
    if (!/^\d*[.,]?\d*$/.test(raw)) return
    setDraft(raw)
    if (raw && raw !== '.' && raw !== ',') commit(raw)
  }} onBlur={event => { commit(event.currentTarget.value); setDraft(null) }} /></label>
}

export default function Animate({ dataset, initialFrom, initialTo, language, isDark, distanceUnits, settings, trip }: {
  dataset: TimelineDataset; initialFrom: string; initialTo: string; language: Language; isDark: boolean; distanceUnits: DistanceUnits; settings: ReactNode; trip?: { name: string; from: string; to: string }
}) {
  const c = copy[language]
  const t = translations[language]
  const [from, setFrom] = useState(initialFrom)
  const [to, setTo] = useState(initialTo)
  const [saved] = useState(storedAnimationSettings)
  const [duration, setDuration] = useState(saved.duration)
  const [format, setFormat] = useState(saved.format)
  const [mapView, setMapView] = useState<'map' | 'globe'>(saved.mapView)
  const [camera, setCamera] = useState(saved.camera)
  const [windowMode, setWindowMode] = useState(saved.windowMode)
  const [attachZoomMode, setAttachZoomMode] = useState(saved.attachZoomMode)
  const [fixedZoom, setFixedZoom] = useState(saved.fixedZoom)
  const activeFixedZoom = camera === 'attach' && attachZoomMode === 'fixed' ? fixedZoom : undefined
  const [customBefore, setCustomBefore] = useState(saved.customBefore)
  const [customAfter, setCustomAfter] = useState(saved.customAfter)
  const [windowUnit, setWindowUnit] = useState(saved.windowUnit)
  const [flightLeadHours, setFlightLeadHours] = useState(saved.flightLeadHours)
  const [maxFlightPercent, setMaxFlightPercent] = useState(saved.maxFlightPercent)
  const [playing, setPlaying] = useState(false)
  const [progress, setProgress] = useState(0)
  const progressRef = useRef(0)
  const [showHeading, setShowHeading] = useState(saved.showHeading)
  const [showDistance, setShowDistance] = useState(saved.showDistance)
  const [showTransport, setShowTransport] = useState(saved.showTransport)
  const [exportOpen, setExportOpen] = useState(false)
  const tripTitle = trip && from === trip.from && to === trip.to ? trip.name : undefined
  const points = useMemo(() => selectTimelineRange(dataset, from, to), [dataset, from, to])
  const { journey: baseJourney, loading, error, retry } = usePlaybackPreparation(points, dataset.points, `${from}:${to}`)
  const journey = useMemo(() => maxFlightPercent === defaultMaxFlightShare * 100 ? baseJourney : retimePlayback(baseJourney, maxFlightPercent / 100), [baseJourney, maxFlightPercent])
  const actualFlightPercent = journey.weight ? journey.flights.reduce((sum, edge) => sum + edge.endWeight - edge.startWeight, 0) / journey.weight * 100 : 0
  useEffect(() => {
    try { localStorage.setItem(animationSettingsKey, JSON.stringify({ duration, format, mapView, camera, windowMode, attachZoomMode, fixedZoom, customBefore, customAfter, windowUnit, flightLeadHours, maxFlightPercent, showHeading, showDistance, showTransport })) } catch { /* Storage may be disabled. */ }
  }, [duration, format, mapView, camera, windowMode, attachZoomMode, fixedZoom, customBefore, customAfter, windowUnit, flightLeadHours, maxFlightPercent, showHeading, showDistance, showTransport])
  const timing = playbackTiming(progress, Number(duration))
  const journeyProgress = timing.journeyProgress
  const frame = useMemo(() => samplePlayback(journey, journeyProgress, mapView === 'globe'), [journey, journeyProgress, mapView])
  const periodDays = Math.max(1, (Date.parse(to) - Date.parse(from)) / 86_400_000 + 1)
  const autoWindow = useMemo(() => automaticFollowWindow(periodDays, Number(duration) - 2), [periodDays, duration])
  const cameraOptions = useMemo(() => ({ ...(windowMode === 'auto' ? autoWindow : { beforeDays: customBefore / 24, afterDays: customAfter / 24, exact: true, flightLeadHours }),
    playbackSeconds: Math.max(1, Number(duration) - 2), anticipationSeconds: 1 }), [windowMode, autoWindow, customBefore, customAfter, duration, flightLeadHours])
  const videoOptions = useMemo(() => ({ duration: Number(duration), camera, windowMode, cameraWindow: cameraOptions, fixedZoom: activeFixedZoom, mapView }), [duration, camera, windowMode, cameraOptions, activeFixedZoom, mapView])
  const timeDivisor = windowUnit === 'days' ? 24 : 1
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
        {baseJourney.flights.length > 0 && baseJourney.flights.length < baseJourney.edges.length && <label className="animate-zoom-slider animate-flight-share">
          <span>{c.flightShare}<output>{maxFlightPercent} %</output></span>
          <input type="range" min="1" max="95" step="1" value={maxFlightPercent} aria-label={c.flightShare} aria-valuetext={`${maxFlightPercent} %`} onChange={event => { resetPlayback(); setMaxFlightPercent(Number(event.target.value)) }} />
          <small>{c.flightShareHint} {language === 'nb' ? 'Faktisk flyandel' : 'Actual flight share'}: {actualFlightPercent.toFixed(1)} %</small>
        </label>}
        <Choice label={c.mapView} value={mapView} onChange={value => { setPlaying(false); setMapView(value as 'map' | 'globe') }} options={[{ value: 'map', label: c.map, icon: 'map' }, { value: 'globe', label: c.globe, icon: 'globe' }]} />
        <Choice label={c.camera} value={camera} onChange={setCamera} options={[{ value: 'overview', label: c.overview }, { value: 'follow', label: c.follow }, { value: 'attach', label: c.hardAttach }]} />
        {camera === 'attach' && <div className="animate-attach-zoom">
          <Choice label={c.zoom} value={attachZoomMode} onChange={setAttachZoomMode} options={[{ value: 'window', label: c.dailyZoom }, { value: 'fixed', label: c.fixed }]} />
          {attachZoomMode === 'fixed' && <label className="animate-zoom-slider"><span>{c.zoom}<output>{fixedZoom.toFixed(1)}</output></span><input type="range" min="3" max="16" step="0.1" value={fixedZoom} aria-label={`${c.hardAttach} ${c.zoom}`} onChange={event => setFixedZoom(Number(event.target.value))} /><span className="animate-zoom-scale"><span>{c.further}</span><span>{c.closer}</span></span></label>}
        </div>}
        {camera !== 'overview' && activeFixedZoom === undefined && <div className="animate-camera-window">
          <Choice label={c.window} value={windowMode} onChange={setWindowMode} options={[{ value: 'auto', label: c.auto }, { value: 'custom', label: c.custom }]} />
          {windowMode === 'custom' ? <>
            <Choice label={c.timeUnit} value={windowUnit} onChange={setWindowUnit} options={[{ value: 'hours', label: c.hours }, { value: 'days', label: c.days }]} />
            <div className="animate-dates animate-window-inputs">
              <CameraTimeField key={`before-${windowUnit}`} label={c.before} value={customBefore / timeDivisor} max={17520 / timeDivisor} onChange={value => setCustomBefore(value * timeDivisor)} />
              <CameraTimeField key={`after-${windowUnit}`} label={c.after} value={customAfter / timeDivisor} max={17520 / timeDivisor} onChange={value => setCustomAfter(value * timeDivisor)} />
            </div>
            <div className="animate-dates animate-flight-window"><CameraTimeField label={c.flightLead} value={flightLeadHours} max={720} onChange={setFlightLeadHours} /></div>
          </> : <div className="animate-camera-summary">{c.before}: {autoWindow.beforeDays < 1 ? autoWindow.beforeDays * 24 : autoWindow.beforeDays} · {c.after}: {autoWindow.beforeDays < 1 ? autoWindow.afterDays * 24 : autoWindow.afterDays} {(autoWindow.beforeDays < 1 ? c.hours : c.days).toLowerCase()}</div>}
        </div>}
        <Choice label={c.format} value={format} onChange={value => { setPlaying(false); setFormat(value) }} options={[{ value: 'landscape', label: '16:9' }, { value: 'portrait', label: '9:16' }, { value: 'square', label: '1:1' }]} />
        <div className="animate-divider" />
        <fieldset className="animate-overlays"><legend>{c.appearance}</legend>
          <label><Icon name="calendar" />{c.heading}<input type="checkbox" checked={showHeading} onChange={event => setShowHeading(event.target.checked)} /></label>
          <label><Icon name="route" />{c.distance}<input type="checkbox" checked={showDistance} onChange={event => setShowDistance(event.target.checked)} /></label>
          <label><Icon name="car" />{language === 'nb' ? 'Transportikoner' : 'Transport icons'}<input type="checkbox" checked={showTransport} onChange={event => setShowTransport(event.target.checked)} /></label>
        </fieldset>
      </aside>
      <div className="animate-preview-panel">
        <div className="animate-preview-heading"><h2>{c.preview}</h2><span>{c[format as 'landscape' | 'portrait' | 'square']} · {duration} {c.seconds}</span></div>
        <div className="animate-stage"><div className="animate-video" data-format={format} data-map-view={mapView}>
          {loading || error ? <div className="animate-empty" role={error ? 'alert' : 'status'}>{loading ? (language === 'nb' ? 'Forbereder animasjonen…' : 'Preparing animation…') : <><span>{language === 'nb' ? 'Kunne ikke forberede animasjonen.' : 'Could not prepare animation.'}</span><button type="button" onClick={retry}>{language === 'nb' ? 'Prøv igjen' : 'Retry'}</button></>}</div> : points.length > 0 ? <Suspense fallback={null}><AnimateMap journey={journey} points={points} options={videoOptions} seconds={progress * Number(duration)} dark={isDark} language={language} showTransport={showTransport} /></Suspense> : <div className="animate-empty"><Icon name="route" />{c.noPoints}</div>}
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
  </div>{exportOpen && <VideoExportDialog journey={journey} format={format as VideoFormat} filename={`Timeline-${from}_${to}`} options={{ ...videoOptions, dark: isDark, title: tripTitle, showHeading, showDistance, showTransport, periodDays, language, units: distanceUnits }} onClose={() => setExportOpen(false)} />}</section>
}
