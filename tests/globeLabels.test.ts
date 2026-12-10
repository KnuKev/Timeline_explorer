import assert from 'node:assert/strict'
import test from 'node:test'
import type { SymbolLayerSpecification } from 'maplibre-gl'
import { globeLabelStyle } from '../src/globeLabels.ts'

const label = (id: string): SymbolLayerSpecification => ({ id, type: 'symbol', source: 'tiles', 'source-layer': 'place', layout: { 'text-field': ['concat', ['get', 'name:latin'], '\n', ['get', 'name:nonlatin']], 'text-transform': 'uppercase', 'text-size': 20 } })

test('globe labels select one language without concatenating bilingual names', () => {
  const original = label('place_country_major')
  const en = globeLabelStyle(original, 'en')
  const nb = globeLabelStyle(original, 'nb')
  assert.deepEqual(en.layout?.['text-field'], ['coalesce', ['get', 'name:en'], ['get', 'name_en'], ['get', 'name:latin'], ['get', 'name'], ''])
  assert.deepEqual((nb.layout!['text-field'] as unknown[]).slice(0, 3), ['coalesce', ['get', 'name:no'], ['get', 'name_no']])
  assert.equal(en.layout?.['text-transform'], 'none')
  assert.equal(original.layout?.['text-transform'], 'uppercase')
  assert.deepEqual(globeLabelStyle(en, 'en'), en, 'Repeated language/style updates must not accumulate changes')
})

test('both themes hide region labels at world zoom and use the same compact country sizing', () => {
  assert.equal(globeLabelStyle(label('place_state'), 'en').minzoom, 5)
  assert.equal(globeLabelStyle(label('label_state'), 'en').minzoom, 5)
  assert.equal(globeLabelStyle(label('place_village'), 'en').minzoom, 9)
  assert.deepEqual(globeLabelStyle(label('place_country_major'), 'en').layout?.['text-size'], globeLabelStyle(label('label_country_1'), 'en').layout?.['text-size'])
})

test('road shields keep their route numbers instead of being renamed', () => {
  const shield: SymbolLayerSpecification = { id: 'highway-shield', type: 'symbol', source: 'tiles', 'source-layer': 'transportation_name', minzoom: 12, layout: { 'text-field': ['to-string', ['get', 'ref']] } }
  const result = globeLabelStyle(shield, 'en')
  assert.deepEqual(result.layout?.['text-field'], shield.layout?.['text-field'])
  assert.equal(result.minzoom, 12)
  const icon: SymbolLayerSpecification = { id: 'arrow', type: 'symbol', source: 'tiles', layout: { 'icon-image': 'oneway' } }
  assert.equal(globeLabelStyle(icon, 'en'), icon)
})
