import test from 'node:test'
import assert from 'node:assert/strict'
import { parseTimeline, type TimelineSourceIndex } from '../src/timeline.ts'
import { deleteTimelinePoints, editedFilename, pointIdentity, pointsAtLocation, stableEditedPoints } from '../src/timelineEdits.ts'
import { prepareTimeline } from '../src/timelineIndex.ts'
import { buildRouteSegments } from '../src/routes.ts'

function indexed(input: unknown) {
  const sources: TimelineSourceIndex = new Map()
  const points = parseTimeline(input, sources)
  assert.deepEqual(points, parseTimeline(input), 'Source tracing must not alter normal import results')
  return { points, sources }
}
const path = (lng: number, minute: number) => ({ point: `geo:59.9,${lng}`, durationMinutesOffsetFromStartTime: minute, extra: { keep: true } })

test('deletes an early rogue fix but retains the real visit to that coordinate hours later', () => {
  const input = { metadata: { name: 'hike', custom: ['keep', 17] }, semanticSegments: [{ startTime: '2025-07-01T08:00:00Z', endTime: '2025-07-01T12:00:00Z', timelinePath: [path(10.7, 0), path(10.71, 5), path(10.7, 10), path(10.71, 180)] }] }
  const original = structuredClone(input), { points, sources } = indexed(input)
  const result = deleteTimelinePoints(input, points, sources, [points[1]!.id])
  assert.deepEqual(input, original)
  assert.equal(result.points.length, 3)
  assert(result.points.some(point => point.lng === 10.71 && point.timestamp === '2025-07-01T11:00:00.000Z'))
  assert.deepEqual((result.document as typeof input).metadata, input.metadata)
  assert.deepEqual((result.document as typeof input).semanticSegments[0]!.timelinePath, [input.semanticSegments[0]!.timelinePath[0], input.semanticSegments[0]!.timelinePath[2], input.semanticSegments[0]!.timelinePath[3]])
  assert.deepEqual(parseTimeline(JSON.parse(JSON.stringify(result.document))), result.points)
})

test('removes several array entries without shifting or deleting the wrong neighbours', () => {
  const input = [{ startTime: '2025-01-01T00:00:00Z', timelinePath: Array.from({ length: 12 }, (_, i) => path(10 + i / 100, i)) }]
  const { points, sources } = indexed(input)
  const ids = [points[1]!.id, points[4]!.id, points[5]!.id, points[11]!.id]
  const edited = deleteTimelinePoints(input, points, sources, ids)
  assert.deepEqual(edited.points.map(pointIdentity), points.filter(point => !ids.includes(point.id)).map(pointIdentity))
  const stable = stableEditedPoints(edited.points, points)
  assert.deepEqual(stable.map(point => point.id), points.filter(point => !ids.includes(point.id)).map(point => point.id))
})

test('removes duplicate registrations and an overlapping activity anchor so the point cannot reappear', () => {
  const input = [{ startTime: '2025-01-01T00:00:00Z', endTime: '2025-01-01T01:00:00Z', timelinePath: [path(10, 0), path(11, 60)], activity: { start: 'geo:59.9,10', end: 'geo:59.9,11', topCandidate: { type: 'IN_VEHICLE', probability: .9 }, distanceMeters: 100000, custom: 'preserve' } }, { startTime: '2025-01-01T00:00:00Z', timelinePath: [path(10, 0)] }]
  const { points, sources } = indexed(input)
  assert.equal(sources.get(points[0]!.id)!.length, 3)
  const result = deleteTimelinePoints(input, points, sources, [points[0]!.id])
  assert.equal(result.points.length, 1)
  assert.equal(result.points[0]!.activities, undefined)
  assert.equal((result.document as typeof input)[0]!.activity!.custom, 'preserve')
  assert.equal((result.document as typeof input)[0]!.activity!.start, undefined)
})

test('supports Records.json raw points, preserving unrelated metadata and the format', () => {
  const input = { device: { model: 'test' }, locations: [0, 1, 2].map(i => ({ latitudeE7: 599000000, longitudeE7: 107000000 + i * 1000, timestampMs: String(Date.UTC(2025, 0, 1, 0, i)), accuracy: 12, custom: 'keep' })) }
  const { points, sources } = indexed(input)
  const result = deleteTimelinePoints(input, points, sources, [points[1]!.id])
  assert.deepEqual(result.document, { ...input, locations: [input.locations[0], input.locations[2]] })
})

test('supports timestamped raw root objects without removing their unrelated fields', () => {
  const input = { latitudeE7: 599000000, latE7: 599000000, longitudeE7: 107000000, lngE7: 107000000, timestamp: '2025-01-01T00:00:00Z', custom: 'keep' }
  const { points, sources } = indexed(input)
  const result = deleteTimelinePoints(input, points, sources, [points[0]!.id])
  assert.equal(result.points.length, 0)
  assert.deepEqual(result.document, { timestamp: input.timestamp, custom: 'keep' })
})

test('supports mobile and legacy semantic visits while retaining the other records', () => {
  const input = { semanticSegments: [{ startTime: '2025-01-01T00:00:00Z', endTime: '2025-01-01T02:00:00Z', visit: { topCandidate: { placeLocation: 'geo:59.9,10.7', semanticType: 'HOME', placeId: 'retained' } } }], timelineObjects: [{ placeVisit: { location: { latitudeE7: 599000000, longitudeE7: 108000000, name: 'Hotel' }, duration: { startTimestamp: '2025-01-02T00:00:00Z', endTimestamp: '2025-01-02T02:00:00Z' } } }] }
  const { points, sources } = indexed(input)
  const result = deleteTimelinePoints(input, points, sources, [points[0]!.id])
  assert.equal(result.points.length, 1)
  assert.equal(result.points[0]!.label, 'Hotel')
  assert.deepEqual((result.document as typeof input).timelineObjects, input.timelineObjects)
})

test('supports legacy activity endpoints without deleting the complete activity', () => {
  const input = { timelineObjects: [{ activitySegment: { startLocation: { latitudeE7: 599000000, longitudeE7: 107000000 }, endLocation: { latitudeE7: 599000000, longitudeE7: 108000000 }, duration: { startTimestamp: '2025-01-01T00:00:00Z', endTimestamp: '2025-01-01T01:00:00Z' }, activityType: 'WALKING', distance: 10000 } }] }
  const { points, sources } = indexed(input)
  const result = deleteTimelinePoints(input, points, sources, [points[1]!.id])
  assert.equal(result.points.length, 1)
  assert.deepEqual((result.document as typeof input).timelineObjects[0]!.activitySegment.startLocation, input.timelineObjects[0]!.activitySegment.startLocation)
})

test('rebuilds minute-run links and quality indexes from the edited source', () => {
  const input = [{ startTime: '2025-01-01T00:00:00Z', timelinePath: [path(10, 0), path(10.001, 0), path(10.002, 0), path(10.003, 0)] }]
  const { points, sources } = indexed(input)
  const result = deleteTimelinePoints(input, points, sources, [points[1]!.id])
  const stable = stableEditedPoints(result.points, points)
  assert.equal(stable[1]!.minutePathLink!.previousId, stable[0]!.id)
  assert.equal(stable[2]!.minutePathLink!.previousId, stable[1]!.id)
  assert.equal(prepareTimeline(stable).points.length, 3)
})

test('rejects stale IDs and refuses deletion that would remove a second nested observation', () => {
  const input = { locations: [{ latitudeE7: 599000000, longitudeE7: 107000000, timestamp: '2025-01-01T00:00:00Z', nested: { latitudeE7: 599100000, longitudeE7: 107100000, timestamp: '2025-01-01T01:00:00Z' } }] }
  const { points, sources } = indexed(input)
  assert.throws(() => deleteTimelinePoints(input, points, sources, ['not-a-point']), /unknown-point/)
  assert.throws(() => deleteTimelinePoints(input, points, sources, [points[0]!.id]), /unsafe-edit/)
})

test('a second applied edit works after reopening the first corrected JSON', () => {
  const input = [{ startTime: '2025-01-01T00:00:00Z', timelinePath: [path(10, 0), path(10.01, 1), path(10.02, 2)] }]
  const original = indexed(input)
  const first = deleteTimelinePoints(input, original.points, original.sources, [original.points[1]!.id])
  const reopened = JSON.parse(JSON.stringify(first.document)), second = indexed(reopened)
  const final = deleteTimelinePoints(reopened, second.points, second.sources, [second.points[0]!.id])
  assert.equal(final.points.length, 1)
  assert.equal(final.points[0]!.lng, 10.02)
  assert.equal(editedFilename('trip.json'), 'trip-edited.json')
  assert.equal(editedFilename('trip-edited.json'), 'trip-edited.json')
})

test('multiple observations can share one map dot; grouping respects the visible selection', () => {
  const input = [
    { startTime: '2025-01-01T00:00:00Z', endTime: '2025-01-01T01:00:00Z', timelinePath: [path(10, 0), path(10.01, 60)], activity: { start: 'geo:59.9,10', end: 'geo:59.9,10.01', topCandidate: { type: 'WALKING' } } },
    { startTime: '2025-01-01T01:00:00Z', visit: { topCandidate: { placeLocation: 'geo:59.9,10.01' } } },
    { startTime: '2025-01-02T00:00:00Z', timelinePath: [path(10.01, 0)] },
    { startTime: '2025-02-01T00:00:00Z', timelinePath: [path(10.01, 0)] },
  ]
  const { points, sources } = indexed(input)
  const visible = points.filter(point => point.timestamp < '2025-02')
  const selected = visible.find(point => point.lng === 10.01)!
  const sameSpot = pointsAtLocation(visible, selected)
  assert.equal(sameSpot.length, 3)
  const single = deleteTimelinePoints(input, points, sources, [selected.id])
  assert(single.points.some(point => point.lng === 10.01 && point.timestamp < '2025-02'), 'One deletion must not pretend the other observations are gone')
  const group = deleteTimelinePoints(input, points, sources, sameSpot.map(point => point.id))
  assert(!group.points.some(point => point.lng === 10.01 && point.timestamp < '2025-02'))
  assert(group.points.some(point => point.lng === 10.01 && point.timestamp >= '2025-02'), 'A later observation outside the selection must survive')
  assert.equal(parseTimeline(input).length, points.length, 'Discard can still restore the untouched source')
})

test('a selected trip bridges a deleted observation and matches the route in the corrected file', () => {
  const input = [{ startTime: '2025-07-01T08:00:00Z', timelinePath: [path(10.69, 0), path(10.7, 10), path(10.705, 15), path(10.71, 20), path(10.72, 30)] }]
  const { points, sources } = indexed(input)
  const tripIds = points.slice(1, 4).map(point => point.id)
  const deleted = points[2]!
  const sourcePreview = points.filter(point => point.id !== deleted.id)
  const tripPreview = sourcePreview.filter(point => tripIds.includes(point.id))
  const preview = buildRouteSegments(tripPreview, sourcePreview)
  assert.deepEqual(preview.segments.map(segment => segment.points.map(point => point.lng)), [[10.7, 10.71]])
  const edited = deleteTimelinePoints(input, points, sources, [deleted.id])
  const reopened = parseTimeline(JSON.parse(JSON.stringify(edited.document)))
  const identities = new Set(tripPreview.map(pointIdentity))
  const downloadedRoute = buildRouteSegments(reopened.filter(point => identities.has(pointIdentity(point))), reopened)
  assert.deepEqual(preview.segments.map(segment => segment.points.map(pointIdentity)), downloadedRoute.segments.map(segment => segment.points.map(pointIdentity)))
  assert.equal(preview.distanceKm, downloadedRoute.distanceKm)
  assert.equal(buildRouteSegments(points.slice(1, 4), points).segments[0]!.points.length, 3, 'Discard restores the original route')
})
