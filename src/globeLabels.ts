import type { ExpressionSpecification, SymbolLayerSpecification } from 'maplibre-gl'
import type { Language } from './i18n'

/** Keep both map themes compact, with regional names appearing only when zoomed in. */
export function globeLabelStyle(layer: SymbolLayerSpecification, language: Language): SymbolLayerSpecification {
  const field = layer.layout?.['text-field']
  if (!field) return layer
  const source = layer['source-layer']
  const country = source === 'place' && layer.id.includes('country')
  const city = source === 'place' && layer.id.includes('city')
  const state = source === 'place' && layer.id.includes('state')
  const town = source === 'place' && layer.id.includes('town')
  const village = source === 'place' && layer.id.includes('village')
  const minimum = country ? 0 : city ? 3 : state ? 5 : town ? 6 : village ? 9 : source === 'place' ? 10
    : source === 'water_name' ? 3 : source === 'waterway' ? 10 : source === 'transportation_name' ? 10 : 12
  const named = JSON.stringify(field).includes('name')
  const names = language === 'nb' ? ['name:no', 'name_no', 'name:en', 'name_en', 'name:latin', 'name'] : ['name:en', 'name_en', 'name:latin', 'name']
  const localizedName: ExpressionSpecification = ['coalesce', ...names.map((name): ['get', string] => ['get', name]), '']
  return {
    ...layer,
    minzoom: Math.max(layer.minzoom ?? 0, minimum),
    layout: {
      ...layer.layout,
      ...(named ? { 'text-field': localizedName } : {}),
      'text-font': ['Noto Sans Regular'],
      'text-transform': 'none',
      'text-letter-spacing': 0,
      'text-max-width': 9,
      'text-padding': 3,
      'text-size': country ? ['interpolate', ['linear'], ['zoom'], 0, 9, 3, 10, 6, 12]
        : city ? ['interpolate', ['linear'], ['zoom'], 3, 10, 7, 12, 12, 14]
          : ['interpolate', ['linear'], ['zoom'], 0, 9, 10, 10, 16, 12],
    },
  }
}
