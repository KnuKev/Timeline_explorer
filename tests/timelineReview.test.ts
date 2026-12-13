import test from 'node:test'
import assert from 'node:assert/strict'
import { reviewTimeline } from '../src/timelineReview.ts'
import { captureTimelineChanges } from '../src/timelineChanges.ts'
test('merge review distinguishes reconstructed geometry from observations and previews saved corrections', () => {
  const old = [{ startTime: '2025-01-01T10:00:00Z', endTime: '2025-01-01T11:00:00Z', activity: { start: 'geo:50,0', end: 'geo:50,5', topCandidate: { type: 'walking' } } }]
  const corrected = structuredClone(old)
  corrected[0]!.activity.topCandidate.type = 'flying'
  const document = captureTimelineChanges(old, corrected).document
  const review = reviewTimeline(document)
  assert.equal(review.observedPoints, 2)
  assert.equal(review.corrections[0]!.fields[0]!.before, 'walking')
  assert.equal(review.corrections[0]!.fields[0]!.after, 'flying')
  const estimated = reviewTimeline([{ reconstruction: { flight: 'TEST' }, startTime: '2025-01-01T10:00:00Z', timelinePath: [{ point: 'geo:50,0', time: '2025-01-01T10:00:00Z' }] }])
  assert.equal(estimated.observedPoints, 0); assert.equal(estimated.reconstructedPoints, 1); assert.deepEqual(estimated.flights, ['TEST'])
})
