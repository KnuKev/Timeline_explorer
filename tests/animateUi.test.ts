import test from 'node:test'
import assert from 'node:assert/strict'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import Animate from '../src/Animate.tsx'
import { parseTimeline } from '../src/timeline.ts'
import { prepareTimeline } from '../src/timelineIndex.ts'

const flight = { startTime: '2025-01-01T08:00:00Z', endTime: '2025-01-01T12:00:00Z',
  activity: { start: 'geo:59.9,10', end: 'geo:59.9,55', topCandidate: { type: 'FLYING', probability: 1 }, distanceMeters: 2500000 } }
const ground = { startTime: flight.endTime, endTime: '2025-01-01T14:00:00Z', timelinePath: [
  { point: 'geo:59.9,55', time: flight.endTime }, { point: 'geo:59.9,55.1', time: '2025-01-01T13:00:00Z' },
] }
const render = (records: unknown[], language: 'nb' | 'en') => renderToStaticMarkup(createElement(Animate, {
  dataset: prepareTimeline(parseTimeline(records)), initialFrom: '2025-01-01', initialTo: '2025-01-01', language,
  isDark: false, distanceUnits: 'metric', settings: null,
}))

test('mixed animation offers an accessible flight-share control in both languages', () => {
  for (const [language, label] of [['nb', 'Maksimal flyandel'], ['en', 'Maximum flight share']] as const) {
    const html = render([flight, ground], language)
    assert(html.includes(label))
    assert.match(html, /type="range" min="1" max="95" step="1"[^>]*value="15"/)
    assert.match(html, /aria-valuetext="15 %"/)
  }
})

test('unmixed, empty and stationary selections do not offer a misleading flight-share control', () => {
  for (const records of [[], [ground], [flight], [{ ...ground, timelinePath: [ground.timelinePath[0]] }]]) {
    const html = render(records, 'en')
    assert(!html.includes('Maximum flight share'))
    assert(!html.includes('NaN'))
  }
})
