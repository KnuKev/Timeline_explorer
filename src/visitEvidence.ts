import type { TimelinePoint } from './timeline.ts'
import { buildRouteSegments } from './routes.ts'

const cache = new WeakMap<readonly TimelinePoint[], (point: TimelinePoint) => boolean>()

/** Visit evidence must never come from an overflight. Use the complete import so
 * date and quality selections cannot hide the endpoints carrying flight metadata. */
export function createVisitEvidenceLookup(allPoints: readonly TimelinePoint[]) {
  const previous = cache.get(allPoints)
  if (previous) return previous
  const intervals = new Map<string, [number, number]>()
  for (const point of allPoints) for (const activity of point.activities ?? []) {
    if (activity.mode !== 'flight') continue
    const start = Date.parse(activity.startTimestamp), end = Date.parse(activity.endTimestamp)
    if (Number.isFinite(start) && end > start) intervals.set(activity.id, [start, end])
  }
  const airborne = new Set<TimelinePoint>()
  for (const segment of buildRouteSegments(allPoints).segments) {
    if (segment.transport !== 'flight') continue
    for (const point of segment.points) airborne.add(point)
  }
  const merged: [number, number][] = []
  for (const interval of [...intervals.values()].sort((a, b) => a[0] - b[0])) {
    const last = merged.at(-1)
    if (last && interval[0] <= last[1]) last[1] = Math.max(last[1], interval[1])
    else merged.push([...interval])
  }
  const lookup = (point: TimelinePoint) => {
    // Reconstructed geometry supplies a route, never independent visit evidence.
    if (point.reconstruction) return false
    const time = Date.parse(point.timestamp)
    let left = 0, right = merged.length
    while (left < right) {
      const middle = (left + right) >>> 1
      if (merged[middle]![0] <= time) left = middle + 1
      else right = middle
    }
    const interval = merged[left - 1]
    const inside = interval && time <= interval[1]
    // A recorded stay continuing after arrival is independent ground evidence.
    if (point.kind === 'visit' && point.endTimestamp && Date.parse(point.endTimestamp) > (inside ? interval[1] : time)) return true
    return !inside && !airborne.has(point)
  }
  cache.set(allPoints, lookup)
  return lookup
}
