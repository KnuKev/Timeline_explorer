import { projectLocation } from './mapSpatial'
import { getMapColors } from './mapAppearance'
import { formatDistance, formatPlaybackDate, type DistanceUnits } from './formatting'
import { locales, type Language } from './i18n'
import type { PlaybackJourney } from './journeyPlayback'
import { videoCamera, type VideoCameraOptions } from './videoCamera'
import type { RouteSegment } from './routes'
import { createVideoBasemap, videoMapAttribution } from './videoBasemap'
import { drawTransportMarker } from './transportIcons'

export type ExportTiles = { url: string; attribution: string }
export type VideoOptions = VideoCameraOptions & { width: number; height: number; dark: boolean; title?: string; showHeading: boolean; showDistance: boolean; showTransport: boolean; periodDays: number; language: Language; units: DistanceUnits; tiles?: ExportTiles }

export function validateExportTiles(source: ExportTiles) {
  const url = new URL(source.url.replaceAll('{z}', '0').replaceAll('{x}', '0').replaceAll('{y}', '0'), location.href)
  if (url.protocol !== 'https:' && url.origin !== location.origin) throw new Error('tiles-config')
  if (/(^|\.)tile\.openstreetmap\.(org|fr)$/i.test(url.hostname) || !['{z}', '{x}', '{y}'].every(token => source.url.includes(token)) || !source.attribution.trim()) throw new Error('tiles-config')
}

type Shape = { path: Path2D; west: number; east: number; north: number; south: number; dashed?: boolean }
function pathShape(lines: readonly (readonly { lat: number; lng: number }[])[]): Shape {
  const path = new Path2D()
  let west = Infinity, east = -Infinity, north = Infinity, south = -Infinity
  for (const line of lines) {
    let previous: number | undefined
    for (let i = 0; i < line.length; i++) {
      const point = projectLocation(line[i]!.lat, line[i]!.lng)
      if (previous !== undefined) point.x += Math.round(previous - point.x)
      previous = point.x
      west = Math.min(west, point.x); east = Math.max(east, point.x); north = Math.min(north, point.y); south = Math.max(south, point.y)
      if (i === 0) path.moveTo(point.x, point.y); else path.lineTo(point.x, point.y)
    }
  }
  return { path, west, east, north, south }
}
const routeShape = (segment: RouteSegment) => ({ ...pathShape([segment.points]), dashed: segment.transport === 'flight' || segment.estimated })

/** A dedicated renderer; no screenshots of the app and no OSM tile prefetch. */
export function createVideoRenderer(canvas: HTMLCanvasElement, journey: PlaybackJourney, options: VideoOptions, signal: AbortSignal) {
  const ctx = canvas.getContext('2d', { alpha: false })!
  if (!ctx) throw new Error('canvas')
  const pixelRatio = Math.min(options.width, options.height) / 720
  const width = options.width / pixelRatio, height = options.height / pixelRatio
  canvas.width = options.width; canvas.height = options.height
  const camera = videoCamera(journey, options, width, height)
  const colors = getMapColors(options.dark)
  const globe = options.mapView === 'globe'
  const routes = globe ? [] : journey.chunks.map(routeShape)
  const tiles = globe ? undefined : options.tiles
  const basemap = tiles ? undefined : createVideoBasemap(width, height, options.dark, signal, pixelRatio, options)
  const cache = new Map<string, ImageBitmap>()
  const abort = () => signal.throwIfAborted()
  async function tile(z: number, x: number, y: number) {
    const key = `${z}/${x}/${y}`
    const found = cache.get(key)
    if (found) { cache.delete(key); cache.set(key, found); return found }
    const source = tiles!
    const url = source.url.replaceAll('{z}', String(z)).replaceAll('{x}', String(x)).replaceAll('{y}', String(y))
    const timeout = AbortSignal.timeout(20000)
    const response = await fetch(url, { signal: AbortSignal.any([signal, timeout]) })
    if (!response.ok) throw new Error('tiles-load')
    const image = await createImageBitmap(await response.blob())
    if (signal.aborted) { image.close(); abort() }
    cache.set(key, image)
    while (cache.size > 192) { const oldest = cache.keys().next().value!; cache.get(oldest)!.close(); cache.delete(oldest) }
    return image
  }
  function badge(lines: { text: string; size: number; bold?: boolean }[], x: number, y: number) {
    ctx.save()
    const maxWidth = width - 2 * x - 32
    const sizes = lines.map(line => { ctx.font = `${line.bold ? 600 : 400} ${line.size}px Roboto, sans-serif`; return Math.min(maxWidth, ctx.measureText(line.text).width) })
    const boxWidth = Math.max(...sizes) + 32, boxHeight = lines.reduce((sum, line) => sum + line.size + 8, 24)
    ctx.fillStyle = options.dark ? '#172134f2' : '#fffffff2'
    ctx.beginPath(); ctx.roundRect(x, y, boxWidth, boxHeight, 12); ctx.fill()
    let top = y + 16
    for (const line of lines) {
      ctx.font = `${line.bold ? 600 : 400} ${line.size}px Roboto, sans-serif`
      ctx.fillStyle = options.dark ? '#eef3ff' : '#202127'; ctx.textBaseline = 'top'
      ctx.fillText(line.text, x + 16, top, maxWidth); top += line.size + 8
    }
    ctx.restore()
  }
  return {
    async draw(seconds: number) {
      abort()
      const sample = camera(seconds)
      const transport = options.showTransport ? sample.frame.transport : undefined
      const background = basemap ? await basemap.draw(sample.view, globe ? { routes: [...journey.chunks.slice(0, sample.frame.chunk), sample.frame.tail], point: sample.frame.point, transport } : undefined) : undefined
      const view = background?.view ?? sample.view, frame = sample.frame
      const scale = 256 * 2 ** view.zoom
      const west = view.x - width / (2 * scale), north = view.y - height / (2 * scale)
      ctx.setTransform(pixelRatio, 0, 0, pixelRatio, 0, 0)
      ctx.fillStyle = options.dark ? '#14253a' : '#d4e7ef'; ctx.fillRect(0, 0, width, height)
      if (background) ctx.drawImage(background.canvas, 0, 0, width, height)
      if (tiles) {
        const z = Math.max(0, Math.min(16, Math.floor(view.zoom + Math.log2(pixelRatio)))), count = 2 ** z, size = scale / count
        const requests: { x: number; y: number }[] = []
        for (let y = Math.max(0, Math.floor(north * count)); y <= Math.min(count - 1, Math.floor((north + height / scale) * count)); y++) {
          for (let x = Math.floor(west * count); x <= Math.floor((west + width / scale) * count); x++) requests.push({ x, y })
        }
        // At most four concurrent requests. Wait for every visible tile before encoding.
        let cursor = 0
        await Promise.all(Array.from({ length: Math.min(4, requests.length) }, async () => {
          while (cursor < requests.length) {
            abort()
            const { x, y } = requests[cursor++]!
            const image = await tile(z, ((x % count) + count) % count, y)
            abort(); ctx.drawImage(image, (x / count - west) * scale, (y / count - north) * scale, size + .5, size + .5)
          }
        }))
      }
      function paint(shape: Shape) {
        const offset = Math.round(view.x - (shape.west + shape.east) / 2)
        if (shape.east + offset < west || shape.west + offset > west + width / scale || shape.south < north || shape.north > north + height / scale) return
        ctx.setTransform(scale * pixelRatio, 0, 0, scale * pixelRatio, (offset - west) * scale * pixelRatio, -north * scale * pixelRatio)
        ctx.lineJoin = 'round'; ctx.lineCap = 'round'
        ctx.setLineDash(shape.dashed ? [7 / scale, 7 / scale] : [])
        ctx.strokeStyle = colors.route; ctx.lineWidth = 3 / scale
        ctx.stroke(shape.path)
      }
      if (!globe) {
        for (let i = 0; i < frame.chunk; i++) paint(routes[i]!)
        paint(routeShape(frame.tail))
        ctx.setTransform(pixelRatio, 0, 0, pixelRatio, 0, 0); ctx.setLineDash([])
        const point = projectLocation(frame.point.lat, frame.point.lng)
        const px = (point.x + Math.round(view.x - point.x) - west) * scale, py = (point.y - north) * scale
        drawTransportMarker(ctx, px, py, transport, options.dark)
      }
      ctx.setTransform(pixelRatio, 0, 0, pixelRatio, 0, 0); ctx.setLineDash([])
      if (options.showHeading) {
        const date = formatPlaybackDate(frame.point, locales[options.language], options.periodDays)
        badge([...(options.title ? [{ text: options.title, size: 26, bold: true }] : []), { text: date, size: 18 }], 24, 24)
      }
      if (options.showDistance) badge([{ text: formatDistance(frame.distanceKm, locales[options.language], options.units), size: 24, bold: true }], 24, height - 98)
      const credit = tiles?.attribution ?? videoMapAttribution
      ctx.font = '13px Roboto, sans-serif'; ctx.textBaseline = 'bottom'
      const labelWidth = Math.min(width, ctx.measureText(credit).width + 16)
      ctx.fillStyle = '#ffffffed'; ctx.fillRect(width - labelWidth, height - 23, labelWidth, 23)
      ctx.fillStyle = '#535a65'; ctx.fillText(credit, width - labelWidth + 8, height - 4, labelWidth - 16)
      abort()
    },
    dispose() { basemap?.dispose(); cache.forEach(image => image.close()); cache.clear() },
  }
}
