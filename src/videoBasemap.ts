import { Map, setWorkerUrl } from 'maplibre-gl'
import 'maplibre-gl/dist/maplibre-gl.css'
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?url'
import type { FollowView } from './journeyPlayback'

export const videoMapAttribution = 'OpenFreeMap · © OpenMapTiles · © OpenStreetMap contributors'

/** Render just the current viewport, including labels, before encoding each frame. */
export function createVideoBasemap(width: number, height: number, dark: boolean, signal: AbortSignal, pixelRatio = 1) {
  setWorkerUrl(workerUrl)
  const container = document.createElement('div')
  Object.assign(container.style, { position: 'fixed', left: '-20000px', top: '0', width: `${width}px`, height: `${height}px`, pointerEvents: 'none' })
  document.body.append(container)
  let map: Map
  try {
    map = new Map({ container, style: `https://tiles.openfreemap.org/styles/${dark ? 'dark' : 'liberty'}`, interactive: false, attributionControl: false, pixelRatio, fadeDuration: 0, minZoom: -5, canvasContextAttributes: { preserveDrawingBuffer: true }, refreshExpiredTiles: false,
      // Allow the full world to fit a portrait frame without forcing a closer zoom.
      transformConstrain: (center, zoom) => ({ center, zoom }),
    })
  } catch { container.remove(); throw new Error('tiles-webgl') }
  let failure = false
  map.on('error', () => { failure = true })
  let last: FollowView | undefined
  return {
    async draw(view: FollowView) {
      signal.throwIfAborted()
      if (failure) throw new Error('tiles-load')
      if (!last || view.x !== last.x || view.y !== last.y || view.zoom !== last.zoom) {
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
          const center: [number, number] = [view.x * 360 - 180, Math.atan(Math.sinh(Math.PI * (1 - 2 * view.y))) * 180 / Math.PI]
          map.jumpTo({ center, zoom: view.zoom - 1 })
          map.triggerRepaint()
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
    dispose() { map.remove(); container.remove() },
  }
}
