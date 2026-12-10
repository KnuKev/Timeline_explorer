import type { FeatureCollection, MultiPolygon, Polygon } from 'geojson'
import type { CountryFeature } from './places'
import type { TimelinePoint } from './timeline'
import { globeCountries } from './globeGeometry'
import { longitudeNear, shortestLongitudeRange } from './mapSpatial'

type Bounds = [[number, number], [number, number]]
type Position = Pick<TimelinePoint, 'lat' | 'lng'>

export function globeBoundary(boundary?: CountryFeature): FeatureCollection {
  if (!boundary || !['Polygon', 'MultiPolygon'].includes(boundary.geometry.type)) return { type: 'FeatureCollection', features: [] }
  return globeCountries({ type: 'FeatureCollection', features: [{ type: 'Feature', properties: {}, geometry: boundary.geometry as Polygon | MultiPolygon }] })
}

export function globeSelectionBounds(points: readonly Position[], boundary?: CountryFeature, countryBoundary = false): Bounds | undefined {
  const anchor = points[0]
  const coordinateBounds = (coordinates: unknown): Bounds | undefined => {
    let west = Infinity, east = -Infinity, south = Infinity, north = -Infinity
    const visit = (value: unknown) => {
      if (!Array.isArray(value)) return
      if (typeof value[0] === 'number' && typeof value[1] === 'number') {
        const [lng, lat] = value as [number, number]
        if (!Number.isFinite(lng) || !Number.isFinite(lat)) return
        const nearby = longitudeNear(lng, anchor?.lng ?? lng)
        west = Math.min(west, nearby); east = Math.max(east, nearby)
        south = Math.min(south, lat); north = Math.max(north, lat)
      } else for (const child of value) visit(child)
    }
    visit(coordinates)
    return Number.isFinite(west) ? [[west, south], [east, north]] : undefined
  }
  if (boundary) {
    if (countryBoundary && boundary.geometry.type === 'MultiPolygon' && anchor && Array.isArray(boundary.geometry.coordinates)) {
      const candidates = boundary.geometry.coordinates.map(coordinateBounds).filter((bounds): bounds is Bounds => Boolean(bounds))
      const score = ([[west, south], [east, north]]: Bounds) => {
        const dx = Math.max(west - anchor.lng, 0, anchor.lng - east) * Math.cos(anchor.lat * Math.PI / 180)
        const dy = Math.max(south - anchor.lat, 0, anchor.lat - north)
        return dx * dx + dy * dy
      }
      candidates.sort((a, b) => score(a) - score(b))
      const result = candidates[0]
      if (result) {
        for (const point of points) {
          const lng = longitudeNear(point.lng, anchor.lng)
          result[0][0] = Math.min(result[0][0], lng); result[1][0] = Math.max(result[1][0], lng)
          result[0][1] = Math.min(result[0][1], point.lat); result[1][1] = Math.max(result[1][1], point.lat)
        }
        return result
      }
    }
    const bounds = coordinateBounds(boundary.geometry.coordinates)
    if (bounds) return bounds
  }
  if (!points.length) return
  let west = Infinity, east = -Infinity, south = Infinity, north = -Infinity
  for (const point of points) {
    west = Math.min(west, point.lng); east = Math.max(east, point.lng)
    south = Math.min(south, point.lat); north = Math.max(north, point.lat)
  }
  const [left, right] = shortestLongitudeRange(points, west, east)
  return [[left, south], [right, north]]
}
