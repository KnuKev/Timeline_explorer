import type { Map as GlobeMap } from 'maplibre-gl'
import { globeLabelStyle } from './globeLabels'
import type { Language } from './i18n'

export const globeStyleUrl = (isDark: boolean) => `https://tiles.openfreemap.org/styles/${isDark ? 'dark' : 'liberty'}`

export function applyDarkGlobeColors(map: GlobeMap) {
  // Keep the original globe's blue/green palette with readable vector detail.
  const land = '#344a48'
  const ocean = '#14253a'
  const fillColors: Record<string, string> = { water: ocean, landcover: '#2d4240', landuse: '#3b5350', building: '#425a5c', aeroway: '#40575b', transportation: '#526b6c' }
  for (const layer of map.getStyle().layers) {
    const sourceLayer = 'source-layer' in layer ? layer['source-layer'] ?? '' : ''
    if (layer.type === 'background') map.setPaintProperty(layer.id, 'background-color', land)
    if (layer.type === 'fill') {
      const ice = /glacier|ice_shelf/.test(layer.id)
      map.setPaintProperty(layer.id, 'fill-color', ice ? '#a2b6b8' : fillColors[sourceLayer] ?? land)
      if (layer.paint?.['fill-pattern']) map.setPaintProperty(layer.id, 'fill-pattern', undefined)
      if (layer.paint?.['fill-outline-color']) map.setPaintProperty(layer.id, 'fill-outline-color', '#526b6c')
    }
    if (layer.type === 'line') {
      const color = sourceLayer === 'waterway' ? ocean
        : sourceLayer === 'boundary' ? layer.id.includes('country') ? '#78928f' : '#5b7572'
          : layer.id.includes('casing') ? '#263c40'
            : layer.id.includes('dashline') ? land
              : layer.id.includes('motorway') ? '#b6ad96'
                : layer.id.includes('major') || sourceLayer === 'aeroway' ? '#92a49f'
                  : layer.id.includes('railway') ? '#7f9693' : '#607c7a'
      map.setPaintProperty(layer.id, 'line-color', color)
    }
    if (layer.type === 'symbol' && layer.layout?.['text-field']) {
      const color = sourceLayer === 'water_name' ? '#a6c3d6'
        : layer.id.includes('country') ? '#d8e6e5'
          : sourceLayer === 'place' ? '#c5d8d7' : '#acbfbe'
      map.setPaintProperty(layer.id, 'text-color', color)
      map.setPaintProperty(layer.id, 'text-halo-color', '#263b3f')
      map.setPaintProperty(layer.id, 'text-halo-width', 1.2)
    }
  }
}

export function applyGlobeLabels(map: GlobeMap, language: Language) {
  for (const layer of map.getStyle()?.layers ?? []) {
    if (layer.type !== 'symbol') continue
    const configured = globeLabelStyle(layer, language)
    if (configured === layer) continue
    map.setLayerZoomRange(layer.id, configured.minzoom ?? 0, configured.maxzoom ?? 24)
    for (const property of ['text-field', 'text-font', 'text-transform', 'text-letter-spacing', 'text-max-width', 'text-padding', 'text-size'] as const) {
      map.setLayoutProperty(layer.id, property, configured.layout?.[property])
    }
  }
}
