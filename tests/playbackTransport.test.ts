import { preparePlayback } from '../src/playbackPreparation.ts'
import assert from 'node:assert/strict'
import test from 'node:test'
import { samplePlayback } from '../src/journeyPlayback.ts'
import { buildRouteSegments } from '../src/routes.ts'
import { distanceKm, parseTimeline, type TimelineActivity, type TimelinePoint, type TransportMode } from '../src/timeline.ts'
import { buildTransportStatistics, createTransportModeLookup } from '../src/transportStatistics.ts'
import { transportIconPaths, transportMarkerSvg } from '../src/transportIcons.ts'

function leg(mode?: TransportMode, extra: Partial<TimelineActivity> = {}) {
  const points: TimelinePoint[] = [0, 1].map(index => ({ id: String(index), lat: 59.9 + index * .01, lng: 10.7, timestamp: `2025-01-01T0${index}:00:00Z`, kind: 'path', label: '' }))
  if (mode) {
    const activity: TimelineActivity = { id: mode, mode, confidence: .95, startTimestamp: points[0]!.timestamp, endTimestamp: points[1]!.timestamp, distanceKm: distanceKm(points), ...extra }
    for (const point of points) point.activities = [activity]
  }
  return points
}

test('playback exposes each supported transport mode for both projections', () => {
  for (const mode of Object.keys(transportIconPaths) as TransportMode[]) {
    const points = leg(mode)
    const journey = preparePlayback(buildRouteSegments(points).segments, points)
    for (const globe of [false, true]) assert.equal(samplePlayback(journey, .5, globe)!.transport, mode)
    assert(transportMarkerSvg(mode, false).includes('r="12"'))
    assert(transportMarkerSvg(mode, true).includes('stroke="#14253a"'))
  }
})

test('raw movement and uncertain or contradictory activity metadata keep the plain point', () => {
  for (const points of [leg(), leg('road', { confidence: .2 }), leg('ferry', { confidenceLevel: 'low' })]) {
    const journey = preparePlayback(buildRouteSegments(points).segments, points)
    assert.equal(samplePlayback(journey, .5)!.transport, undefined)
  }
  const points = leg('ferry')
  for (const point of points) point.activities!.push({ ...point.activities![0]!, id: 'conflicting-car', mode: 'road' })
  assert.equal(createTransportModeLookup(points)(Date.parse(points[0]!.timestamp), Date.parse(points[1]!.timestamp), distanceKm(points)), undefined)
  const unknown = transportMarkerSvg(undefined, false)
  assert(unknown.includes('r="8"'))
  assert(!unknown.includes('<path'))
})

test('animation reads selected activity anchors outside the drawn path and rejects a missing anchor', () => {
  const points = leg('ferry')
  const path = [{ ...points[0]!, id: 'path-a', activities: undefined }, { ...points[1]!, id: 'path-b', activities: undefined }]
  const segments = [{ id: 'measured', points: path }]
  assert.equal(samplePlayback(preparePlayback(segments, [...points, ...path]), .5)!.transport, 'ferry')
  assert.equal(samplePlayback(preparePlayback(segments, [points[1]!, ...path]), .5)!.transport, undefined)
})

test('recognised flight routes retain their plane marker without activity metadata', () => {
  assert.equal(samplePlayback(preparePlayback([{ id: 'flight', transport: 'flight', points: leg() }]), .5)!.transport, 'flight')
})

test('a recorded stop before departure does not hide the next transport icon', () => {
  const anchors = leg('ferry')
  const visit: TimelinePoint = { ...anchors[0]!, id: 'visit', kind: 'visit', timestamp: '2024-12-31T22:00:00Z', endTimestamp: anchors[0]!.timestamp, activities: undefined }
  const journey = preparePlayback([{ id: 'after-stop', points: [visit, anchors[1]!] }], [visit, ...anchors])
  assert.equal(samplePlayback(journey, .5)!.transport, 'ferry')
  assert.equal(journey.edges[0]!.startAt, Date.parse(visit.timestamp))
})

test('boat and ferry records from both export formats reach statistics without inflating totals', () => {
  for (const record of [
    { startTime: '2025-01-01T00:00:00Z', endTime: '2025-01-01T01:00:00Z', activity: { start: 'geo:59.9,10.7', end: 'geo:59.91,10.7', distanceMeters: 1200, topCandidate: { type: 'BOATING', probability: .95 } } },
    { activitySegment: { startLocation: { latE7: 599000000, lngE7: 107000000 }, endLocation: { latE7: 599100000, lngE7: 107000000 }, duration: { startTimestamp: '2025-01-01T00:00:00Z', endTimestamp: '2025-01-01T01:00:00Z' }, activityType: 'IN_FERRY', distance: 1200 } },
  ]) {
    const points = parseTimeline([record])
    const route = buildRouteSegments(points)
    const stats = buildTransportStatistics(points, points, route)
    const boat = stats.all.find(row => row.category === 'ferry')!
    assert(boat.distanceKm > 0)
    assert.equal(boat.minutes, 60)
    assert(Math.abs(boat.distanceKm - route.distanceKm) < 1e-9)
    assert(Math.abs(stats.all.reduce((sum, row) => sum + row.distanceKm, 0) - route.distanceKm) < 1e-9)
    assert.deepEqual(stats.byYear['2025'], stats.all)
    assert.equal(samplePlayback(preparePlayback(route.segments, points), .5)!.transport, 'ferry')
  }
})
