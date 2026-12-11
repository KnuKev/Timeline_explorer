import { feature } from 'topojson-client'
import landAtlas from 'world-atlas/land-10m.json' with { type: 'json' }
import type { Topology } from 'topojson-specification'
import { COAST_TOLERANCE_KM, createCountryLookup } from './geography.ts'
import type { CountryFeature } from './places.ts'
import type { RouteSegment } from './routes.ts'
import { distanceKm, type TimelineActivity, type TimelinePoint } from './timeline.ts'

const MINUTE = 60_000
const MAX_SAMPLE_GAP = 30 * MINUTE
const MAX_SPEED_KMH = 100
const MIN_CORE_DISTANCE_KM = 20
const MIN_CORE_DURATION = 45 * MINUTE
const MIN_MISSING_CROSSING = 3 * 60 * MINUTE
// Natural Earth's shoreline is simplified. Require an offshore core with a
// generous margin, rather than treating a coastal road or GPS drift as a boat.
const COAST_MARGIN_KM = 10
let coast: ReturnType<typeof createCoastLookup> | undefined
type Lookup = (from: TimelinePoint, to: TimelinePoint) => boolean
const cache = new WeakMap<readonly RouteSegment[], WeakMap<readonly TimelinePoint[], Lookup>>()

function createCoastLookup() {
  const topology = landAtlas as unknown as Topology
  const land = (feature(topology, topology.objects.land) as unknown as { features: CountryFeature[] }).features
  const onLand = createCountryLookup(land, 5, 0)
  const valid = (lat: number, lng: number) => Number.isFinite(lat) && Number.isFinite(lng) && Math.abs(lat) <= 80 && Math.abs(lng) <= 180
  const surface = (lat: number, lng: number): 'land' | 'coast' | 'offshore' => {
    // Polar and invalid coordinates do not provide reliable surface evidence.
    if (!valid(lat, lng)) return 'land'
    return onLand(lat, lng) ? 'land' : onLand(lat, lng, COAST_MARGIN_KM) ? 'coast' : 'offshore'
  }
  return {
    surface,
    water: (point: TimelinePoint) => valid(point.lat, point.lng) && !onLand(point.lat, point.lng, .2),
    core: (point: Pick<TimelinePoint, 'lat' | 'lng'>) => valid(point.lat, point.lng) && !onLand(point.lat, point.lng, .5),
    terminal: (point: TimelinePoint) => {
      if (!valid(point.lat, point.lng)) return false
      if (!onLand(point.lat, point.lng)) return true
      // Quays and GPS error may put a terminal just on land. A city or airport
      // further inland is not a marine endpoint. This works on either coast.
      const latitude = COAST_TOLERANCE_KM / 111.195
      const longitude = latitude / Math.max(.1, Math.cos(point.lat * Math.PI / 180))
      return Array.from({ length: 8 }, (_, i) => i * Math.PI / 4).some(angle => !onLand(point.lat + latitude * Math.sin(angle), ((point.lng + longitude * Math.cos(angle) + 540) % 360) - 180))
    },
  }
}

type WaterEdge = { from: TimelinePoint; to: TimelinePoint; start: number; end: number; kilometers: number; offshore: boolean; coastalCore: boolean }
const measured = (point: TimelinePoint) => point.kind === 'path' && (point.source === 'raw' || point.source === 'timelinePath')

/** Recognise sustained, measured movement over open water, never a connection
 * between ports alone. The same accepted edges feed statistics and playback.
 * No place names, ferry schedules or origin/destination pairs are involved. */
export function createWaterTransportLookup(segments: readonly RouteSegment[], observations: readonly TimelinePoint[] = segments.flatMap(segment => segment.points)) {
  const existing = cache.get(segments)?.get(observations)
  if (existing) return existing
  const recognised = new WeakMap<TimelinePoint, WeakSet<TimelinePoint>>()
  const mark = (from: TimelinePoint, to: TimelinePoint) => {
    const ends = recognised.get(from) ?? new WeakSet<TimelinePoint>()
    ends.add(to); recognised.set(from, ends)
  }
  let run: WaterEdge[] = []
  const longGaps: { from: TimelinePoint; to: TimelinePoint; start: number; end: number }[] = []
  let reliableGround: { start: number; end: number }[] | undefined
  const hasReliableGroundLabel = (start: number, end: number) => {
    reliableGround ??= [...new Set(observations.flatMap(point => point.activities ?? []))]
      .filter(activity => activity.mode !== 'ferry' && activity.mode !== 'flight' && !activity.confidenceUnavailable
        && (!activity.confidenceLevel || activity.confidenceLevel === 'high')
        && (activity.confidence === undefined ? activity.confidenceLevel === 'high' : activity.confidence >= .7 && activity.confidence <= 1))
      .map(activity => ({ start: Date.parse(activity.startTimestamp), end: Date.parse(activity.endTimestamp) }))
    return reliableGround.some(activity => activity.start < end && activity.end > start)
  }
  const finish = () => {
    // Only consecutive offshore observations establish a core. Near-shore
    // movement may extend an established crossing but cannot establish one.
    let duration = 0, kilometers = 0, samples = 0, lastSample = -Infinity
    let coreStart: TimelinePoint | undefined
    let supported = false
    for (const edge of run) {
      if (!edge.offshore) { duration = 0; kilometers = 0; samples = 0; lastSample = -Infinity; coreStart = undefined; continue }
      coreStart ??= edge.from
      duration += edge.end - edge.start
      kilometers += edge.kilometers
      for (const time of [edge.start, edge.end]) {
        if (time - lastSample >= 10 * MINUTE) { samples++; lastSample = time }
      }
      if (duration >= MIN_CORE_DURATION && kilometers >= MIN_CORE_DISTANCE_KM && samples >= 4 && distanceKm([coreStart, edge.to]) >= 15) supported = true
    }
    // Shorter coastal excursions need several independently timed measurements
    // at least 500 m from land along the entire path. Do not override a reliable
    // land mode using this weaker rule. Round trips need not finish far away.
    duration = 0; kilometers = 0; samples = 0; lastSample = -Infinity; coreStart = undefined
    let coreTime = 0, excursion = 0, coastalSupported = false
    for (const edge of run) {
      if (!edge.coastalCore) { duration = 0; kilometers = 0; samples = 0; lastSample = -Infinity; coreStart = undefined; excursion = 0; continue }
      if (!coreStart) { coreStart = edge.from; coreTime = edge.start }
      duration += edge.end - edge.start; kilometers += edge.kilometers
      excursion = Math.max(excursion, distanceKm([coreStart, edge.to]))
      for (const time of [edge.start, edge.end]) if (time - lastSample >= 10 * MINUTE) { samples++; lastSample = time }
      if (duration >= 30 * MINUTE && kilometers >= 5 && samples >= 4 && excursion >= 2 && !hasReliableGroundLabel(coreTime, edge.end)) coastalSupported = true
    }
    if (supported) for (const edge of run) mark(edge.from, edge.to)
    else if (coastalSupported) for (const edge of run) if (edge.coastalCore && !hasReliableGroundLabel(edge.start, edge.end)) mark(edge.from, edge.to)
    run = []
  }
  for (const segment of segments) {
    for (let index = 1; index < segment.points.length; index++) {
      const from = segment.points[index - 1]!, to = segment.points[index]!
      if (run.length && run.at(-1)!.to !== from) finish()
      const start = Date.parse(from.timestamp), end = Date.parse(to.timestamp)
      const elapsed = end - start, kilometers = distanceKm([from, to])
      const speed = kilometers * 3_600_000 / elapsed
      if (segment.transport !== 'flight' && elapsed >= MIN_MISSING_CROSSING && elapsed <= 24 * 60 * MINUTE && kilometers >= 50 && speed >= 2 && speed <= MAX_SPEED_KMH) longGaps.push({ from, to, start, end })
      if (segment.estimated || segment.transport === 'flight' || !measured(from) || !measured(to)
        || !Number.isFinite(elapsed) || elapsed <= 0 || elapsed > MAX_SAMPLE_GAP
        || !Number.isFinite(kilometers) || kilometers * 3_600_000 / elapsed > MAX_SPEED_KMH) { finish(); continue }
      coast ??= createCoastLookup()
      // Check the whole short edge, not just two points separated by land.
      const samples = Math.max(1, Math.ceil(kilometers / .5))
      const deltaLng = ((to.lng - from.lng + 540) % 360) - 180
      let overWater = true, offshore = true, coastalCore = true
      for (let sample = 0; sample <= samples; sample++) {
        const fraction = sample / samples
        const lat = from.lat + (to.lat - from.lat) * fraction
        const lng = ((from.lng + deltaLng * fraction + 540) % 360) - 180
        const surface = coast.surface(lat, lng)
        if (surface === 'land') { overWater = false; break }
        if (surface !== 'offshore') offshore = false
        if (!coast.core({ lat, lng })) coastalCore = false
      }
      if (!overWater) { finish(); continue }
      run.push({ from, to, start, end, kilometers, offshore, coastalCore })
    }
  }
  finish()

  // A weak Google label can cover a whole crossing, including a night with no
  // GPS. Correct it only when the accepted observations independently support
  // marine movement. The label supplies continuity, never the boat evidence.
  const activities = new Map<string, { activity: TimelineActivity; start?: TimelinePoint; end?: TimelinePoint }>()
  for (const point of observations) for (const activity of point.activities ?? []) {
    const weak = activity.confidenceUnavailable === true || activity.confidence === undefined && activity.confidenceLevel !== 'high'
      || activity.confidence !== undefined && activity.confidence >= 0 && activity.confidence < .7
      || activity.confidenceLevel === 'low' || activity.confidenceLevel === 'medium'
    if (!weak || activity.mode === 'flight') continue
    const key = JSON.stringify([activity.mode, activity.startTimestamp, activity.endTimestamp])
    const entry = activities.get(key) ?? { activity }
    if (point.timestamp === activity.startTimestamp) entry.start = point
    if (point.timestamp === activity.endTimestamp) entry.end = point
    activities.set(key, entry)
  }
  const samples = [...new Set(segments.filter(segment => segment.transport !== 'flight' && !segment.estimated).flatMap(segment => segment.points.filter(measured)))]
    .map(point => ({ point, at: Date.parse(point.timestamp) })).sort((a, b) => a.at - b.at)
  const lowerBound = (time: number) => {
    let left = 0, right = samples.length
    while (left < right) { const middle = (left + right) >>> 1; if (samples[middle]!.at < time) left = middle + 1; else right = middle }
    return left
  }
  const intervals: { start: number; end: number }[] = []
  for (const { activity, start: hasStart, end: hasEnd } of activities.values()) {
    const start = Date.parse(activity.startTimestamp), end = Date.parse(activity.endTimestamp)
    if (!hasStart || !hasEnd || !Number.isFinite(start) || !Number.isFinite(end) || end - start < MIN_MISSING_CROSSING || end - start > 24 * 60 * MINUTE) continue
    coast ??= createCoastLookup()
    if (!coast.terminal(hasStart) || !coast.terminal(hasEnd)) continue
    // This continuation rule is for missing portions of a substantial sea
    // crossing. A slow coastal drive, bridge or tunnel is insufficient.
    if (!longGaps.some(gap => gap.start >= start && gap.end <= end && coast!.terminal(gap.from) && coast!.terminal(gap.to))) continue
    const water: { point: TimelinePoint; at: number }[] = []
    let coreSamples = 0, moving = false
    for (let index = lowerBound(start); index < samples.length && samples[index]!.at <= end; index++) {
      const sample = samples[index]!
      if (!coast.water(sample.point)) continue
      if (coast.core(sample.point)) coreSamples++
      const previous = water.at(-1)
      if (previous) {
        const elapsed = sample.at - previous.at, kilometers = distanceKm([previous.point, sample.point])
        const speed = kilometers * 3_600_000 / elapsed
        if (elapsed >= MINUTE && elapsed <= MAX_SAMPLE_GAP && kilometers >= .1 && speed >= 2 && speed <= MAX_SPEED_KMH) moving = true
      }
      water.push(sample)
    }
    // Spatially separate observations, a short measured movement, and a second
    // offshore fix prevent a pair of ports or one bad GPS point from qualifying.
    if (water.length >= 3 && coreSamples >= 2 && moving && distanceKm([water[0]!.point, water.at(-1)!.point]) >= 5) intervals.push({ start, end })
  }
  intervals.sort((a, b) => a.start - b.start)
  let nextInterval = 0
  for (const segment of segments) for (let index = 1; index < segment.points.length; index++) {
    const from = segment.points[index - 1]!, to = segment.points[index]!
    const start = Date.parse(from.timestamp), end = Date.parse(to.timestamp), elapsed = end - start
    while (nextInterval < intervals.length && intervals[nextInterval]!.end < start) nextInterval++
    if (segment.transport === 'flight' || elapsed <= 0 || elapsed > 24 * 60 * MINUTE || !Number.isFinite(elapsed)) continue
    let supported = false
    for (let position = nextInterval; position < intervals.length && intervals[position]!.start <= start; position++) {
      if (intervals[position]!.end >= end) { supported = true; break }
    }
    if (!supported) continue
    const kilometers = distanceKm([from, to]), speed = kilometers * 3_600_000 / elapsed
    if (!Number.isFinite(speed) || speed < 2 || speed > MAX_SPEED_KMH) continue
    // Keep urban/terminal walking outside the inferred journey. Long missing
    // connections remain estimated geometry; no new route or point is drawn.
    const marineMovement = !segment.estimated && measured(from) && measured(to) && elapsed <= MAX_SAMPLE_GAP && kilometers >= .1 && coast!.water(from) && coast!.water(to) && (coast!.core(from) || coast!.core(to))
    const missingConnection = (segment.estimated || elapsed > MAX_SAMPLE_GAP) && kilometers >= 3 && coast!.terminal(from) && coast!.terminal(to)
    if (marineMovement || missingConnection) mark(from, to)
  }
  const lookup = (from: TimelinePoint, to: TimelinePoint) => recognised.get(from)?.has(to) ?? false
  const selections = cache.get(segments) ?? new WeakMap<readonly TimelinePoint[], Lookup>()
  selections.set(observations, lookup); cache.set(segments, selections)
  return lookup
}
