import { preparePlayback } from '../src/playbackPreparation.ts'
import assert from 'node:assert/strict'
import test from 'node:test'
import { createWaterTransportLookup } from '../src/waterTransport.ts'
import { buildRouteSegments, type RouteSegment } from '../src/routes.ts'
import { samplePlayback } from '../src/journeyPlayback.ts'
import { buildTransportStatistics } from '../src/transportStatistics.ts'
import { distanceKm, type TimelineActivity, type TimelinePoint } from '../src/timeline.ts'
import { createCountryLookup } from '../src/geography.ts'

function track(coordinates: [number, number][], times = coordinates.map((_, index) => index * 30), source: TimelinePoint['source'] = 'timelinePath'): TimelinePoint[] {
  return coordinates.map(([lat, lng], index) => ({ id: String(index), lat, lng, source, timestamp: new Date(Date.UTC(2025, 5, 1) + times[index]! * 60_000).toISOString(), kind: 'path', label: '' }))
}

function sparseCrossing(confidence: number | undefined = .5) {
  const points = track([[0, -150], [0, -149.9], [0, -149.8], [0, -145]], [0, 15, 30, 960])
  const activity: TimelineActivity = { id: 'uncertain-activity', mode: 'rail', sourceType: 'IN_TRAIN', confidence, startTimestamp: points[0]!.timestamp, endTimestamp: points.at(-1)!.timestamp, distanceKm: distanceKm(points) }
  points[0]!.activities = [activity]; points.at(-1)!.activities = [activity]
  return points
}

const recognised = (points: TimelinePoint[], originals = points) => {
  const route = buildRouteSegments(points, originals)
  const lookup = createWaterTransportLookup(route.segments, points)
  return route.segments.flatMap(segment => segment.points.slice(1).map((point, index) => lookup(segment.points[index]!, point)))
}

test('unlabelled sustained movement is recognised across multiple seas and the date line', () => {
  for (const coordinates of [
    [[58.3, 9.8], [58.2, 10], [58.1, 10.2], [58, 10.4]],
    [[38, 8], [38, 8.2], [38, 8.4], [38, 8.6]],
    [[0, -150], [0, -149.8], [0, -149.6], [0, -149.4]],
    [[0, 179.6], [0, 179.8], [0, -180], [0, -179.8]],
  ] as [number, number][][]) {
    for (const source of ['raw', 'timelinePath'] as const) {
      const points = track(coordinates, undefined, source)
      assert.deepEqual(recognised(points), [true, true, true])
      const route = buildRouteSegments(points)
      const transport = buildTransportStatistics(points, points, route)
      const boat = transport.all.find(row => row.category === 'ferry')!
      assert(Math.abs(boat.distanceKm - route.distanceKm) < 1e-8)
      assert.equal(boat.minutes, 90)
      assert.deepEqual(transport.all, transport.byYear['2025'])
      for (const globe of [false, true]) assert.equal(samplePlayback(preparePlayback(route.segments, points), .5, globe)!.transport, 'ferry')
    }
  }
})

test('weak or unavailable activity labels can be corrected using marine observations around a long gap', () => {
  for (const extra of [{ confidence: .5 }, { confidence: undefined }, { confidence: 0, confidenceUnavailable: true }, { confidence: undefined, confidenceLevel: 'medium' as const }]) {
    const points = sparseCrossing()
    Object.assign(points[0]!.activities![0]!, extra)
    const snapshot = structuredClone(points)
    assert.deepEqual(recognised(points), [true, true, true])
    const route = buildRouteSegments(points)
    assert(route.segments.some(segment => segment.estimated))
    const stats = buildTransportStatistics(points, points, route)
    assert(Math.abs(stats.all.find(row => row.category === 'ferry')!.distanceKm - route.distanceKm) < 1e-8)
    assert(Math.abs(stats.all.reduce((sum, row) => sum + row.distanceKm, 0) - route.distanceKm) < 1e-8)
    assert.equal(stats.all.find(row => row.category === 'ferry')!.minutes, 960)
    const playback = preparePlayback(route.segments, points)
    assert(playback.edges.every(edge => edge.transport === 'ferry'))
    assert.deepEqual(points, snapshot)
  }
})

test('a gap between ports or semantic endpoints alone never establishes a boat', () => {
  const points = sparseCrossing()
  for (const selection of [[points[0]!, points.at(-1)!], points.map(point => ({ ...point, source: 'activity' as const }))]) {
    assert(recognised(selection).every(value => !value))
  }
  // A short observed sea leg cannot justify extending an unlabelled overnight gap.
  const unlabelled = points.map(point => ({ ...point, activities: undefined }))
  assert(recognised(unlabelled).every(value => !value))
})

test('land travel, short bridges and offshore GPS drift do not qualify', () => {
  const cases = [
    track([[52, 10], [52, 10.2], [52, 10.4], [52, 10.6]]),
    track([[55.33, 10.82], [55.33, 10.92], [55.33, 11.02], [55.33, 11.12]], [0, 10, 20, 30]),
    track([[0, -150], [0.0002, -150.0001], [0, -149.9999], [0, -150]], [0, 20, 40, 60]),
  ]
  for (const points of cases) {
    assert(recognised(points).every(value => !value))
    const activity: TimelineActivity = { id: 'weak-ground', mode: 'road', confidence: .5, startTimestamp: points[0]!.timestamp, endTimestamp: points.at(-1)!.timestamp, distanceKm: distanceKm(points) }
    points[0]!.activities = [activity]; points.at(-1)!.activities = [activity]
    assert(recognised(points).every(value => !value))
  }
})

test('high-confidence land labels are not corrected using a few marine fixes and a gap', () => {
  const points = sparseCrossing(.95)
  assert(recognised(points).every(value => !value))
  assert(preparePlayback(buildRouteSegments(points).segments, points).edges.every(edge => edge.transport === 'rail'))
})

test('aircraft speed and established flight routes cannot become boats', () => {
  const points = track([[0, -150], [0, -149.8], [0, -149.6], [0, -149.4]], [0, 1, 2, 3])
  assert(recognised(points).every(value => !value))
  const sea = sparseCrossing()
  const segments: RouteSegment[] = [{ id: 'flight', transport: 'flight', points: sea }]
  const lookup = createWaterTransportLookup(segments, sea)
  assert(sea.slice(1).every((point, index) => !lookup(sea[index]!, point)))
})

test('filtered anchors and disconnected fragments do not provide missing marine evidence', () => {
  const points = sparseCrossing()
  assert(recognised(points.slice(1), points).every(value => !value))
  const full = track([[0, -150], [0, -149.8], [0, -149.6], [0, -149.4]])
  assert(recognised([full[0]!, full[2]!, full[3]!], full).every(value => !value))
})

test('a weak crossing label with inland anchors is insufficient', () => {
  const points = sparseCrossing()
  const activity = points[0]!.activities![0]!
  const anchor: TimelinePoint = { ...points[0]!, id: 'inland', lat: 52, lng: 10, source: 'activity' }
  const observations = [anchor, ...points.slice(1)]
  const route = buildRouteSegments(points)
  const lookup = createWaterTransportLookup(route.segments, observations)
  assert.equal(anchor.activities![0], activity)
  assert(route.segments.flatMap(segment => segment.points.slice(1).map((point, index) => lookup(segment.points[index]!, point))).every(value => !value))
})

test('coastal margins share the geometry index without sharing cached answers', () => {
  const country = { id: 'square', geometry: { type: 'Polygon', coordinates: [[[0, 0], [1, 0], [1, 1], [0, 1], [0, 0]]] } }
  const lookup = createCountryLookup([country], 5, 0)
  assert.equal(lookup(.5, 1.005), undefined)
  assert.equal(lookup(.5, 1.005, 2), country)
  assert.equal(lookup(.5, 1.005, .2), undefined)
  assert.equal(lookup(.5, 1.005, 2), country)
  assert.equal(lookup(.5, 1.005), undefined)
})

test('measured boat movement does not also add walking distance to human-powered totals', () => {
  const points = track([[0, -150], [0, -149.92], [0, -149.84], [0, -149.76]])
  const activity: TimelineActivity = { id: 'walking-onboard', mode: 'walking', confidence: .95, startTimestamp: points[0]!.timestamp, endTimestamp: points.at(-1)!.timestamp, distanceKm: distanceKm(points) }
  points[0]!.activities = [activity]; points.at(-1)!.activities = [activity]
  const stats = buildTransportStatistics(points)
  assert(Math.abs(stats.all.find(row => row.category === 'ferry')!.distanceKm - distanceKm(points)) < 1e-8)
  assert.equal(stats.humanPoweredDistanceKm, 0)
  assert.equal(stats.humanPoweredByYear['2025'] ?? 0, 0)
})

test('short measured water excursions can return to their starting point despite an uncertain car label', () => {
  const points = track([[0, -150], [0, -149.97], [.03, -149.97], [0, -150]], [0, 10, 20, 30])
  const activity: TimelineActivity = { id: 'uncertain-car', mode: 'road', confidence: 0, confidenceUnavailable: true, startTimestamp: points[0]!.timestamp, endTimestamp: points.at(-1)!.timestamp, distanceKm: distanceKm(points) }
  points[0]!.activities = [activity]; points.at(-1)!.activities = [activity]
  assert.deepEqual(recognised(points), [true, true, true])
  const route = buildRouteSegments(points)
  const stats = buildTransportStatistics(points, points, route)
  assert(Math.abs(stats.all.find(row => row.category === 'ferry')!.distanceKm - route.distanceKm) < 1e-8)
  assert.equal(stats.all.find(row => row.category === 'ferry')!.minutes, 30)
  const journey = preparePlayback(route.segments, points)
  for (const globe of [false, true]) assert.equal(samplePlayback(journey, .5, globe)!.transport, 'ferry')
})

test('the shorter water-excursion rule does not override reliable land labels', () => {
  const points = track([[0, -150], [0, -149.97], [.03, -149.97], [0, -150]], [0, 10, 20, 30])
  const activity: TimelineActivity = { id: 'reliable-road', mode: 'road', confidence: .95, startTimestamp: points[0]!.timestamp, endTimestamp: points.at(-1)!.timestamp, distanceKm: distanceKm(points) }
  points[0]!.activities = [activity]; points.at(-1)!.activities = [activity]
  assert(recognised(points).every(value => !value))
  assert(preparePlayback(buildRouteSegments(points).segments, points).edges.every(edge => edge.transport === 'road'))
})
