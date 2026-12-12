import test from 'node:test'
import assert from 'node:assert/strict'
import { parseTimeline, type TimelineSourceIndex } from '../src/timeline.ts'
import { deleteTimelinePoints, pointIdentity } from '../src/timelineEdits.ts'
import { applyTimelineChanges, captureTimelineChanges, combineChangeLogs, readChangeLog, rememberPointDeletions, withChangeLog } from '../src/timelineChanges.ts'
import { mergeTimelineFiles } from '../src/timelineMerge.ts'

const start = '2025-01-01T08:00:00Z'
const sample = (lng: number, minute: number) => ({ point: `geo:59.9,${lng}`, durationMinutesOffsetFromStartTime: minute })
const route = () => ({ startTime: start, endTime: '2025-01-01T09:00:00Z', timelinePath: [sample(10, 0), sample(11, 30), sample(12, 60)],
  activity: { start: 'geo:59.9,10', end: 'geo:59.9,12', topCandidate: { type: 'WALKING', probability: .8 }, distanceMeters: 120000 } })
const identities = (document: unknown) => parseTimeline(document).map(pointIdentity).sort()

function remove(document: unknown, lng: number) {
  const sources: TimelineSourceIndex = new Map(), points = parseTimeline(document, sources)
  const deleted = points.filter(point => point.lng === lng)
  const edited = deleteTimelinePoints(document, points, sources, deleted.map(point => point.id))
  return rememberPointDeletions(edited.document, deleted)
}

test('new app deletions travel with the downloaded JSON and survive repeated merges in either order', () => {
  const original = [route()], edited = remove(original, 11)
  const log = readChangeLog(edited)
  assert.equal(log.deletedPoints.length, 1)
  assert.equal(parseTimeline(edited).length, 2)
  for (const inputs of [[original, edited], [edited, original]]) {
    const merged = mergeTimelineFiles(...inputs as [unknown, unknown])
    assert.deepEqual(identities(merged.data), identities(edited))
    assert.deepEqual(readChangeLog(merged.data), log)
    assert.deepEqual(mergeTimelineFiles(merged.data, original).data, merged.data)
    assert.equal(merged.summary.edits?.conflicts, 0)
  }
})

test('deletions use coordinates, kind and normalized time, retaining new nearby fixes and later visits', () => {
  const edited = remove([route()], 11)
  const fresh = [{ ...route(), startTime: '2025-01-01T09:00:00+01:00', timelinePath: [
    sample(10, 0), { point: '59.900°, 11.000°', durationMinutesOffsetFromStartTime: '30' }, sample(11.001, 31), sample(11, 40), sample(12, 60),
  ] }]
  const { data } = mergeTimelineFiles(edited, fresh)
  const points = parseTimeline(data)
  assert(!points.some(point => point.lng === 11 && point.timestamp === '2025-01-01T08:30:00.000Z'))
  assert(points.some(point => point.lng === 11.001))
  assert(points.some(point => point.lng === 11 && point.timestamp === '2025-01-01T08:40:00.000Z'))
})

test('migration captures transport, confidence, position and visit-time edits without replacing fresh metadata or paths', () => {
  const original = [route()]
  const corrected = structuredClone(original)
  corrected[0]!.activity.topCandidate.type = 'IN_TRAIN'
  corrected[0]!.activity.topCandidate.probability = 1
  corrected[0]!.endTime = '2025-01-01T09:05:00Z'
  corrected[0]!.timelinePath[1] = sample(11.1, 30)
  const migration = captureTimelineChanges(original, corrected)
  assert.equal(migration.log.records.length, 1)
  assert.equal(migration.log.deletedPoints.length, 1) // the old end-time observation is still present in the measured path
  const fresh = [{ ...route(), extra: { device: 'new export' }, timelinePath: [...route().timelinePath, sample(11.5, 45)] }]
  const merged = mergeTimelineFiles(migration.document, fresh)
  const records = (merged.data as { semanticSegments: typeof fresh }).semanticSegments
  assert.equal(records.length, 1)
  assert.equal(records[0]!.activity.topCandidate.type, 'IN_TRAIN')
  assert.equal(records[0]!.activity.topCandidate.probability, 1)
  assert.equal(records[0]!.endTime, corrected[0]!.endTime)
  assert.equal(records[0]!.extra.device, 'new export')
  assert(parseTimeline(merged.data).some(point => point.lng === 11.5))
  assert(!parseTimeline(merged.data).some(point => point.lng === 11))
  assert.equal(merged.summary.edits?.conflicts, 0)
  assert.deepEqual(identities(mergeTimelineFiles(merged.data, original).data), identities(merged.data))
})

test('manual inserted flights survive migration, merge, JSON round-trip and reimport without phantom snapshots', () => {
  const original = [route()]
  const flight = { ...route(), startTime: '2025-01-02T08:00:00Z', endTime: '2025-01-02T09:00:00Z', activity: { ...route().activity, topCandidate: { type: 'FLYING', probability: 1 } }, reconstruction: { gate: 'B22', runway: '30R' } }
  const corrected = [flight, { ...route(), activity: { ...route().activity, topCandidate: { type: 'IN_TRAIN', probability: 1 } } }]
  const migration = captureTimelineChanges(original, corrected)
  const merged = mergeTimelineFiles(JSON.parse(JSON.stringify(migration.document)), original)
  assert.deepEqual(identities(merged.data), identities(corrected))
  const records = (merged.data as { semanticSegments: typeof corrected }).semanticSegments
  assert.equal(records.find(record => record.startTime === flight.startTime)?.reconstruction?.gate, 'B22')
  assert(parseTimeline(merged.data).some(point => point.activities?.some(activity => activity.mode === 'flight')))
})

test('conflicting manual transport choices remain visible as an edit conflict, without choosing a file order', () => {
  const original = [route()]
  const rail = structuredClone(original), road = structuredClone(original)
  rail[0]!.activity.topCandidate.type = 'IN_TRAIN'
  road[0]!.activity.topCandidate.type = 'IN_VEHICLE'
  const a = captureTimelineChanges(original, rail).document, b = captureTimelineChanges(original, road).document
  for (const inputs of [[a, b], [b, a]]) {
    const result = mergeTimelineFiles(...inputs as [unknown, unknown])
    assert(result.summary.edits!.conflicts > 0)
    const modes = parseTimeline(result.data).flatMap(point => point.activities?.map(activity => activity.mode) ?? [])
    assert(modes.includes('rail') && modes.includes('road'))
  }
})

test('successive corrections resolve to the final value even with the older log in the other file', () => {
  const original = [route()], rail = structuredClone(original)
  rail[0]!.activity.topCandidate.type = 'IN_TRAIN'
  const first = captureTimelineChanges(original, rail).document
  const road = structuredClone(first) as { semanticSegments: typeof rail }
  road.semanticSegments[0]!.activity.topCandidate.type = 'IN_VEHICLE'
  const second = captureTimelineChanges(first, road).document
  for (const inputs of [[first, second], [second, first]]) {
    const result = mergeTimelineFiles(...inputs as [unknown, unknown])
    const modes = parseTimeline(result.data).flatMap(point => point.activities?.map(activity => activity.mode) ?? [])
    assert(modes.every(mode => mode === 'road'))
    assert.equal(result.summary.edits?.conflicts, 0)
  }
})

test('unknown upstream corrections are retained and flagged rather than overwritten', () => {
  const original = [route()], corrected = structuredClone(original), fresh = structuredClone(original)
  corrected[0]!.activity.topCandidate.type = 'IN_TRAIN'
  fresh[0]!.activity.topCandidate.type = 'FLYING'
  const result = mergeTimelineFiles(captureTimelineChanges(original, corrected).document, fresh)
  assert(result.summary.edits!.conflicts > 0)
  assert(parseTimeline(result.data).some(point => point.activities?.some(activity => activity.mode === 'flight')))
})

test('merging preserves root metadata, logs do not become source metadata conflicts, and later deletions accumulate', () => {
  const original = { device: 'phone', semanticSegments: [route()] }
  const first = remove(original, 11), second = remove(first, 12)
  assert.equal(readChangeLog(second).deletedPoints.length, 2)
  const result = mergeTimelineFiles(second, original)
  assert.equal((result.data as { device: string }).device, 'phone')
  assert.equal(result.summary.conflicts, 0)
  assert.deepEqual(identities(result.data), identities(second))
})

test('malformed logs and dangerous property paths fail safely', () => {
  assert.throws(() => readChangeLog({ semanticSegments: [], timelineExplorerEdits: { version: 999 } }), /invalid-change-log/)
  const log = readChangeLog(captureTimelineChanges([route()], []).document)
  const unsafe = { ...log, records: [{ keys: ['test'], fields: [{ path: ['__proto__', 'polluted'], before: { present: false }, after: { present: true, value: true } }] }] }
  assert.throws(() => readChangeLog(withChangeLog([], unsafe as never)), /invalid-change-log/)
  assert.equal(({} as Record<string, unknown>).polluted, undefined)
})

test('ambiguous duplicate source records are reported by migration, and removed records stay absent', () => {
  const original = [route(), { ...route(), endTime: '2025-01-01T10:00:00Z' }]
  const corrected = [route()]
  assert.equal(captureTimelineChanges(original, corrected).ambiguous.length, 1)
  const removed = captureTimelineChanges([route()], []).document
  assert.equal(parseTimeline(mergeTimelineFiles(removed, [route()]).data).length, 0)
})

test('unsafe nested deletions preserve the data and report a conflict', () => {
  const input = { locations: [{ latitudeE7: 599000000, longitudeE7: 107000000, timestamp: start, nested: { latitudeE7: 599100000, longitudeE7: 107100000, timestamp: '2025-01-01T09:00:00Z' } }] }
  const log = { ...readChangeLog(input), deletedPoints: [pointIdentity(parseTimeline(input)[0]!)] }
  const result = applyTimelineChanges(input, log)
  assert.equal(result.conflicts, 1)
  assert.deepEqual(identities(result.document), identities(input))
  assert.deepEqual(combineChangeLogs(log, log).deletedPoints, log.deletedPoints)
})


test('corrected start times follow stable record aliases and preserve new path observations', () => {
  const original = [route()], corrected = structuredClone(original)
  corrected[0]!.startTime = '2025-01-01T08:05:00Z'
  const migration = captureTimelineChanges(original, corrected)
  assert.equal(migration.log.records[0]!.keys.length, 2)
  const fresh = [{ ...route(), extra: 'new metadata', timelinePath: [...route().timelinePath, sample(11.5, 45)] }]
  const result = mergeTimelineFiles(migration.document, fresh)
  const records = (result.data as { semanticSegments: typeof fresh }).semanticSegments
  assert.equal(records.length, 1)
  assert.equal(records[0]!.startTime, corrected[0]!.startTime)
  assert.equal(records[0]!.extra, 'new metadata')
  assert(parseTimeline(result.data).some(point => point.lng === 11.5 && point.timestamp === '2025-01-01T08:50:00.000Z'))
  assert.equal(result.summary.edits?.conflicts, 0)
})


test('raw coordinate corrections do not rewrite a different observation at the same timestamp', () => {
  const raw = { latitudeE7: 599000000, longitudeE7: 107000000, timestamp: start }
  const original = { locations: [raw] }, corrected = { locations: [{ ...raw, longitudeE7: 108000000 }] }
  const migration = captureTimelineChanges(original, corrected)
  assert.equal(migration.log.records.length, 1)
  const fresh = { locations: [raw, { ...raw, latitudeE7: 600000000 }] }
  const result = mergeTimelineFiles(migration.document, fresh)
  const points = parseTimeline(result.data)
  assert(points.some(point => point.lat === 59.9 && point.lng === 10.8))
  assert(points.some(point => point.lat === 60 && point.lng === 10.7))
  assert(!points.some(point => point.lat === 60 && point.lng === 10.8))
  assert.equal(result.summary.edits?.conflicts, 0)
})
