import assert from 'node:assert/strict'
import test from 'node:test'
import { globeBoundary, globeSelectionBounds } from '../src/globeSelection.ts'
import type { CountryFeature } from '../src/places.ts'

const square = (west: number, south: number, east: number, north: number) => [[[west, south], [east, south], [east, north], [west, north], [west, south]]]

test('globe area fitting uses the whole boundary even with sparse or absent observations', () => {
  const area: CountryFeature = { geometry: { type: 'MultiPolygon', coordinates: [square(4, 59, 8, 62), square(8, 61, 9, 63)] } }
  assert.deepEqual(globeSelectionBounds([{ lng: 6, lat: 60 }], area), [[4, 59], [9, 63]])
  assert.deepEqual(globeSelectionBounds([], area), [[4, 59], [9, 63]])
  assert.equal(globeBoundary(area).features.length, 1)
  assert.equal(globeBoundary().features.length, 0)
})

test('country fitting focuses on the recorded mainland without dropping remote recorded points', () => {
  const country: CountryFeature = { geometry: { type: 'MultiPolygon', coordinates: [square(-55, 2, -50, 6), square(-5, 42, 8, 51)] } }
  const original = structuredClone(country)
  assert.deepEqual(globeSelectionBounds([{ lng: 2, lat: 48 }], country, true), [[-5, 42], [8, 51]])
  assert.deepEqual(globeSelectionBounds([{ lng: 2, lat: 48 }, { lng: -52, lat: 4 }], country, true), [[-52, 4], [8, 51]])
  assert.deepEqual(country, original)
})

test('dateline boundaries retain holes and render as closed pieces without world-spanning edges', () => {
  const boundary: CountryFeature = { geometry: { type: 'Polygon', coordinates: [
    [[179, 0], [-179, 0], [-179, 3], [179, 3], [179, 0]],
    [[179.4, 1], [179.4, 2], [-179.4, 2], [-179.4, 1], [179.4, 1]],
  ] } }
  assert.deepEqual(globeSelectionBounds([{ lng: 179.5, lat: 1 }], boundary), [[179, 0], [181, 3]])
  const geometry = globeBoundary(boundary).features[0]!.geometry
  assert.equal(geometry.type, 'MultiPolygon')
  if (geometry.type !== 'MultiPolygon') return
  assert.equal(geometry.coordinates.length, 2)
  for (const polygon of geometry.coordinates) {
    assert.equal(polygon.length, 2, 'The hole must remain after clipping')
    for (const ring of polygon) {
      assert.deepEqual(ring[0], ring.at(-1))
      assert(ring.every(([lng], index) => lng! >= -180 && lng! <= 180 && (index === 0 || Math.abs(lng! - ring[index - 1]![0]!) <= 2)))
    }
  }
})

test('ordinary route bounds still choose the short range across the dateline', () => {
  assert.deepEqual(globeSelectionBounds([{ lng: 179, lat: 40 }, { lng: -179, lat: 42 }]), [[179, 40], [181, 42]])
  assert.equal(globeSelectionBounds([]), undefined)
})
