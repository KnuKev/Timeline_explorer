import { useEffect, useRef, useState } from 'react'
import type { FollowView, PlaybackJourney } from './journeyPlayback'
import type { RouteSegment } from './routes'
import { createVideoBasemap } from './videoBasemap'
import type { Language } from './i18n'
import type { TimelinePoint, TransportMode } from './timeline'

export default function AnimateGlobe({ journey, view, frame, dark, language }: {
  journey: PlaybackJourney; view: FollowView; frame: { chunk: number; point: TimelinePoint; tail: RouteSegment; transport?: TransportMode }; dark: boolean; language: Language
}) {
  const container = useRef<HTMLDivElement>(null)
  const current = useRef({ view, frame })
  const [failed, setFailed] = useState(false)
  const renderer = useRef<{ update: () => void } | null>(null)
  useEffect(() => { current.current = { view, frame }; renderer.current?.update() }, [view, frame])
  useEffect(() => {
    const element = container.current!
    let controller = new AbortController()
    let map: ReturnType<typeof createVideoBasemap> | undefined
    let pending = false
    let drawing = false
    const update = async () => {
      pending = true
      if (drawing) return
      drawing = true
      const activeMap = map!, activeSignal = controller.signal
      try {
        while (pending && !activeSignal.aborted) {
          pending = false
          const sample = current.current
          await activeMap.draw(sample.view, { routes: [...journey.chunks.slice(0, sample.frame.chunk), sample.frame.tail], point: sample.frame.point, transport: sample.frame.transport })
        }
      } catch { if (!activeSignal.aborted) setFailed(true) }
      finally { if (activeMap === map) drawing = false }
    }
    const resize = () => {
      if (!element.clientWidth || !element.clientHeight) return
      controller.abort()
      map?.dispose()
      controller = new AbortController()
      pending = false; drawing = false
      try {
        map = createVideoBasemap(element.clientWidth, element.clientHeight, dark, controller.signal, devicePixelRatio, { mapView: 'globe', language, container: element })
        renderer.current = { update }
        setFailed(false)
        update()
      } catch { setFailed(true) }
    }
    const observer = new ResizeObserver(resize)
    observer.observe(element)
    return () => { controller.abort(); observer.disconnect(); renderer.current = null; map?.dispose() }
  }, [journey, dark, language])
  return <><div className="animate-globe" ref={container} />
    {failed && <div className="animate-empty animate-map-error" role="alert">{language === 'nb' ? 'Kunne ikke laste kloden. Prøv igjen eller velg kart.' : 'Could not load the globe. Try again or choose Map.'}</div>}
    <div className="animate-globe-credit"><a href="https://openfreemap.org/" target="_blank" rel="noreferrer">OpenFreeMap</a> · © <a href="https://openmaptiles.org/" target="_blank" rel="noreferrer">OpenMapTiles</a> · © <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">OpenStreetMap contributors</a></div>
  </>
}
