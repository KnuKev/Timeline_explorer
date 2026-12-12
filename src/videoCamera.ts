import { attachedZoom, followCamera, planFollowView, playbackTiming, samplePlayback, type FollowView, type FollowWindow, type PlaybackJourney } from './journeyPlayback.ts'
import { projectLocation, shortestLongitudeRange } from './mapSpatial.ts'

export type VideoFormat = 'landscape' | 'portrait' | 'square'
export type VideoResolution = 720 | 1080
export type VideoCameraOptions = { duration: number; camera: string; windowMode: string; cameraWindow: FollowWindow; fixedZoom?: number; mapView?: 'map' | 'globe' }
export function videoSize(format: VideoFormat, resolution: VideoResolution = 720) {
  const long = resolution === 1080 ? 1920 : 1280
  return format === 'portrait' ? { width: resolution, height: long } : format === 'square' ? { width: resolution, height: resolution } : { width: long, height: resolution }
}
// About 1 Mbit/s at 720p and 2 Mbit/s at 1080p. Scaling less than linearly
// preserves detail at higher resolutions without multiplying the file size.
export const videoBitrate = (width: number, height: number) => Math.max(400_000, Math.round(1_000_000 * (width * height / (1280 * 720)) ** .85 / 100_000) * 100_000)
export const estimatedVideoBytes = (width: number, height: number, seconds: number) => Math.ceil(videoBitrate(width, height) * seconds / 8)
const mix = (from: FollowView, to: FollowView, t: number): FollowView => ({ x: from.x + (to.x + Math.round(from.x - to.x) - from.x) * t, y: from.y + (to.y - from.y) * t, zoom: from.zoom + (to.zoom - from.zoom) * t })

/** Fit a time window around a head that remains exactly at screen centre. */
export function attachedWindowZoom(bounds: import('./journeyPlayback').FollowCamera, point: { lat: number; lng: number }, width: number, height: number) {
  const head = projectLocation(point.lat, point.lng)
  const offset = Math.round(head.x - (bounds.west + bounds.east) / 2)
  const context = 1 / (40075 * Math.max(.02, Math.cos(point.lat * Math.PI / 180)))
  const dx = Math.max(context, Math.abs(bounds.west + offset - head.x), Math.abs(bounds.east + offset - head.x))
  const dy = Math.max(context, Math.abs(bounds.north - head.y), Math.abs(bounds.south - head.y))
  return Math.min(15, Math.log2(Math.min(width * .38 / (256 * dx), height * .32 / (256 * dy))))
}

/** One fixed-rate camera timeline for live preview, scrubbing and encoding.
 * Checkpoints make backwards seeks repeat the same motion instead of inheriting
 * the camera's future position. Rendering speed never affects the plan. */
export function videoCamera(journey: PlaybackJourney, options: VideoCameraOptions, width: number, height: number) {
  const points = journey.chunks.flatMap(chunk => chunk.points)
  let west = Infinity, east = -Infinity, north = Infinity, south = -Infinity
  for (const point of points) { west = Math.min(west, point.lng); east = Math.max(east, point.lng) }
  const [left, right] = shortestLongitudeRange(points, west, east)
  for (const point of points) { const y = projectLocation(point.lat, point.lng).y; north = Math.min(north, y); south = Math.max(south, y) }
  const minZoom = -4
  const overview: FollowView = { x: (left + right + 360) / 720, y: (north + south) / 2, zoom: Math.max(minZoom, Math.min(15, Math.log2(Math.min(width * .8 / (256 * Math.max((right - left) / 360, 1e-9)), height * .68 / (256 * Math.max(south - north, 1e-9)))))) }
  if (options.mapView === 'globe') overview.zoom = Math.max(overview.zoom, 1 + Math.log2(Math.min(width * .8, height * .68) / 250))
  const attached = options.camera === 'attach'
  const cameraWindow = { ...options.cameraWindow, playbackSeconds: options.duration - 2 }
  type State = { view: FollowView; target: FollowView; outroStart: FollowView; initialized: boolean; ending: boolean; nextPlan: number; flying: boolean }
  const initial: State = { view: overview, target: overview, outroStart: overview, initialized: false, ending: false, nextPlan: 0, flying: false }
  const checkpoints = new Map<number, State>([[-1, initial]])
  let state = initial, cursor = -1
  const sample = (seconds: number) => {
    const timing = playbackTiming(seconds / options.duration, options.duration)
    const frame = samplePlayback(journey, timing.journeyProgress, options.mapView === 'globe')
    if (!frame) throw new Error('empty')
    return { frame, timing }
  }
  const step = (tick: number) => {
    const seconds = tick / 30
    const { frame, timing } = sample(seconds)
    let { view, target, outroStart, initialized, ending, nextPlan } = state
    if (timing.ending) {
      if (!ending) { outroStart = view; ending = true }
      const t = Math.min(1, timing.outroProgress / .85)
      // Open up the final view before travelling towards the overview centre.
      const zoomT = Math.min(1, t / .7)
      const panT = Math.max(0, (t - .5) / .5)
      view = {
        ...mix(outroStart, overview, panT * panT * (3 - 2 * panT)),
        zoom: outroStart.zoom + (overview.zoom - outroStart.zoom) * zoomT * zoomT * (3 - 2 * zoomT),
      }
    } else if (options.camera !== 'overview') {
      if (seconds >= nextPlan || !initialized || state.flying !== (frame.transport === 'flight')) {
        const bounds = followCamera(journey, timing.journeyProgress, cameraWindow)!
        if (attached) {
          const zoom = options.fixedZoom === undefined ? attachedWindowZoom(bounds, frame.point, width, height)
            : attachedZoom({ worldSpan: 0, distanceKm: 0 }, width, height, minZoom, options.fixedZoom)
          target = { ...projectLocation(frame.point.lat, frame.point.lng), zoom: Math.max(minZoom, zoom) }
        } else {
          target = planFollowView(bounds, initialized ? target : { x: (bounds.west + bounds.east) / 2, y: (bounds.north + bounds.south) / 2, zoom: minZoom }, width, height, minZoom)
          if (initialized && cameraWindow.beforeDays === 0 && cameraWindow.afterDays === 0 && cameraWindow.anticipationSeconds) {
            // Widen before the upcoming path reaches the outer safety margin.
            // A zero-length calendar window should not wait for edge rescue.
            const offset = Math.round(view.x - (bounds.west + bounds.east) / 2)
            const dx = Math.max(Math.abs(bounds.west + offset - view.x), Math.abs(bounds.east + offset - view.x), 1e-9)
            const dy = Math.max(Math.abs(bounds.north - view.y), Math.abs(bounds.south - view.y), 1e-9)
            const earlyZoom = Math.floor(Math.log2(Math.min(width * .34 / (256 * dx), height * .29 / (256 * dy))) * 2) / 2
            target = { ...target, zoom: Math.max(minZoom, Math.min(target.zoom, earlyZoom)) }
          }
        }
        // Hold local framing steady while the zoom settles; flights need faster planning.
        nextPlan = seconds + (frame.transport === 'flight' ? .2 : 1.2)
        if (!initialized) view = target
      }
      const speed = .45
      view = mix(view, target, 1 - Math.exp(-1 / (30 * speed)))
      if (attached) {
        const head = projectLocation(frame.point.lat, frame.point.lng)
        view = { ...view, x: head.x + Math.round(view.x - head.x), y: head.y }
      } else {
        // Keep the head visible by moving the centre, without undoing a smooth zoom.
        const head = projectLocation(frame.point.lat, frame.point.lng)
        const scale = 256 * 2 ** view.zoom
        const dx = head.x + Math.round(view.x - head.x) - view.x
        const dy = head.y - view.y
        view = { ...view,
          x: view.x + Math.sign(dx) * Math.max(0, Math.abs(dx) - width * .44 / scale),
          y: view.y + Math.sign(dy) * Math.max(0, Math.abs(dy) - height * .38 / scale),
        }
      }
    }
    if (options.mapView === 'globe' && options.camera !== 'overview' && !timing.ending && view.zoom < 3) {
      const head = projectLocation(frame.point.lat, frame.point.lng)
      view = { ...view, x: head.x + Math.round(view.x - head.x), y: head.y }
    }
    state = { view, target, outroStart, initialized: true, ending, nextPlan, flying: frame.transport === 'flight' }
  }
  return (seconds: number) => {
    const tick = Math.round(Math.max(0, Math.min(options.duration, seconds)) * 30)
    if (tick < cursor) {
      cursor = Math.floor(tick / 30) * 30
      while (!checkpoints.has(cursor)) cursor = cursor > 0 ? cursor - 30 : -1
      state = checkpoints.get(cursor)!
    }
    while (cursor < tick) {
      step(++cursor)
      if (cursor % 30 === 0) checkpoints.set(cursor, state)
    }
    return { ...sample(tick / 30), view: state.view }
  }
}
