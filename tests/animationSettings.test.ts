import assert from 'node:assert/strict'
import test from 'node:test'
import { parseAnimationSettings, defaultAnimationSettings } from '../src/animationSettings.ts'
test('saved animation settings reject corrupt values and bound camera settings', () => {
  for (const raw of [null, '{', 'null', '[]']) assert.deepEqual(parseAnimationSettings(raw), defaultAnimationSettings)
  const result = parseAnimationSettings(JSON.stringify({ duration: '120', camera: 'attach', fixedZoom: 100, customBefore: -1, showTransport: true, mapView: 'bad', showHeading: 'false' }))
  assert.equal(result.duration, '120'); assert.equal(result.camera, 'attach'); assert.equal(result.fixedZoom, 16)
  assert.equal(result.customBefore, 0); assert.equal(result.showTransport, true); assert.equal(result.mapView, 'map'); assert.equal(result.showHeading, true)
})
