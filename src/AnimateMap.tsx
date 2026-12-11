import { lazy, Suspense, useEffect, useMemo, useRef, useState } from 'react'
import type { PlaybackJourney } from './journeyPlayback'
import type { TimelinePoint } from './timeline'
import type { Language } from './i18n'
import { projectLocation } from './mapSpatial'
import { videoCamera, type VideoCameraOptions } from './videoCamera'
import AnimateGlobe from './AnimateGlobe'

const TimelineMap = lazy(() => import('./TimelineMap'))
const ignoreSelection = () => {}

/** Both map projections use the export camera at its 720p reference size. */
export default function AnimateMap({ journey, points, options, seconds, dark, language, showTransport }: {
  journey: PlaybackJourney; points: TimelinePoint[]; options: VideoCameraOptions; seconds: number; dark: boolean; language: Language; showTransport: boolean
}) {
  const container = useRef<HTMLDivElement>(null)
  const [size, setSize] = useState({ width: 0, height: 0 })
  useEffect(() => {
    const element = container.current!
    const measure = () => setSize(previous => previous.width === element.clientWidth && previous.height === element.clientHeight ? previous : { width: element.clientWidth, height: element.clientHeight })
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(element)
    return () => observer.disconnect()
  }, [])
  const scale = Math.min(size.width, size.height) / 720
  const clock = useMemo(() => scale > 0 && journey.edges.length ? videoCamera(journey, options, size.width / scale, size.height / scale) : undefined, [journey, options, size.width, size.height, scale])
  const sample = useMemo(() => {
    if (!scale) return undefined
    const value = clock ? clock(seconds) : { view: { ...projectLocation(points[0]!.lat, points[0]!.lng), zoom: 12 }, frame: { chunk: 0, point: points[0]!, tail: { id: 'static', points: [] } } }
    return { ...value, frame: { ...value.frame, transport: showTransport && 'transport' in value.frame ? value.frame.transport : undefined }, view: { ...value.view, zoom: value.view.zoom + Math.log2(scale) } }
  }, [clock, seconds, points, scale, showTransport])
  const completed = useMemo(() => journey.chunks.slice(0, sample?.frame.chunk ?? 0), [journey, sample?.frame.chunk])
  return <div className="animate-map-preview" ref={container}>{sample && (options.mapView === 'globe'
    ? <AnimateGlobe journey={journey} view={sample.view} frame={sample.frame} dark={dark} language={language} />
    : <Suspense fallback={null}><TimelineMap embedded points={points} routeSegments={completed} playback={{ ...sample.frame, view: sample.view, follow: false }} selectedPointId={null} language={language} isDark={dark} onSelect={ignoreSelection} /></Suspense>)}</div>
}
