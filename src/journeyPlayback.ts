import { distanceKm, type TimelinePoint, type TransportMode } from './timeline.ts'
import { createTransportModeLookup } from './transportStatistics.ts'
import { createWaterTransportLookup } from './waterTransport.ts'
import { globeFlightPoint } from './globeGeometry.ts'
import { projectLocation } from './mapSpatial.ts'
import type { RouteSegment } from './routes.ts'

export type AttachedCamera = { distanceKm: number; worldSpan: number }
const attachedCameraCache = new WeakMap<PlaybackJourney, { day: number; camera: AttachedCamera }>()

export type FollowCamera = { west: number; east: number; north: number; south: number }
export type JourneyPlayback = { point: TimelinePoint; tail: RouteSegment; transport?: TransportMode; follow: boolean; view?: FollowView; camera?: FollowCamera; transitionSeconds?: number; hardAttach?: boolean; attached?: AttachedCamera; fixedZoom?: number; ending?: boolean; outroProgress?: number; playing?: boolean }
type Edge = { from: TimelinePoint; to: TimelinePoint; start: number; end: number; chunk: number; index: number; order: number; flight: boolean; transport?: TransportMode; departureAt: number; startWeight: number; endWeight: number; startAt: number; endAt: number }
export type PlaybackJourney = { chunks: RouteSegment[]; edges: Edge[]; flights: Edge[]; distanceKm: number; weight: number }
export const defaultMaxFlightShare = .15
const followCameraCache = new WeakMap<PlaybackJourney, { key: string; bounds: FollowCamera }>()

/** Keep completed geometry stable; only the current short chunk changes per frame. */
export function preparePlayback(segments: readonly RouteSegment[], observations = segments.flatMap(segment => segment.points)): PlaybackJourney {
  const chunks: RouteSegment[] = []
  const edges: Edge[] = []
  let distance = 0
  const transport = createTransportModeLookup(observations)
  const waterTransport = createWaterTransportLookup(segments, observations)
  for (const segment of segments) {
    for (let start = 0; start < segment.points.length - 1; start += 256) {
      const points = segment.points.slice(start, start + 257)
      const chunk = chunks.length
      chunks.push({ ...segment, id: `playback:${segment.id}:${start}`, points })
      for (let index = 1; index < points.length; index++) {
        const from = points[index - 1]!, to = points[index]!
        const length = distanceKm([from, to])
        if (length < .000001) continue
        const startAt = Date.parse(from.timestamp), endAt = Date.parse(to.timestamp)
        const visitEnd = from.kind === 'visit' && from.endTimestamp ? Date.parse(from.endTimestamp) : NaN
        const movementStart = Number.isFinite(visitEnd) && visitEnd >= startAt && visitEnd <= endAt ? visitEnd : startAt
        edges.push({ from, to, start: distance, end: distance + length, chunk, index, order: edges.length, flight: segment.transport === 'flight', transport: waterTransport(from, to) ? 'ferry' : transport(movementStart, endAt, length, segment.transport), departureAt: Date.parse(segment.points[0]!.timestamp), startWeight: 0, endWeight: 0, startAt, endAt })
        distance += length
      }
    }
  }
  return assignPlaybackTiming({ chunks, edges, flights: [], distanceKm: distance, weight: 0 }, defaultMaxFlightShare)
}

/** Change timing without rebuilding route geometry or transport classification. */
export function retimePlayback(journey: PlaybackJourney, maxFlightShare = defaultMaxFlightShare): PlaybackJourney {
  return assignPlaybackTiming({ ...journey, edges: journey.edges.map(edge => ({ ...edge })) }, maxFlightShare)
}

// Preparation owns its edges; retiming copies them first to keep the base plan reusable.
function assignPlaybackTiming(journey: PlaybackJourney, maxFlightShare: number): PlaybackJourney {
  const share = Number.isFinite(maxFlightShare) ? Math.max(.01, Math.min(.95, maxFlightShare)) : defaultMaxFlightShare
  const flightDistance = journey.edges.reduce((total, edge) => total + (edge.flight ? edge.end - edge.start : 0), 0)
  const groundDistance = Math.max(0, journey.distanceKm - flightDistance)
  // Fly 25 times faster, subject to the chosen share of mixed-journey screen time.
  // Actual distance remains separate from timing for the distance counter.
  const flightScale = groundDistance > .000001 && flightDistance > 0
    ? Math.min(.04, groundDistance * share / ((1 - share) * flightDistance)) : .04
  let weight = 0
  for (const edge of journey.edges) {
    edge.startWeight = weight
    weight += (edge.end - edge.start) * (edge.flight ? flightScale : 1)
    edge.endWeight = weight
  }
  return { ...journey, flights: journey.edges.filter(edge => edge.flight), weight }
}

function interpolate(from: TimelinePoint, to: TimelinePoint, fraction: number): TimelinePoint {
  const delta = ((to.lng - from.lng + 540) % 360) - 180
  const lng = from.lng + delta * fraction
  // Follow the straight line in the flat map's Mercator projection.
  const startY = projectLocation(from.lat, from.lng).y
  const endY = projectLocation(to.lat, to.lng).y
  const lat = fraction === 0 ? from.lat : fraction === 1 ? to.lat
    : Math.atan(Math.sinh(Math.PI * (1 - 2 * (startY + (endY - startY) * fraction)))) * 180 / Math.PI
  return { ...from, id: 'playback-head', lat, lng: ((lng + 540) % 360) - 180,
    timestamp: new Date(Date.parse(from.timestamp) + (Date.parse(to.timestamp) - Date.parse(from.timestamp)) * fraction).toISOString() }
}

function playbackPosition(journey: PlaybackJourney, progress: number) {
  if (!journey.edges.length) return null
  const weight = Math.max(0, Math.min(1, progress)) * journey.weight
  let low = 0, high = journey.edges.length - 1
  while (low < high) {
    const mid = (low + high) >>> 1
    if (journey.edges[mid]!.endWeight < weight) low = mid + 1
    else high = mid
  }
  const edge = journey.edges[low]!
  const fraction = Math.max(0, Math.min(1, (weight - edge.startWeight) / (edge.endWeight - edge.startWeight)))
  return { edge, index: low, fraction, point: interpolate(edge.from, edge.to, fraction) }
}

export function samplePlayback(journey: PlaybackJourney, progress: number, globe = false) {
  const position = playbackPosition(journey, progress)
  if (!position) return null
  const { edge, fraction } = position
  let point = position.point
  if (globe && edge.flight) {
    const [lng, lat] = globeFlightPoint([edge.from.lng, edge.from.lat], [edge.to.lng, edge.to.lat], fraction)
    point = { ...point, lng, lat }
  }
  const chunk = journey.chunks[edge.chunk]!
  return { point, transport: edge.transport, distanceKm: edge.start + (edge.end - edge.start) * fraction, chunk: edge.chunk,
    tail: { ...chunk, points: [...chunk.points.slice(0, edge.index), point] } }
}

export type FollowWindow = { beforeDays: number; afterDays: number; settleDays?: number; arrivalHoldSeconds?: number; playbackSeconds?: number; anticipationSeconds?: number; flightLeadHours?: number; exact?: boolean }

export function automaticFollowWindow(periodDays: number, playbackSeconds = 58): FollowWindow {
  const [beforeDays, afterDays] = periodDays <= 31 ? [6 / 24, 2 / 24]
    : periodDays <= 180 ? [7, 2] : periodDays <= 366 ? [10, 3] : periodDays <= 2192 ? [7, 14] : [90, 30]
  return { beforeDays, afterDays, settleDays: 2, arrivalHoldSeconds: 1, playbackSeconds, flightLeadHours: Math.max(3, periodDays * 24 / Math.max(1, playbackSeconds)) }
}

/** Calendar window with optional local focus and a video-time hold after arrival. */
export function followCamera(journey: PlaybackJourney, progress: number, options?: FollowWindow): FollowCamera | undefined {
  const current = playbackPosition(journey, progress)
  if (!current) return
  const day = 86_400_000
  const window = options ?? automaticFollowWindow((journey.edges.at(-1)!.endAt - journey.edges[0]!.startAt) / day)
  const at = window.exact || window.flightLeadHours !== undefined ? Date.parse(current.point.timestamp) : Math.floor(Date.parse(current.point.timestamp) / day) * day + day / 2
  const anticipation = window.anticipationSeconds ?? 0
  const videoBucket = anticipation && window.playbackSeconds ? Math.floor(progress * window.playbackSeconds * 4) : 0
  const key = `${videoBucket}:${anticipation}:${at}:${window.beforeDays}:${window.afterDays}:${window.settleDays ?? 0}:${window.playbackSeconds ?? 0}:${window.flightLeadHours ?? 'none'}:${window.arrivalHoldSeconds ?? 'none'}:${window.arrivalHoldSeconds !== undefined ? progress : ''}`
  const cached = followCameraCache.get(journey)
  if (cached?.key === key) return cached.bounds
  const firstAfter = (time: number) => {
    let low = 0, high = journey.edges.length
    while (low < high) {
      const mid = (low + high) >>> 1
      if (journey.edges[mid]!.endAt < time) low = mid + 1
      else high = mid
    }
    return Math.min(low, journey.edges.length - 1)
  }
  let before = window.beforeDays, after = window.afterDays
  const periodDays = Math.max(1, (journey.edges.at(-1)!.endAt - journey.edges[0]!.startAt) / day)
  const roadTrip = window.settleDays && periodDays <= 31 && journey.distanceKm / periodDays > 40 && !journey.flights.length
  if (roadTrip) { before = Math.min(before, 1); after = Math.min(after, .5) }
  if (window.settleDays) {
    const since = at - window.settleDays * day
    let local = true, earliest = Infinity
    // Very compressed histories can cross several countries in a fraction of
    // a second. Do not dive into a local view that is already about to end.
    if (window.playbackSeconds) {
      const upcoming = playbackPosition(journey, progress + Math.max(.7, anticipation) / window.playbackSeconds)!
      const recent = playbackPosition(journey, progress - .2 / window.playbackSeconds)!
      local = distanceKm([current.point, upcoming.point]) <= 75 && distanceKm([current.point, recent.point]) <= 75
    }
    for (let i = firstAfter(since); local && i < journey.edges.length; i++) {
      const edge = journey.edges[i]!
      if (edge.startAt > at) break
      const span = edge.endAt - edge.startAt
      const from = interpolate(edge.from, edge.to, span > 0 ? Math.max(0, (since - edge.startAt) / span) : 0)
      const to = interpolate(edge.from, edge.to, span > 0 ? Math.min(1, (at - edge.startAt) / span) : 1)
      if (distanceKm([current.point, from]) > 75 || distanceKm([current.point, to]) > 75) { local = false; break }
      earliest = Math.min(earliest, Math.max(since, edge.startAt))
    }
    if (local && earliest <= at - day) {
      before = Math.min(before, window.settleDays)
      after = Math.min(after, window.settleDays)
    }
  }
  let since = at - before * day
  const until = at + after * day
  if ((window.settleDays || window.arrivalHoldSeconds !== undefined) && journey.flights.length) {
    // Once an arrival has aged out of local settling, never resurrect the
    // previous overseas leg merely because a later local drive exceeds 75 km.
    const now = Date.parse(current.point.timestamp)
    let low = 0, high = journey.flights.length
    while (low < high) {
      const mid = (low + high) >>> 1
      if (journey.flights[mid]!.endAt <= now) low = mid + 1
      else high = mid
    }
    const arrival = journey.flights[low - 1]
    if (arrival && !current.edge.flight) {
      const released = window.arrivalHoldSeconds !== undefined && window.playbackSeconds
        ? (progress - arrival.endWeight / journey.weight) * window.playbackSeconds >= window.arrivalHoldSeconds
        : window.settleDays !== undefined && now - arrival.endAt >= window.settleDays * day
      if (released) since = Math.max(since, arrival.endAt + 1)
    }
  }
  // Stop at the next flight that is still outside its departure lead time.
  // This also hides later destinations and local legs beyond that flight.
  const now = Date.parse(current.point.timestamp)
  let flightLimit = journey.edges.length
  if (window.flightLeadHours !== undefined) {
    let low = 0, high = journey.flights.length
    while (low < high) {
      const mid = (low + high) >>> 1
      if (journey.flights[mid]!.departureAt <= now + window.flightLeadHours * 3600000) low = mid + 1
      else high = mid
    }
    flightLimit = journey.flights[low]?.order ?? journey.edges.length
  }
  const firstIndex = firstAfter(since)
  const anchor = projectLocation(journey.edges[firstIndex]!.from.lat, journey.edges[firstIndex]!.from.lng).x
  let west = Infinity, east = -Infinity, north = Infinity, south = -Infinity
  const include = (point: TimelinePoint) => {
    const projected = projectLocation(point.lat, point.lng)
    const x = projected.x + Math.round(anchor - projected.x)
    west = Math.min(west, x); east = Math.max(east, x)
    north = Math.min(north, projected.y); south = Math.max(south, projected.y)
  }
  for (let i = firstIndex; i < flightLimit; i++) {
    const edge = journey.edges[i]!
    if (edge.startAt > until) break
    if (edge.endAt < since) continue
    const span = edge.endAt - edge.startAt
    include(interpolate(edge.from, edge.to, span > 0 ? Math.max(0, (since - edge.startAt) / span) : 0))
    include(interpolate(edge.from, edge.to, span > 0 ? Math.min(1, (until - edge.startAt) / span) : 1))
  }
  include(current.point)
  // Calendar time alone cannot anticipate a flight or a sparse jump when years
  // are compressed into seconds. Include the actual upcoming playback path.
  if (anticipation && window.playbackSeconds) {
    const upcoming = playbackPosition(journey, (videoBucket / 4 + anticipation) / window.playbackSeconds)!
    for (let i = current.index; i <= upcoming.index && i < flightLimit; i++) {
      if (i > current.index) include(journey.edges[i]!.from)
      if (i < upcoming.index) include(journey.edges[i]!.to)
    }
    include(upcoming.index < flightLimit ? upcoming.point : journey.edges[flightLimit]!.from)
  }
  const bounds = { west, east, north, south }
  followCameraCache.set(journey, { key, bounds })
  return bounds
}

export type FollowView = { x: number; y: number; zoom: number }

/** Hold the camera while the route window fits; otherwise pan only as needed. */
export function planFollowView(bounds: FollowCamera, current: FollowView, width: number, height: number, minZoom: number): FollowView {
  const offset = Math.round(current.x - (bounds.west + bounds.east) / 2)
  const west = bounds.west + offset, east = bounds.east + offset
  const scale = Math.min(width * .80 / (256 * Math.max(1e-9, east - west)), height * .68 / (256 * Math.max(1e-9, bounds.south - bounds.north)))
  const fitZoom = Math.max(minZoom, Math.min(12, Math.log2(scale)))
  // Half-level steps avoid chasing a slightly different zoom on each date.
  const steppedZoom = Math.max(minZoom, Math.floor(fitZoom * 2) / 2)
  const zoom = steppedZoom < current.zoom - .4 ? steppedZoom : steppedZoom > current.zoom + 1 ? steppedZoom : current.zoom
  // A larger outer frame is a dead zone: local GPS noise and repeated small
  // trips do not drag the camera along the edge of the inner framing window.
  const outerX = width * .45 / (256 * 2 ** current.zoom)
  const outerY = height * .40 / (256 * 2 ** current.zoom)
  if (zoom === current.zoom && west >= current.x - outerX && east <= current.x + outerX
    && bounds.north >= current.y - outerY && bounds.south <= current.y + outerY) return current
  // Anchor to screen-sized regions rather than re-centering every small bend.
  const gridX = width * .125 / (256 * 2 ** zoom)
  const gridY = height * .125 / (256 * 2 ** zoom)
  const x = Math.round((west + east) / 2 / gridX) * gridX
  const y = Math.round((bounds.north + bounds.south) / 2 / gridY) * gridY
  // Grid anchoring and zoom hysteresis must never crop the requested window.
  const safeZoom = Math.log2(Math.min(width * .44 / (256 * Math.max(x - west, east - x, 1e-9)), height * .38 / (256 * Math.max(y - bounds.north, bounds.south - y, 1e-9))))
  return { x, y, zoom: Math.max(minZoom, Math.min(zoom, safeZoom)) }
}

/** Keep the moving head inside a safe margin even while the planned camera lags. */
export function containFollowHead(view: FollowView, point: Pick<TimelinePoint, 'lat' | 'lng'>, width: number, height: number, minZoom: number): FollowView {
  const head = projectLocation(point.lat, point.lng)
  const dx = Math.abs(head.x + Math.round(view.x - head.x) - view.x), dy = Math.abs(head.y - view.y)
  const scale = 256 * 2 ** view.zoom
  if (dx * scale <= width * .44 && dy * scale <= height * .38) return view
  const zoom = Math.log2(Math.min(width * .40 / (256 * Math.max(dx, 1e-9)), height * .34 / (256 * Math.max(dy, 1e-9))))
  return { ...view, zoom: Math.max(minZoom, Math.min(view.zoom, zoom)) }
}

/** Daily travelled distance controls framing; pauses and disconnected gaps add no distance. */
export function attachedCamera(journey: PlaybackJourney, progress: number): AttachedCamera | undefined {
  const current = playbackPosition(journey, progress)
  if (!current) return
  const day = Math.floor(Date.parse(current.point.timestamp) / 86_400_000)
  const cached = attachedCameraCache.get(journey)
  if (cached?.day === day) return cached.camera
  const since = day * 86_400_000, until = since + 86_400_000
  let low = 0, high = journey.edges.length
  while (low < high) {
    const mid = (low + high) >>> 1
    if (journey.edges[mid]!.endAt < since) low = mid + 1
    else high = mid
  }
  let distance = 0, latitude: number | undefined
  for (let i = low; i < journey.edges.length; i++) {
    const edge = journey.edges[i]!
    if (edge.startAt >= until) break
    const span = edge.endAt - edge.startAt
    const from = span > 0 ? Math.max(0, (since - edge.startAt) / span) : 0
    const to = span > 0 ? Math.min(1, (until - edge.startAt) / span) : 1
    if (to <= from) continue
    latitude ??= interpolate(edge.from, edge.to, from).lat
    distance += (edge.end - edge.start) * (to - from)
  }
  // Show slightly less than a third of that day's travel around the head. Two kilometres
  // is the minimum context for short walks and nearly stationary days.
  const worldKm = 40075 * Math.max(.02, Math.cos((latitude ?? current.point.lat) * Math.PI / 180))
  const camera = { distanceKm: distance, worldSpan: Math.max(2, distance / 3.6) / worldKm }
  attachedCameraCache.set(journey, { day, camera })
  return camera
}

export function attachedZoom(camera: AttachedCamera, width: number, height: number, minZoom: number, fixedZoom?: number): number {
  // Reference zoom at 720 pixels on the short side keeps preview and export aligned.
  if (fixedZoom !== undefined) return Math.max(minZoom, Math.min(18, fixedZoom + Math.log2(Math.max(1, Math.min(width, height)) / 720)))
  const pixels = Math.max(1, Math.min(width * .8, height * .65))
  return Math.max(minZoom, Math.min(15, Math.log2(pixels / (256 * camera.worldSpan)) + .15))
}

/** The selected duration includes a two-second final overview. */
export function playbackTiming(progress: number, durationSeconds: number) {
  const duration = Math.max(3, durationSeconds)
  const elapsed = Math.max(0, Math.min(1, progress)) * duration
  const travelSeconds = duration - 2
  return { journeyProgress: Math.min(1, elapsed / travelSeconds), ending: elapsed >= travelSeconds,
    outroProgress: Math.max(0, Math.min(1, (elapsed - travelSeconds) / 2)), travelSeconds }
}
