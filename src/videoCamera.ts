import { attachedCamera, attachedZoom, containFollowHead, followCamera, planFollowView, playbackTiming, samplePlayback, type FollowView, type FollowWindow, type PlaybackJourney } from './journeyPlayback.ts'
import { projectLocation, shortestLongitudeRange } from './mapSpatial.ts'

export type VideoFormat = 'landscape' | 'portrait' | 'square'
export type VideoResolution = 720 | 1080
export type VideoCameraOptions = { duration: number; camera: string; windowMode: string; cameraWindow: FollowWindow; fixedZoom?: number }
export function videoSize(format: VideoFormat, resolution: VideoResolution = 720) {
  const long = resolution === 1080 ? 1920 : 1280
  return format === 'portrait' ? { width: resolution, height: long } : format === 'square' ? { width: resolution, height: resolution } : { width: long, height: resolution }
}
export const videoBitrate = (width: number, height: number) => Math.round(4_000_000 * Math.max(1, width * height / (1280 * 720)))
const mix = (from: FollowView, to: FollowView, t: number): FollowView => ({ x: from.x + (to.x + Math.round(from.x - to.x) - from.x) * t, y: from.y + (to.y - from.y) * t, zoom: from.zoom + (to.zoom - from.zoom) * t })

/** Deterministic camera clock: encoding speed never changes the finished motion. */
export function videoCamera(journey: PlaybackJourney, options: VideoCameraOptions, width: number, height: number) {
  const points = journey.chunks.flatMap(chunk => chunk.points)
  let west = Infinity, east = -Infinity, north = Infinity, south = -Infinity
  for (const point of points) { west = Math.min(west, point.lng); east = Math.max(east, point.lng) }
  const [left, right] = shortestLongitudeRange(points, west, east)
  for (const point of points) { const y = projectLocation(point.lat, point.lng).y; north = Math.min(north, y); south = Math.max(south, y) }
  const x = (left + right + 360) / 720
  const minZoom = -4
  const overview: FollowView = { x, y: (north + south) / 2, zoom: Math.max(minZoom, Math.min(15, Math.log2(Math.min(width * .8 / (256 * Math.max((right - left) / 360, 1e-9)), height * .68 / (256 * Math.max(south - north, 1e-9)))))) }
  let view = overview, target = overview, outroStart = overview, initialized = false, ending = false, nextPlan = 0
  return (seconds: number) => {
    const timing = playbackTiming(seconds / options.duration, options.duration)
    const frame = samplePlayback(journey, timing.journeyProgress)
    if (!frame) throw new Error('empty')
    if (timing.ending) {
      if (!ending) { outroStart = view; ending = true }
      const t = Math.min(1, timing.outroProgress / .85)
      view = mix(outroStart, overview, t * t * (3 - 2 * t))
    } else if (options.camera === 'follow') {
      if (options.windowMode === 'attach') {
        const daily = attachedCamera(journey, timing.journeyProgress)!
        const point = projectLocation(frame.point.lat, frame.point.lng)
        const zoom = attachedZoom(daily, width, height, minZoom, options.fixedZoom)
        view = { x: point.x + Math.round(view.x - point.x), y: point.y, zoom: initialized ? view.zoom + (zoom - view.zoom) * (1 - Math.exp(-1 / (30 * .18))) : zoom }
      } else if (seconds >= nextPlan || !initialized) {
        const bounds = followCamera(journey, timing.journeyProgress, options.cameraWindow)!
        target = planFollowView(bounds, initialized ? target : { x: (bounds.west + bounds.east) / 2, y: (bounds.north + bounds.south) / 2, zoom: minZoom }, width, height, minZoom)
        nextPlan = seconds + .5
        if (!initialized) view = target
      }
      if (options.windowMode !== 'attach') view = mix(view, target, 1 - Math.exp(-1 / (30 * .22)))
      if (options.windowMode !== 'attach') {
        const safe = containFollowHead(view, frame.point, width, height, minZoom)
        if (safe !== view) { view = safe; target = { ...target, zoom: Math.min(target.zoom, safe.zoom) } }
      }
    }
    initialized = true
    return { view, frame, timing }
  }
}
