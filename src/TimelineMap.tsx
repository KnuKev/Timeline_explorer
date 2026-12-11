import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { CircleMarker, MapContainer, Marker, Pane, Popup, TileLayer, useMap } from 'react-leaflet'
import L from 'leaflet'
import type { GeoJsonObject } from 'geojson'
import type { CountryFeature } from './places'
import { type Language, locales, pointLabel, translations } from './i18n'
import { formatPointInterval } from './formatting'
import type { TimelinePoint } from './timeline'
import { attachedZoom, containFollowHead, planFollowView, type FollowView, type JourneyPlayback } from './journeyPlayback'
import type { RouteSegment } from './routes'
import { createPointSpatialIndex, createRouteGeometry, longitudeNear, projectLocation, shortestLongitudeRange, worldRectsForBounds } from './mapSpatial'
import { MIN_MAP_ZOOM, POINTS_MIN_ZOOM, getMapColors } from './mapAppearance'
import Icon from './Icon'
import { TRANSPORT_MARKER_SIZE, transportMarkerSvg } from './transportIcons'
import MapLandCover from './MapLandCover'
import { addSmoothWheelZoom } from './leafletWheelZoom'
import { createHeatColorRamp, createHeatKernel, drawCityHeatmap, type HeatCell } from './cityHeatmap'

type Props = {
  boundary?: CountryFeature
  countryBoundary?: boolean
  active?: boolean
  embedded?: boolean
  playback?: JourneyPlayback
  selectionKey?: string
  points: TimelinePoint[]
  routeSegments: RouteSegment[]
  pointsOnly?: boolean
  heatCells?: readonly HeatCell[]
  selectedPointId: string | null
  isDark: boolean
  language: Language
  onSelect: (id: string | null) => void
}

const WORLD_BOUNDS = L.latLngBounds([-85.05112878, -180], [85.05112878, 180])
const mercator = L.Projection.SphericalMercator
const extendedMercator = { ...mercator, MAX_LATITUDE: 89.99999 }
const viewportCenters = new WeakSet<L.LatLng>()
// A world overview below the sidebar can put the viewport center north of the
// tile grid. Keep those centers projectable while using standard Mercator for
// recorded coordinates and keeping the standard world bounds for the tiles.
const VIEWPORT_CRS = {
  ...L.CRS.EPSG3857,
  projection: {
    ...mercator,
    unproject(point: L.Point) {
      const center = mercator.unproject(point)
      if (Math.abs(center.lat) > WORLD_BOUNDS.getNorth()) viewportCenters.add(center)
      return center
    },
    project(point: L.LatLng) {
      return viewportCenters.has(point) ? extendedMercator.project(point) : mercator.project(point)
    },
  },
}
const OSM_CREDIT = '<a href="https://www.openstreetmap.org/copyright">OpenStreetMap contributors</a>'

function stopPlaybackCamera(map: L.Map) {
  // React may remove MapContainer before child passive-effect cleanup runs.
  if (map.getPane('mapPane')) map.stop()
}

class PreviewTileLayer extends L.TileLayer {
  getEvents() {
    const events = super.getEvents?.() ?? {}
    // Retain loaded tiles through each fractional frame of an attached zoom.
    // Normal grid pruning and tile-level transforms still run on viewreset.
    delete events.viewprereset
    return events
  }
}

function PreviewTiles() {
  const map = useMap()
  useEffect(() => {
    const tiles = new PreviewTileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
      minZoom: MIN_MAP_ZOOM, minNativeZoom: 0, attribution: `© ${OSM_CREDIT}`,
      updateWhenIdle: false, updateWhenZooming: true, updateInterval: 100, keepBuffer: 4,
    }).addTo(map)
    return () => { tiles.remove() }
  }, [map])
  return null
}


function hasVisibleSize(map: L.Map): boolean {
  const container = map.getContainer()
  return container.clientWidth > 0 && container.clientHeight > 0
}

function visibleWorldRects(map: L.Map, padding = 0.06) {
  const bounds = map.getBounds().pad(padding)
  return worldRectsForBounds({ west: bounds.getWest(), east: bounds.getEast(), north: bounds.getNorth(), south: bounds.getSouth() })
}

function mapPadding(map: L.Map, embedded = false): { paddingTopLeft: L.PointExpression; paddingBottomRight: L.PointExpression } {
  const container = map.getContainer()
  const mapRect = container.getBoundingClientRect()
  // Embedded previews have their own overlays and must not reserve space for
  // the application's navigation or map sidebar outside their viewport.
  if (embedded) return {
    paddingTopLeft: [Math.min(24, mapRect.width * .08), Math.min(110, mapRect.height * .28)],
    paddingBottomRight: [Math.min(24, mapRect.width * .08), Math.min(64, mapRect.height * .2)],
  }
  const sidebar = container.closest('.workspace')?.querySelector('.sidebar')?.getBoundingClientRect()
  if (mapRect.width <= 680) {
    const nav = container.closest('.app-shell')?.querySelector('.main-nav')?.getBoundingClientRect()
    const visibleHeight = Math.max(1, Math.min(sidebar?.top ?? mapRect.bottom, nav?.top ?? mapRect.bottom) - mapRect.top)
    return { paddingTopLeft: [20, Math.min(24, visibleHeight * .15)], paddingBottomRight: [56, mapRect.height - visibleHeight + Math.min(28, visibleHeight * .15)] }
  }
  if (!sidebar || sidebar.width === 0 || sidebar.height === 0) return { paddingTopLeft: [30, 70], paddingBottomRight: [50, 70] }
  return { paddingTopLeft: [Math.min(sidebar.right - mapRect.left + 24, mapRect.width * 0.55), 70], paddingBottomRight: [50, 70] }
}

const RouteLayer = memo(function RouteLayer({ segments, isDark, active, continuous = false }: { segments: RouteSegment[]; isDark: boolean; active: boolean; continuous?: boolean }) {
  const map = useMap()
  const geometry = useMemo(() => ({
    ground: createRouteGeometry(segments.filter(segment => segment.transport !== 'flight')),
    flight: createRouteGeometry(segments.filter(segment => segment.transport === 'flight')),
  }), [segments])
  useEffect(() => {
    if (!active) return
    const colors = getMapColors(isDark)
    const pane = map.getPane('timeline-routes') ?? map.createPane('timeline-routes')
    pane.style.zIndex = '390'
    const flightCasing = isDark ? L.polyline([], { pane: 'timeline-routes', color: '#13233c', weight: 5.5, opacity: 0.9, dashArray: '7 6', interactive: false, smoothFactor: 0, lineCap: 'round', lineJoin: 'round' }).addTo(map) : null
    const flightRoute = L.polyline([], { pane: 'timeline-routes', color: colors.route, weight: 2.5, opacity: 0.95, dashArray: '7 6', interactive: false, smoothFactor: 0, lineCap: 'round', lineJoin: 'round' }).addTo(map)
    const casing = isDark ? L.polyline([], { pane: 'timeline-routes', color: '#13233c', weight: 6.5, opacity: 0.9, interactive: false, smoothFactor: 0, lineCap: 'round', lineJoin: 'round' }).addTo(map) : null
    const route = L.polyline([], { pane: 'timeline-routes', color: colors.route, weight: isDark ? 3.5 : 3, opacity: 1, interactive: false, smoothFactor: 0, lineCap: 'round', lineJoin: 'round' }).addTo(map)
    const redraw = () => {
      if (!hasVisibleSize(map)) return
      const bounds = map.getBounds().pad(0.2)
      const northWest = projectLocation(bounds.getNorth(), bounds.getWest())
      const southEast = projectLocation(bounds.getSouth(), bounds.getEast())
      const visible = [{ west: northWest.x, east: southEast.x, north: northWest.y, south: southEast.y }]
      const positions = geometry.ground.visible(map.getZoom(), visible)
      const flights = geometry.flight.visible(map.getZoom(), visible)
      flightCasing?.setLatLngs(flights)
      flightRoute.setLatLngs(flights)
      casing?.setLatLngs(positions)
      route.setLatLngs(positions)
    }
    let pending = 0
    const schedule = () => {
      if (pending) return
      pending = requestAnimationFrame(() => { pending = 0; redraw() })
    }
    const events = continuous ? 'move zoom resize' : 'moveend zoomend resize'
    map.on(events, schedule)
    redraw()
    return () => {
      map.off(events, schedule)
      if (pending) cancelAnimationFrame(pending)
      flightCasing?.remove()
      flightRoute.remove()
      casing?.remove()
      route.remove()
    }
  }, [map, geometry, isDark, active, continuous])
  return null
})

// Keep the translucent area below routes, points and markers.
const AreaBoundary = memo(function AreaBoundary({ boundary, isDark, active }: {
  boundary?: CountryFeature; isDark: boolean; active: boolean
}) {
  const map = useMap()
  useEffect(() => {
    if (!boundary || !active) return
    const pane = map.getPane('area-boundary') ?? map.createPane('area-boundary')
    pane.style.zIndex = '380'
    pane.style.pointerEvents = 'none'
    const renderer = L.svg({ pane: 'area-boundary', padding: .5 })
    renderer.addTo(map)
    const color = isDark ? '#69a8ff' : '#0869e8'
    const layer = L.geoJSON({ ...boundary, type: 'Feature' } as GeoJsonObject, {
      interactive: false,
      coordsToLatLng: coords => L.latLng(coords[1]!, longitudeNear(coords[0]!, map.getCenter().lng)),
      style: { renderer, color: isDark ? '#94a3b8' : '#64748b', weight: 1, opacity: .85, fillColor: color, fillOpacity: isDark ? .14 : .10 },
    }).addTo(map)
    const refresh = () => {
      layer.clearLayers()
      layer.addData({ ...boundary, type: 'Feature' } as GeoJsonObject)
    }
    refresh()
    map.on('moveend resize', refresh)
    return () => {
      map.off('moveend resize', refresh)
      layer.remove()
      renderer.remove()
    }
  }, [map, boundary, isDark, active])
  return null
})

type PointIndex = ReturnType<typeof createPointSpatialIndex>
const PointLayer = memo(function PointLayer({ index, isDark, active, pointsOnly, heatCells }: { index: PointIndex; isDark: boolean; active: boolean; pointsOnly?: boolean; heatCells?: readonly HeatCell[] }) {
  const map = useMap()
  useEffect(() => {
    if (!active) return
    const canvas = L.DomUtil.create('canvas', 'timeline-point-canvas leaflet-zoom-animated')
    if (heatCells) canvas.classList.add('timeline-heat-canvas')
    const context = canvas.getContext('2d', { willReadFrequently: Boolean(heatCells) })
    const heatKernel = heatCells ? createHeatKernel() : undefined
    if (!context) return
    const pane = map.getPane('timeline-points') ?? map.createPane('timeline-points')
    pane.style.zIndex = '450'
    pane.appendChild(canvas)
    const heatColors = heatCells ? createHeatColorRamp(canvas) : undefined
    const colors = getMapColors(isDark)
    const minZoom = pointsOnly ? MIN_MAP_ZOOM : POINTS_MIN_ZOOM
    const radius = pointsOnly ? 3.6 : 2.2
    let drawnAt: { zoom: number; anchor: L.LatLng } | undefined
    const draw = () => {
      const zoom = map.getZoom()
      if (!hasVisibleSize(map) || zoom < minZoom) {
        drawnAt = undefined
        canvas.style.visibility = 'hidden'
        return
      }
      drawnAt = { zoom, anchor: map.containerPointToLatLng([0, 0]) }
      const size = map.getSize()
      const ratio = heatCells ? .5 : window.devicePixelRatio || 1
      canvas.width = Math.round(size.x * ratio)
      canvas.height = Math.round(size.y * ratio)
      canvas.style.width = `${size.x}px`
      canvas.style.height = `${size.y}px`
      L.DomUtil.setPosition(canvas, map.containerPointToLayerPoint([0, 0]))
      context.setTransform(ratio, 0, 0, ratio, 0, 0)
      context.clearRect(0, 0, size.x, size.y)
      const centerLng = map.getCenter().lng
      if (heatCells && heatKernel && heatColors) {
        drawCityHeatmap(context, heatKernel, heatColors, heatCells, size, cell => map.latLngToContainerPoint([cell.lat, longitudeNear(cell.lng, centerLng)]))
        canvas.style.visibility = 'visible'
        return
      }
      const bounds = visibleWorldRects(map)
      const markers = pointsOnly ? bounds.flatMap(index.query) : index.sample(bounds, 5 / map.options.crs!.scale(map.getZoom()))
      context.fillStyle = pointsOnly ? (isDark ? '#69a8ff' : '#0869e8') : colors.point
      context.strokeStyle = colors.border
      context.lineWidth = 1
      context.globalAlpha = pointsOnly ? .7 : 1
      context.beginPath()
      for (const point of markers) {
        const pixel = map.latLngToContainerPoint([point.lat, longitudeNear(point.lng, centerLng)])
        context.moveTo(pixel.x + radius, pixel.y)
        context.arc(pixel.x, pixel.y, radius, 0, Math.PI * 2)
        if (pointsOnly) {
          context.fill()
          context.beginPath()
        }
      }
      if (!pointsOnly) {
        context.fill()
        context.stroke()
      }
      canvas.style.visibility = 'visible'
    }
    const zoomCanvas = (zoom: number, center?: L.LatLng) => {
      canvas.style.visibility = !drawnAt || zoom < minZoom ? 'hidden' : 'visible'
      if (!drawnAt || zoom < minZoom) return
      const position = center
        ? map.project(drawnAt.anchor, zoom).subtract(map.project(center, zoom)).add(map.getSize().divideBy(2)).add(map.containerPointToLayerPoint([0, 0]))
        : map.latLngToLayerPoint(drawnAt.anchor)
      L.DomUtil.setTransform(canvas, position, map.getZoomScale(zoom, drawnAt.zoom))
    }
    const onZoom = () => zoomCanvas(map.getZoom())
    const onZoomAnimation = (event: L.ZoomAnimEvent) => zoomCanvas(event.zoom, event.center)
    let pending = 0
    const schedule = () => {
      if (pending) cancelAnimationFrame(pending)
      pending = requestAnimationFrame(() => { pending = 0; draw() })
    }
    map.on('zoom', onZoom)
    map.on('zoomanim', onZoomAnimation)
    map.on('moveend zoomend resize', schedule)
    draw()
    return () => {
      map.off('zoom', onZoom)
      map.off('zoomanim', onZoomAnimation)
      map.off('moveend zoomend resize', schedule)
      if (pending) cancelAnimationFrame(pending)
      canvas.remove()
    }
  }, [map, index, isDark, active, pointsOnly, heatCells])
  return null
})

const PointSelection = memo(function PointSelection({ index, onSelect, active, pointsOnly }: { index: PointIndex; onSelect: Props['onSelect']; active: boolean; pointsOnly?: boolean }) {
  const map = useMap()
  useEffect(() => {
    if (!active) return
    const select = (event: L.LeafletMouseEvent) => {
      if ((!pointsOnly && map.getZoom() < POINTS_MIN_ZOOM) || Math.abs(event.latlng.lat) > WORLD_BOUNDS.getNorth()) {
        onSelect(null)
        return
      }
      const position = projectLocation(event.latlng.lat, event.latlng.lng)
      const nearest = index.nearest(position, 12 / map.options.crs!.scale(map.getZoom()))
      onSelect(nearest?.id ?? null)
    }
    map.on('click', select)
    return () => { map.off('click', select) }
  }, [map, index, onSelect, active, pointsOnly])
  return null
})

function ViewportAndControls({ points, selectedPoint, language, active, boundary, countryBoundary, embedded, selectionKey }: { points: TimelinePoint[]; selectedPoint: TimelinePoint | null; language: Language; active: boolean; boundary?: CountryFeature; countryBoundary?: boolean; embedded?: boolean; selectionKey?: string }) {
  const map = useMap()
  const controls = useRef<HTMLDivElement>(null)
  const displayedPoints = useRef<TimelinePoint[] | null>(null)
  const displayedSelection = useRef<string | undefined>(undefined)
  const viewportSize = useRef<L.Point | null>(null)
  const displayedBoundary = useRef<CountryFeature | undefined>(undefined)
  const focusedPoint = useRef<TimelinePoint | null>(null)
  const overview = useRef<{ zoom: number; center: L.LatLng } | null>(null)
  const synchronizeRef = useRef<() => void>(() => {})
  const bounds = useMemo(() => {
    if (boundary) {
      const center = points[0]?.lng ?? 0
      const geometryBounds = (geometry: CountryFeature['geometry']) => L.geoJSON({
        type: 'Feature', properties: {}, geometry,
      } as GeoJsonObject, {
        coordsToLatLng: coords => L.latLng(coords[1]!, longitudeNear(coords[0]!, center)),
      }).getBounds()
      if (countryBoundary && boundary.geometry.type === 'MultiPolygon' && points[0]) {
        // Focus on the part of the country nearest the records. Remote
        // dependencies should not force a world overview of a mainland trip.
        const anchor = points[0]
        const polygons = boundary.geometry.coordinates as number[][][][]
        const candidates = polygons.map(coordinates => geometryBounds({ type: 'Polygon', coordinates }))
        const score = (bounds: L.LatLngBounds) => {
          const dx = Math.max(bounds.getWest() - anchor.lng, 0, anchor.lng - bounds.getEast()) * Math.cos(anchor.lat * Math.PI / 180)
          const dy = Math.max(bounds.getSouth() - anchor.lat, 0, anchor.lat - bounds.getNorth())
          return dx * dx + dy * dy
        }
        candidates.sort((a, b) => score(a) - score(b))
        const result = candidates[0]!
        for (const point of points) result.extend([point.lat, longitudeNear(point.lng, center)])
        return result
      }
      return geometryBounds(boundary.geometry)
    }
    if (!points.length) return null
    const result = L.latLngBounds([])
    for (const point of points) result.extend([point.lat, point.lng])
    const [west, east] = shortestLongitudeRange(points, result.getWest(), result.getEast())
    return L.latLngBounds([result.getSouth(), west], [result.getNorth(), east])
  }, [points, boundary, countryBoundary])
  const fit = useCallback(() => {
    if (!active || !hasVisibleSize(map) || !bounds) return
    const midpoint = bounds.getCenter().lng
    const offset = longitudeNear(midpoint, map.getCenter().lng) - midpoint
    const nearby = L.latLngBounds([bounds.getSouth(), bounds.getWest() + offset], [bounds.getNorth(), bounds.getEast() + offset])
    map.fitBounds(nearby, { ...mapPadding(map, embedded), maxZoom: points.length === 1 ? 14 : 15, animate: false })
  }, [active, map, bounds, points.length, embedded])
  const centerOverview = useCallback(() => {
    const target = overview.current
    if (!active || !target || map.getZoom() !== target.zoom) return
    const current = map.project(map.getCenter())
    const targetY = map.project(target.center).y
    if (Math.abs(current.y - targetY) > 1) {
      map.setView(map.unproject([current.x, targetY]), target.zoom, { animate: false })
    }
  }, [active, map])
  const synchronize = useCallback(() => {
    if (!active || !hasVisibleSize(map)) return
    // Hidden tabs keep Leaflet's last nonzero size. On return, resize without
    // changing the geographic center, then fit only a genuinely new selection.
    const wasAtOverview = overview.current?.zoom === map.getZoom()
    map.invalidateSize({ pan: true, animate: false })
    const resized = viewportSize.current !== null && !viewportSize.current.equals(map.getSize())
    viewportSize.current = map.getSize().clone()
    const padding = mapPadding(map, embedded)
    if (map.getSize().y - L.point(padding.paddingBottomRight).y < 72) return
    const topLeft = L.point(padding.paddingTopLeft)
    const bottomRight = L.point(padding.paddingBottomRight)
    const available = map.getSize().subtract(topLeft).subtract(bottomRight)
    // Web Mercator's world is a square of 256 pixels at zoom zero.
    const fitZoom = map.getScaleZoom(Math.max(1, Math.min(available.x, available.y)) / 256, 0)
    const zoom = Math.max(MIN_MAP_ZOOM, L.Browser.any3d ? fitZoom : Math.floor(fitZoom))
    const center = map.unproject(map.project([0, map.getCenter().lng], zoom).add([0, (bottomRight.y - topLeft.y) / 2]), zoom)
    overview.current = { zoom, center }
    map.setMinZoom(zoom)
    const newSelection = displayedPoints.current === null || (selectionKey === undefined
      ? displayedPoints.current !== points || displayedBoundary.current !== boundary
      : displayedSelection.current !== selectionKey)
    if (newSelection) {
      fit()
    } else if (wasAtOverview && resized) {
      if (map.getZoom() !== zoom) map.setView(center, zoom, { animate: false })
      else centerOverview()
    }
    displayedPoints.current = points
    displayedBoundary.current = boundary
    displayedSelection.current = selectionKey
    // A selected marker may remain selected after the user pans away. Do not
    // bring it back merely because the tab or browser size changed.
    if (focusedPoint.current?.id === selectedPoint?.id) return
    focusedPoint.current = selectedPoint
    if (!selectedPoint || map.getZoom() === zoom) return
    const left = topLeft
    const right = map.getSize().subtract(bottomRight)
    const lng = longitudeNear(selectedPoint.lng, map.getCenter().lng)
    const position = map.latLngToContainerPoint([selectedPoint.lat, lng])
    if (position.x < left.x || position.x > right.x || position.y < left.y || position.y > right.y) {
      const target = left.add(right).divideBy(2)
      map.panBy(position.subtract(target), { animate: false })
    }
  }, [active, map, points, fit, selectedPoint, centerOverview, boundary, embedded, selectionKey])
  useEffect(() => {
    synchronizeRef.current = synchronize
    synchronize()
  }, [synchronize])
  useEffect(() => {
    map.attributionControl.setPrefix(false)
    if (controls.current) {
      L.DomEvent.disableClickPropagation(controls.current)
      L.DomEvent.disableScrollPropagation(controls.current)
    }
  }, [map])
  useEffect(() => {
    const observer = new ResizeObserver(() => synchronizeRef.current())
    const container = map.getContainer()
    observer.observe(container)
    const sidebar = container.closest('.workspace')?.querySelector('.sidebar')
    if (sidebar) observer.observe(sidebar)
    return () => {
      observer.disconnect()
      synchronizeRef.current = () => {}
    }
  }, [map])
  const t = translations[language]
  useEffect(() => active ? addSmoothWheelZoom(map) : undefined, [map, active])
  useEffect(() => {
    map.on('zoomend', centerOverview)
    return () => { map.off('zoomend', centerOverview) }
  }, [map, centerOverview])
  const fitLabel = t.fitSelection
  return <div ref={controls} className="map-zoom-controls">
    <button type="button" aria-label={fitLabel} title={fitLabel} onClick={fit} disabled={!points.length}><Icon name="fit" /></button>
    <button className="map-zoom-step" type="button" aria-label={t.zoomIn} title={t.zoomIn} onClick={() => {
      if (map.getZoom() === overview.current?.zoom) map.setView([0, map.getCenter().lng], map.getZoom() + 1)
      else map.zoomIn()
    }}><Icon name="plus" /></button>
    <button className="map-zoom-step" type="button" aria-label={t.zoomOut} title={t.zoomOut} onClick={() => map.zoomOut()}><Icon name="minus" /></button>
  </div>
}

function PlaybackCamera({ view }: { view: FollowView }) {
  const map = useMap()
  useEffect(() => {
    map.attributionControl.setPrefix(false)
    map.invalidateSize({ pan: false, animate: false })
    const center = map.unproject(L.point(view.x * 256, view.y * 256), 0)
    map.setView(center, view.zoom, { animate: false })
  }, [map, view])
  return null
}

function PlaybackHead({ playback, points, isDark }: { playback: JourneyPlayback; points: TimelinePoint[]; isDark: boolean }) {
  const map = useMap()
  const tail = useMemo(() => [playback.tail], [playback.tail])
  const icon = useMemo(() => L.divIcon({ html: transportMarkerSvg(playback.transport, isDark), className: 'animation-head-marker', iconSize: [TRANSPORT_MARKER_SIZE, TRANSPORT_MARKER_SIZE], iconAnchor: [TRANSPORT_MARKER_SIZE / 2, TRANSPORT_MARKER_SIZE / 2] }), [playback.transport, isDark])
  useEffect(() => {
    if (playback.view || playback.follow || !points.length) return
    const bounds = L.latLngBounds(points.map(point => [point.lat, longitudeNear(point.lng, points[0]!.lng)] as [number, number]))
    map.fitBounds(bounds, { ...mapPadding(map, true), maxZoom: 15, animate: false })
  }, [map, playback.follow, playback.view, points])
  const planned = useRef<FollowView | null>(null)
  const motion = useRef({ lastAt: -Infinity, zoomInAt: 0 })
  useEffect(() => {
    if (!playback.follow && !playback.ending) { planned.current = null; motion.current = { lastAt: -Infinity, zoomInAt: 0 }; return }
    // Moving route vertices must use the same projection frame as the tiles.
    // During flyTo, Leaflet normally transforms old SVG geometry; updating the
    // route simultaneously otherwise applies that camera transform twice.
    const synchronize = () => { map.fire('viewreset') }
    map.on('move', synchronize)
    return () => { map.off('move', synchronize); stopPlaybackCamera(map); planned.current = null }
  }, [map, playback.follow, playback.ending])
  useEffect(() => {
    let retry: number | undefined
    const apply = () => {
      const bounds = playback.camera
      if (!playback.follow || playback.ending || playback.hardAttach || !bounds) return
      const size = map.getSize()
      const center = projectLocation(map.getCenter().lat, map.getCenter().lng)
      const actual = { x: center.x, y: center.y, zoom: map.getZoom() }
      const safe = containFollowHead(actual, playback.point, size.x, size.y, map.getMinZoom())
      if (safe !== actual) {
        stopPlaybackCamera(map)
        map.setView(map.getCenter(), safe.zoom, { animate: false })
        planned.current = safe
        motion.current = { lastAt: performance.now(), zoomInAt: 0 }
        return
      }
      const previous = planned.current ?? { x: center.x, y: center.y, zoom: map.getZoom() }
      const next = planFollowView(bounds, previous, size.x, size.y, map.getMinZoom())
      const movement = Math.hypot(next.x - previous.x, next.y - previous.y) * 256 * 2 ** next.zoom
      if (movement < 40 && Math.abs(next.zoom - previous.zoom) < .25) { planned.current = previous; motion.current.zoomInAt = 0; return }
      const now = performance.now()
      const zoomingIn = next.zoom > previous.zoom + .25
      if (zoomingIn && planned.current) {
        if (!motion.current.zoomInAt) motion.current.zoomInAt = now
        if (now - motion.current.zoomInAt < 650) { retry = window.setTimeout(apply, 651 - (now - motion.current.zoomInAt)); return }
      } else motion.current.zoomInAt = 0
      const urgent = next.zoom < previous.zoom - .75 || movement > Math.max(size.x, size.y) * .7
      // Finish one deliberate movement before starting another. A major upcoming
      // jump can still widen immediately; small local changes must wait.
      if (!urgent && now - motion.current.lastAt < 950) { retry = window.setTimeout(apply, 951 - (now - motion.current.lastAt)); return }
      planned.current = next
      motion.current.lastAt = now
      motion.current.zoomInAt = 0
      const position = map.unproject(L.point(next.x * 256, next.y * 256), 0)
      // Leaflet's continuous fly animation preserves tile layers. setView on every
      // frame fired viewprereset and discarded in-flight tile requests repeatedly.
      map.flyTo(position, next.zoom, { duration: Math.max(.35, Math.min(.65, (playback.transitionSeconds ?? .5) * (next.zoom > previous.zoom ? .8 : 1))), noMoveStart: true })
    }
    apply()
    return () => { if (retry !== undefined) window.clearTimeout(retry) }
  }, [map, playback.follow, playback.camera, playback.point, playback.transitionSeconds, playback.hardAttach, playback.ending])

  const attachTarget = useRef(playback)
  useEffect(() => { attachTarget.current = playback }, [playback])
  useEffect(() => {
    if (!playback.follow || playback.ending || !playback.hardAttach) return
    stopPlaybackCamera(map)
    planned.current = null
    motion.current = { lastAt: -Infinity, zoomInAt: 0 }
    let request = 0
    let zoomFrom = map.getZoom(), zoomTo = zoomFrom, zoomStarted = performance.now()
    const move = (now: number) => {
      const target = attachTarget.current
      if (!map.getPane('mapPane')) return
      if (target.attached) {
        const size = map.getSize()
        const desiredZoom = attachedZoom(target.attached, size.x, size.y, map.getMinZoom(), target.fixedZoom)
        if (Math.abs(desiredZoom - zoomTo) > .001) {
          zoomFrom = map.getZoom(); zoomTo = desiredZoom; zoomStarted = now
        }
        const t = Math.min(1, (now - zoomStarted) / 650)
        const eased = t * t * (3 - 2 * t)
        const zoom = zoomFrom + (zoomTo - zoomFrom) * eased
        const position = L.latLng(target.point.lat, longitudeNear(target.point.lng, map.getCenter().lng))
        if (Math.abs(map.getZoom() - zoom) > .0001) map.setView(position, zoom, { animate: false })
        else if (map.project(position).distanceTo(map.project(map.getCenter())) > .1) map.panTo(position, { animate: false })
      }
      request = requestAnimationFrame(move)
    }
    request = requestAnimationFrame(move)
    return () => { cancelAnimationFrame(request); stopPlaybackCamera(map) }
  }, [map, playback.follow, playback.hardAttach, playback.ending])
  const outro = useRef({ progress: 0, entered: false })
  useEffect(() => { outro.current.progress = playback.outroProgress ?? 0 }, [playback.outroProgress])
  useEffect(() => {
    if (!playback.ending || !points.length) { outro.current.entered = false; return }
    const wasEnding = outro.current.entered
    outro.current.entered = true
    const bounds = L.latLngBounds(points.map(point => [point.lat, longitudeNear(point.lng, points[0]!.lng)] as [number, number]))
    const options = { ...mapPadding(map, true), maxZoom: Math.min(15, map.getZoom()) }
    if (playback.playing) {
      map.flyToBounds(bounds, { ...options, duration: Math.max(.1, 2 * (1 - outro.current.progress) - .3) })
    } else {
      stopPlaybackCamera(map)
      if (!wasEnding || outro.current.progress >= 1) map.fitBounds(bounds, { ...options, animate: false })
    }
    return () => { stopPlaybackCamera(map) }
  }, [map, points, playback.ending, playback.playing])
  return <>
    <RouteLayer continuous segments={tail} isDark={isDark} active />
    <Marker position={[playback.point.lat, longitudeNear(playback.point.lng, map.getCenter().lng)]} icon={icon} interactive={false} keyboard={false} />
  </>
}

const MapContents = memo(function MapContents(props: Props) {
  const { points, routeSegments, pointsOnly, heatCells, selectedPointId, isDark, language, onSelect, boundary, countryBoundary, embedded, playback, active = true } = props
  const index = useMemo(() => createPointSpatialIndex(points), [points])
  const selected = useMemo(() => points.find(point => point.id === selectedPointId) ?? null, [points, selectedPointId])
  const colors = getMapColors(isDark)
  const t = translations[language]
  const locale = locales[language]
  const first = pointsOnly || playback ? undefined : points[0]
  const last = !playback && !pointsOnly && points.length > 1 ? points[points.length - 1] : undefined
  const map = useMap()
  const [centerLng, setCenterLng] = useState(() => map.getCenter().lng)
  useEffect(() => {
    if (!active) return
    const update = () => setCenterLng(map.getCenter().lng)
    update()
    map.on('moveend', update)
    return () => { map.off('moveend', update) }
  }, [active, map])
  return <>
    {playback?.view ? <PlaybackCamera view={playback.view} /> : <ViewportAndControls embedded={embedded} points={points} selectedPoint={selected} language={language} active={active} boundary={boundary} countryBoundary={countryBoundary} selectionKey={props.selectionKey} />}
    <AreaBoundary boundary={boundary} isDark={isDark} active={active} />
    {!pointsOnly && <RouteLayer continuous={Boolean(playback)} segments={routeSegments} isDark={isDark} active={active} />}
    {playback && <PlaybackHead playback={playback} points={points} isDark={isDark} />}
    {!playback && <PointLayer index={index} isDark={isDark} active={active} pointsOnly={pointsOnly} heatCells={heatCells} />}
    {!playback && <PointSelection index={index} onSelect={onSelect} active={active} pointsOnly={pointsOnly} />}
    <Pane name="timeline-markers" style={{ zIndex: 460 }}>
    {first && <CircleMarker center={[first.lat, longitudeNear(first.lng, centerLng)]} radius={7} pathOptions={{ color: colors.border, weight: 2, fillColor: colors.route, fillOpacity: 1 }}>
      <Popup><strong>{t.startPoint}</strong><br />{formatPointInterval(first, locale, true)}</Popup>
    </CircleMarker>}
    {last && <CircleMarker center={[last.lat, longitudeNear(last.lng, centerLng)]} radius={7} pathOptions={{ color: colors.border, weight: 2, fillColor: colors.end, fillOpacity: 1 }}>
      <Popup><strong>{t.endPoint}</strong><br />{formatPointInterval(last, locale, true)}</Popup>
    </CircleMarker>}
    {selected && selected.id !== first?.id && selected.id !== last?.id && <CircleMarker center={[selected.lat, longitudeNear(selected.lng, centerLng)]} radius={8} pathOptions={{ color: colors.border, weight: 3, fillColor: colors.selected, fillOpacity: 1 }}>
      <Popup><strong>{pointLabel(selected, language)}</strong><br />{formatPointInterval(selected, locale, true)}</Popup>
    </CircleMarker>}
    </Pane>
  </>
})

const TimelineMap = memo(function TimelineMap(props: Props) {
  const first = props.points[0]
  return <MapContainer className="map-view" center={first ? [first.lat, first.lng] : [0, 0]} zoom={first ? 15 : 2}
    crs={VIEWPORT_CRS} minZoom={MIN_MAP_ZOOM} maxZoom={18} zoomSnap={0} scrollWheelZoom={false} zoomControl={false} trackResize={false} fadeAnimation={!props.embedded} preferCanvas={!props.embedded}>
    {props.embedded ? <PreviewTiles /> : <TileLayer minZoom={MIN_MAP_ZOOM} minNativeZoom={0} attribution={`© ${OSM_CREDIT}`} url="https://tile.openstreetmap.org/{z}/{x}/{y}.png" />}
    <MapLandCover continuous={props.embedded} />
    <MapContents {...props} />
  </MapContainer>
})

export { TimelineMap }
export default TimelineMap
