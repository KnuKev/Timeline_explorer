import assert from 'node:assert/strict'
import test from 'node:test'
import { DEFAULT_HOME_RADIUS_KM, HOME_RADIUS_OPTIONS, normalizeHomeRadius, normalizeMinimumNights } from '../src/tripSettings.ts'

test('minimum-night settings accept only the three supported thresholds and default to two', () => {
  for (const nights of [1, 2, 3]) {
    assert.equal(normalizeMinimumNights(nights), nights)
    assert.equal(normalizeMinimumNights(String(nights)), nights)
  }
  for (const value of [undefined, null, '', 'bad', true, 0, -1, 1.5, 4, Infinity, NaN, [], {}]) assert.equal(normalizeMinimumNights(value), 2)
})

test('home-area settings preserve valid preset and detailed analysis radii', () => {
  for (const radius of HOME_RADIUS_OPTIONS) assert.equal(normalizeHomeRadius(radius), radius)
  assert.equal(normalizeHomeRadius('25'), 25)
  assert.equal(normalizeHomeRadius(0.3), 0.3)
  assert.equal(normalizeHomeRadius(100), 100)
})

test('invalid radius values cannot silently remove or infinitely expand the home area', () => {
  for (const value of [undefined, null, '', '   ', 'invalid', false, NaN, Infinity, -5, 0, 0.29, 101, {}, []]) {
    assert.equal(normalizeHomeRadius(value), DEFAULT_HOME_RADIUS_KM)
  }
})
