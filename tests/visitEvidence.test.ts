import assert from 'node:assert/strict'
import test from 'node:test'
import { parseTimeline, type TimelinePoint } from '../src/timeline.ts'
import { createVisitEvidenceLookup } from '../src/visitEvidence.ts'
import { analysePlaces, type CountryFeature } from '../src/places.ts'

const flight = { startTime: '2025-01-01T10:00:00Z', endTime: '2025-01-01T12:00:00Z', activity: { start: 'geo:50,0', end: 'geo:50,10', topCandidate: { type: 'flying' } } }
test('flight intervals exclude intermediate samples even when endpoints are outside the selection', () => {
  const points = parseTimeline([flight, { timestamp: '2025-01-01T11:00:00Z', latitudeE7: 500000000, longitudeE7: 50000000 }])
  const middle = points.find(point => point.source === 'raw')!
  const boundary: CountryFeature = { id: 'A', geometry: { type: 'Polygon', coordinates: [[[4, 49], [6, 49], [6, 51], [4, 51], [4, 49]]] } }
  const result = analysePlaces([middle], [{ name: 'Overflown city', lat: 50, lng: 5, countryCode: 'AA' }], { A: 'AA' }, [boundary], undefined, points)
  assert.deepEqual(result, { countries: [], cities: [] })
})
test('independent ground stays and ground pass-through fixes still count', () => {
  const points = parseTimeline([flight, { startTime: flight.endTime, endTime: '2025-01-02T12:00:00Z', visit: { topCandidate: { placeLocation: 'geo:50,10' } } }, { timestamp: '2025-01-02T13:00:00Z', latitudeE7: 500000000, longitudeE7: 100010000 }])
  const lookup = createVisitEvidenceLookup(points)
  assert.equal(lookup(points.find(point => point.kind === 'visit')!), true)
  assert.equal(lookup(points.at(-1)!), true)
  assert.equal(lookup(points[0]!), false)
})
test('speed-inferred flight geometry cannot become visit evidence', () => {
  const points: TimelinePoint[] = [0, 5, 10].map((lng, hour) => ({ id: String(hour), lat: 50, lng, timestamp: `2025-01-01T${10 + hour}:00:00Z`, source: 'raw', kind: 'path', label: '' }))
  const lookup = createVisitEvidenceLookup(points)
  assert(points.every(point => !lookup(point)))
})
test('reconstruction provenance survives nested flight phases and real duplicates win in either order', () => {
  const reconstructed = { ...flight, reconstruction: { flight: 'TEST', sourceFiles: ['IMG_0001.PNG'] }, timelinePath: [{ point: 'geo:50,5', time: '2025-01-01T11:00:00Z' }], segments: [flight] }
  const points = parseTimeline(reconstructed)
  assert(points.every(point => point.reconstruction?.evidence === 'photo'))
  const observed = { timestamp: '2025-01-01T11:00:00Z', latitudeE7: 500000000, longitudeE7: 50000000 }
  for (const records of [[reconstructed, observed], [observed, reconstructed]]) {
    assert.equal(parseTimeline(records).find(point => point.lng === 5)?.reconstruction, undefined)
  }
})
