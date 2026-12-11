import { Map, setWorkerUrl, type GeoJSONSource } from 'maplibre-gl'
import 'maplibre-gl/dist/maplibre-gl.css'
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?url'
import type { FollowView } from './journeyPlayback'
import type { RouteSegment } from './routes'
import type { TimelinePoint, TransportMode } from './timeline'
import type { Language } from './i18n'
import { globePoints, globeRoutes } from './globeGeometry'
import { applyDarkGlobeColors, applyGlobeLabels, globeStyleUrl } from './globeStyle'
import { getMapColors } from './mapAppearance'
import { transportIconPaths, transportMarkerImage } from './transportIcons'

export const videoMapAttribution = 'OpenFreeMap · © OpenMapTiles · © OpenStreetMap contributors'

/** Render just the current viewport, including labels, before encoding each frame. */
export function createVideoBasemap(width: number, height: number, dark: boolean, signal: AbortSignal, pixelRatio = 1, options: { mapView?: 'map' | 'globe'; language?: Language; container?: HTMLDivElement } = {}) {
  setWorkerUrl(workerUrl)
  const container = options.container ?? document.createElement('div')
  if (!options.container) {
    Object.assign(container.style, { position: 'fixed', left: '-20000px', top: '0', width: `${width}px`, height: `${height}px`, pointerEvents: 'none' })
    document.body.append(container)
  }
  let map: Map
  try {
    map = new Map({ container, style: globeStyleUrl(dark), interactive: false, attributionControl: false, pixelRatio, fadeDuration: 0, minZoom: -5, canvasContextAttributes: { preserveDrawingBuffer: true }, refreshExpiredTiles: false,
      // Allow the full world to fit a portrait frame without forcing a closer zoom.
      transformConstrain: (center, zoom) => ({ center, zoom }),
    })
  } catch { if (!options.container) container.remove(); throw new Error('tiles-webgl') }
  let failure = false
  map.on('error', () => { failure = true })
  let ready = false
  map.on('style.load', () => {
    if (options.mapView === 'globe') {
      map.setProjection({ type: 'globe' }); map.setSky({ 'atmosphere-blend': 0 })
      if (dark) applyDarkGlobeColors(map)
      applyGlobeLabels(map, options.language ?? 'en')
      const colors = getMapColors(dark)
      const empty = { type: 'FeatureCollection' as const, features: [] }
      for (const id of ['animation-routes', 'animation-tail', 'animation-head']) map.addSource(id, { type: 'geojson', data: empty })
      for (const source of ['animation-routes', 'animation-tail']) {
        map.addLayer({ id: `${source}-border`, source, type: 'line', filter: ['==', ['get', 'flight'], false], layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': colors.border, 'line-width': 5, 'line-opacity': .8 } })
        map.addLayer({ id: `${source}-ground`, source, type: 'line', filter: ['==', ['get', 'flight'], false], layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': colors.route, 'line-width': 3 } })
        map.addLayer({ id: `${source}-flights`, source, type: 'line', filter: ['==', ['get', 'flight'], true], paint: { 'line-color': colors.route, 'line-width': 3, 'line-dasharray': [2, 2] } })
      }
      for (const mode of Object.keys(transportIconPaths) as TransportMode[]) map.addImage(`transport-${mode}`, transportMarkerImage(mode, dark), { pixelRatio: 2 })
      map.addImage('transport-unknown', transportMarkerImage(undefined, dark), { pixelRatio: 2 })
      map.addLayer({ id: 'animation-head', source: 'animation-head', type: 'symbol', layout: { 'icon-image': ['concat', 'transport-', ['coalesce', ['get', 'transport'], 'unknown']], 'icon-allow-overlap': true, 'icon-ignore-placement': true, 'icon-rotation-alignment': 'viewport' } })
    }
    ready = true
  })
  let last: FollowView | undefined
  let disposed = false
  let completedCount = -1
  return {
    async draw(view: FollowView, playback?: { routes: RouteSegment[]; point: TimelinePoint; transport?: TransportMode }) {
      signal.throwIfAborted()
      if (failure) throw new Error('tiles-load')
      if (!ready) {
        await new Promise<void>((resolve, reject) => {
          const finish = (error?: Error) => { clearTimeout(timer); map.off('style.load', loaded); signal.removeEventListener('abort', aborted); if (error) reject(error); else resolve() }
          const loaded = () => finish()
          const aborted = () => finish(new DOMException('Aborted', 'AbortError'))
          const timer = setTimeout(() => finish(new Error('tiles-timeout')), 30000)
          map.once('style.load', loaded); signal.addEventListener('abort', aborted, { once: true })
        })
      }
      signal.throwIfAborted()
      if (!last || view.x !== last.x || view.y !== last.y || view.zoom !== last.zoom || playback) {
        await new Promise<void>((resolve, reject) => {
          const finish = (error?: Error) => {
            clearTimeout(timer); map.off('idle', ready); map.off('error', failed); signal.removeEventListener('abort', aborted)
            if (error) reject(error); else resolve()
          }
          const ready = () => finish()
          const failed = () => finish(new Error('tiles-load'))
          const aborted = () => finish(new DOMException('Aborted', 'AbortError'))
          const timer = setTimeout(() => finish(new Error('tiles-timeout')), 30000)
          map.once('idle', ready); map.once('error', failed); signal.addEventListener('abort', aborted, { once: true })
          if (playback && options.mapView === 'globe') {
            const completed = playback.routes.slice(0, -1)
            if (completedCount !== completed.length) {
              map.getSource<GeoJSONSource>('animation-routes')!.setData(globeRoutes(completed))
              completedCount = completed.length
            }
            map.getSource<GeoJSONSource>('animation-tail')!.setData(globeRoutes(playback.routes.slice(-1)))
            const head = globePoints([playback.point])
            if (playback.transport) head.features[0]!.properties!.transport = playback.transport
            map.getSource<GeoJSONSource>('animation-head')!.setData(head)
          }
          const center: [number, number] = [view.x * 360 - 180, Math.atan(Math.sinh(Math.PI * (1 - 2 * view.y))) * 180 / Math.PI]
          map.jumpTo({ center, zoom: view.zoom - 1 })
          map.triggerRepaint()
          // The visible preview follows the live clock; export waits for tiles.
          if (options.container) finish()
        })
        last = { ...view }
      }
      signal.throwIfAborted()
      // MapLibre may constrain the centre near the poles; use its actual transform
      // for the route too, so map and line cannot slide apart.
      const center = map.getCenter()
      const sin = Math.sin(center.lat * Math.PI / 180)
      return { canvas: map.getCanvas(), view: { x: (center.lng + 180) / 360, y: .5 - Math.log((1 + sin) / (1 - sin)) / (4 * Math.PI), zoom: map.getZoom() + 1 } }
    },
    dispose() { if (disposed) return; disposed = true; map.remove(); if (!options.container) container.remove() },
  }
}
