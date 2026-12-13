import { distanceKm } from './timeline.ts'
import { createTransportModeLookup } from './transportStatistics.ts'
import { createWaterTransportLookup } from './waterTransport.ts'
import type { RouteSegment } from './routes.ts'
import { retimePlayback, defaultMaxFlightShare, type PlaybackJourney, type Edge } from './journeyPlayback.ts'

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
  return retimePlayback({ chunks, edges, flights: [], distanceKm: distance, weight: 0 }, defaultMaxFlightShare)
}

