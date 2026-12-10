import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Map as GlobeMap, setWorkerUrl, type GeoJSONSource } from 'maplibre-gl'
import type { FeatureCollection } from 'geojson'
import type { TimelinePoint } from './timeline'
import type { RouteSegment } from './routes'
import type { CountryFeature } from './places'
import { globeBoundary, globeSelectionBounds } from './globeSelection'
import { applyDarkGlobeColors, applyGlobeLabels, globeStyleUrl } from './globeStyle'
import { globePoints, globeRoutes } from './globeGeometry'
import { createPointSpatialIndex, worldRectsForBounds } from './mapSpatial'
import { getMapColors, POINTS_MIN_ZOOM } from './mapAppearance'
import { translations, type Language } from './i18n'
import Icon from './Icon'
import 'maplibre-gl/dist/maplibre-gl.css'
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?url'

type Props = {
  active: boolean
  boundary?: CountryFeature
  countryBoundary?: boolean
  pointsOnly?: boolean
  points: TimelinePoint[]
  routeSegments: RouteSegment[]
  selectedPoint: TimelinePoint | undefined | null
  language: Language
  isDark: boolean
  onSelect: (id: string | null) => void
  onUnavailable: () => void
  selectionKey?: string
}

const empty: FeatureCollection = { type: 'FeatureCollection', features: [] }
// At a street-level scale, MapLibre uses 512-pixel world tiles and Leaflet
// uses 256. The same scale therefore has a one-level zoom offset.
const GLOBE_POINTS_MIN_ZOOM = POINTS_MIN_ZOOM - 1

function addJourneyLayers(map: GlobeMap, isDark: boolean) {
  const colors = getMapColors(isDark)
  map.setProjection({ type: 'globe' })
  map.setSky({ 'atmosphere-blend': 0 })
  if (isDark) applyDarkGlobeColors(map)
  for (const id of ['routes', 'observations', 'selected', 'area-boundary']) map.addSource(id, { type: 'geojson', data: empty })
  const labelLayer = map.getStyle().layers.find(layer => layer.type === 'symbol')?.id
  map.addLayer({ id: 'area-fill', source: 'area-boundary', type: 'fill', paint: { 'fill-color': colors.route, 'fill-opacity': isDark ? .14 : .10 } }, labelLayer)
  map.addLayer({ id: 'area-outline', source: 'area-boundary', type: 'line', paint: { 'line-color': isDark ? '#94a3b8' : '#64748b', 'line-width': 1, 'line-opacity': .85 } })
  // A narrow border keeps routes readable over roads and place names.
  map.addLayer({ id: 'route-outline', source: 'routes', type: 'line', filter: ['==', ['get', 'flight'], false], layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': colors.border, 'line-width': 4.5, 'line-opacity': .8 } })
  map.addLayer({ id: 'ground', source: 'routes', type: 'line', filter: ['==', ['get', 'flight'], false], layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': colors.route, 'line-width': 2.5 } })
  map.addLayer({ id: 'flights', source: 'routes', type: 'line', filter: ['==', ['get', 'flight'], true], paint: { 'line-color': colors.route, 'line-width': 2.4, 'line-dasharray': [2, 2] } })
  map.addLayer({ id: 'points', source: 'observations', type: 'circle', minzoom: GLOBE_POINTS_MIN_ZOOM, paint: { 'circle-color': colors.point, 'circle-opacity': .65, 'circle-radius': ['interpolate', ['linear'], ['zoom'], 0, 1.3, 6, 2.8, 13, 3.5] } })
  map.addLayer({ id: 'highlight', source: 'selected', type: 'circle', paint: { 'circle-color': colors.selected, 'circle-radius': 6, 'circle-stroke-width': 1.5, 'circle-stroke-color': colors.border } })
}

export default function TimelineGlobe({ active, points, routeSegments, selectedPoint, language, isDark, onSelect, onUnavailable, selectionKey, boundary, countryBoundary, pointsOnly = false }: Props) {
  const container = useRef<HTMLDivElement>(null)
  const currentDark = useRef(isDark)
  useEffect(() => { currentDark.current = isDark }, [isDark])
  const appliedDark = useRef(isDark)
  const [styleRevision, setStyleRevision] = useState(0)
  const [map, setMap] = useState<GlobeMap | null>(null)
  const t = translations[language]
  const routes = useMemo(() => globeRoutes(routeSegments), [routeSegments])
  const observationIndex = useMemo(() => createPointSpatialIndex(points), [points])
  const bounds = useMemo(() => globeSelectionBounds(points, boundary, countryBoundary), [points, boundary, countryBoundary])
  const area = useMemo(() => globeBoundary(boundary), [boundary])
  const minimumPointZoom = pointsOnly ? 0 : GLOBE_POINTS_MIN_ZOOM

  useEffect(() => {
    if (!container.current) return
    let globe: GlobeMap
    try {
      setWorkerUrl(workerUrl)
      globe = new GlobeMap({
        container: container.current,
        style: globeStyleUrl(currentDark.current),
        center: [0, 18],
        zoom: .2,
        minZoom: -1,
        maxZoom: 16,
        maxPitch: 60,
        attributionControl: false,
        trackResize: false,
      })
    } catch (error) {
      console.warn('Could not initialize globe view', error)
      onUnavailable()
      return
    }
    const lost = () => onUnavailable()
    const startupError = ({ error }: { error: { message: string } }) => {
      console.warn('Could not load globe view', error.message)
      // A failed style cannot display a map. Individual tile failures may recover.
      if (!globe.getStyle()?.sources?.openmaptiles) onUnavailable()
    }
    globe.on('webglcontextlost', lost)
    globe.on('error', startupError)
    globe.on('style.load', () => {
      addJourneyLayers(globe, appliedDark.current)
      setMap(globe)
      setStyleRevision(value => value + 1)
    })
    return () => { globe.remove() }
  }, [onUnavailable])

  const fit = useCallback((overview = false, keepCenter = false) => {
    if (!map || !active) return
    const container = map.getContainer()
    const { clientWidth: width, clientHeight: height } = container
    if (!width || !height) return
    const sidebar = container.closest('.workspace')?.querySelector('.sidebar')
    const divider = sidebar ? Math.max(0, sidebar.getBoundingClientRect().right - container.getBoundingClientRect().left) : 0
    const padding = width > 680
      ? { top: 60, bottom: 43, left: Math.min(divider + 24, width * .55), right: 62 }
      : { top: 26, bottom: Math.min(110, height * .25), left: 16, right: 16 }
    const [[west, south], [east, north]] = bounds ?? [[-180, -60], [180, 96]]
    if (overview || east - west > 135 || north - south > 100) {
      const available = Math.min(width - padding.left - padding.right, height - padding.top - padding.bottom)
      const zoom = Math.max(-1, Math.min(2.2, Math.log2(Math.max(1, available * .86) / 250)))
      map.jumpTo({
        center: keepCenter ? map.getCenter() : [(west + east) / 2, Math.max(-60, Math.min(60, (south + north) / 2))],
        zoom, padding, bearing: 0, pitch: 0,
      })
      return
    }
    if (west === east && south === north) {
      map.jumpTo({ center: [west, south], zoom: 12, padding, bearing: 0, pitch: 0 })
      return
    }
    map.fitBounds(bounds!, { padding, maxZoom: 13, duration: 0, bearing: 0, pitch: 0 })
  }, [map, bounds, active])

  const lastOverview = useRef<{ points: TimelinePoint[]; selectionKey?: string; width: number; height: number; zoom: number } | null>(null)
  useEffect(() => {
    if (!map || !active || !container.current) return
    const resize = () => {
      if (!container.current) return
      const { clientWidth: width, clientHeight: height } = container.current
      if (!width || !height) return
      const previous = lastOverview.current
      const newSelection = !previous || (selectionKey === undefined ? previous.points !== points : previous.selectionKey !== selectionKey)
      const resizeOverview = previous && (previous.width !== width || previous.height !== height) && Math.abs(map.getZoom() - previous.zoom) < .001
      map.resize()
      if (newSelection || resizeOverview) {
        fit(!boundary, !newSelection)
      }
      lastOverview.current = { points, selectionKey, width, height, zoom: newSelection || resizeOverview ? map.getZoom() : previous!.zoom }
    }
    const observer = new ResizeObserver(resize)
    observer.observe(container.current)
    resize()
    return () => observer.disconnect()
  }, [map, active, points, fit, selectionKey, boundary])

  useEffect(() => {
    if (map) applyGlobeLabels(map, language)
  }, [map, language, styleRevision])
  useEffect(() => {
    if (map?.getLayer('points')) map.setLayerZoomRange('points', minimumPointZoom, 24)
  }, [map, minimumPointZoom, styleRevision])
  useEffect(() => { map?.getSource<GeoJSONSource>('area-boundary')?.setData(area) }, [map, area, styleRevision])
  useEffect(() => { map?.getSource<GeoJSONSource>('routes')?.setData(routes) }, [map, routes, styleRevision])
  useEffect(() => {
    if (!map || !active) return
    const source = map.getSource<GeoJSONSource>('observations')
    if (!source) return
    let hasObservations = true
    const update = () => {
      const zoom = map.getZoom()
      if (zoom < minimumPointZoom) {
        if (hasObservations) source.setData(empty)
        hasObservations = false
        return
      }
      const view = map.getBounds()
      const west = view.getWest()
      const east = view.getEast() < west ? view.getEast() + 360 : view.getEast()
      const padLng = (east - west) * .1
      const padLat = (view.getNorth() - view.getSouth()) * .1
      const rects = worldRectsForBounds({
        west: west - padLng,
        east: east + padLng,
        north: view.getNorth() + padLat,
        south: view.getSouth() - padLat,
      })
      const visible = observationIndex.sample(rects, 5 / (512 * 2 ** zoom))
      source.setData(globePoints(visible))
      hasObservations = visible.length > 0
    }
    // Refresh after camera motion to avoid rebuilding the GeoJSON on every frame.
    map.on('moveend', update)
    update()
    return () => { map.off('moveend', update) }
  }, [map, active, observationIndex, styleRevision, minimumPointZoom])
  const focusedPointId = useRef<string | undefined>(undefined)
  useEffect(() => {
    map?.getSource<GeoJSONSource>('selected')?.setData(selectedPoint ? globePoints([selectedPoint]) : empty)
    if (!active) return
    if (selectedPoint && focusedPointId.current !== selectedPoint.id) map?.jumpTo({ center: [selectedPoint.lng, selectedPoint.lat] })
    focusedPointId.current = selectedPoint?.id
  }, [map, selectedPoint, active, styleRevision])
  useEffect(() => {
    if (!map) return
    const select = (event: { point: { x: number; y: number } }) => {
      if (map.getZoom() < minimumPointZoom || !map.getLayer('points')) {
        onSelect(null)
        return
      }
      const { x, y } = event.point
      const features = map.queryRenderedFeatures([[x - 8, y - 8], [x + 8, y + 8]], { layers: ['points'] })
      onSelect(features[0]?.properties.id ?? null)
    }
    map.on('click', select)
    return () => { map.off('click', select) }
  }, [map, onSelect, minimumPointZoom])
  useEffect(() => {
    if (!map || appliedDark.current === isDark) return
    appliedDark.current = isDark
    // Replaying the journey after style.load preserves routes, markers and camera.
    map.setStyle(globeStyleUrl(isDark), { diff: false })
  }, [map, isDark])

  return <>
    <div ref={container} className="globe-view" />
    {!map && <p className="globe-status" role="status">{t.loadingGlobe}</p>}
    {map && <>
      <div className="map-zoom-controls globe-zoom-controls">
        <button type="button" aria-label={t.fitSelection} title={t.fitSelection} disabled={!bounds} onClick={() => fit()}><Icon name="fit" /></button>
        <button className="map-zoom-step" type="button" aria-label={t.zoomIn} title={t.zoomIn} onClick={() => map.zoomIn()}><Icon name="plus" /></button>
        <button className="map-zoom-step" type="button" aria-label={t.zoomOut} title={t.zoomOut} onClick={() => map.zoomOut()}><Icon name="minus" /></button>
      </div>
      <span className="globe-credit"><a href="https://openfreemap.org/" target="_blank" rel="noreferrer">OpenFreeMap</a> · <a href="https://openmaptiles.org/" target="_blank" rel="noreferrer">© OpenMapTiles</a> · <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">© OpenStreetMap contributors</a></span>
    </>}
  </>
}
