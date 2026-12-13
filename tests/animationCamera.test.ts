import { preparePlayback } from '../src/playbackPreparation.ts'
import test from 'node:test'
import assert from 'node:assert/strict'
import { automaticFollowWindow, followCamera, samplePlayback, type PlaybackJourney } from '../src/journeyPlayback.ts'
import { videoCamera } from '../src/videoCamera.ts'
import { projectLocation } from '../src/mapSpatial.ts'
import type { TimelinePoint } from '../src/timeline.ts'

const start = Date.parse('2025-01-01T00:00:00Z')
const at = (hour: number, lng: number, lat = 40): TimelinePoint => ({ id: `${hour}-${lng}`, lng, lat, timestamp: new Date(start + hour * 3600000).toISOString(), label: '', kind: 'path' })
const local = Array.from({ length: 48 }, (_, hour) => at(hour, 10 + hour * .001))
const trip = preparePlayback([
  { id: 'holiday', points: local },
  { id: 'home-flight', transport: 'flight', points: [at(48, 10.047), at(60, 120)] },
  { id: 'home', points: [at(61, 120), at(72, 120.01)] },
])
function progressAt(journey: PlaybackJourney, hour: number) {
  const time = start + hour * 3600000
  const edge = journey.edges.find(edge => edge.startAt <= time && edge.endAt >= time)!
  return (edge.startWeight + (edge.endWeight - edge.startWeight) * (time - edge.startAt) / (edge.endAt - edge.startAt)) / journey.weight
}
const custom = { beforeDays: 0, afterDays: 1, flightLeadHours: 3, exact: true, playbackSeconds: 58, anticipationSeconds: 1 }

test('a three-hour flight gate blocks both calendar and video lookahead, including later destinations', () => {
  for (const anticipationSeconds of [0, 1, 58]) {
    const before = followCamera(trip, progressAt(trip, 44), { ...custom, anticipationSeconds })!
    const allowed = followCamera(trip, progressAt(trip, 46), { ...custom, anticipationSeconds })!
    assert(before.east - before.west < .001, 'the return flight appeared more than three hours before departure')
    assert(allowed.east - allowed.west > .1, 'the upcoming flight never entered the camera window')
  }
  const noLead = followCamera(trip, progressAt(trip, 47), { ...custom, flightLeadHours: 0, anticipationSeconds: 58 })!
  assert(noLead.east - noLead.west < .001)
})

test('the flight gate stays open throughout a multi-point flight', () => {
  const flight = preparePlayback([{ id: 'long-flight', transport: 'flight', points: [at(0, 10), at(4, 50), at(8, 90), at(12, 120)] }])
  const bounds = followCamera(flight, progressAt(flight, 1), custom)!
  assert(bounds.east >= projectLocation(40, 120).x)
})

test('hour windows frame the requested hours rather than whole calendar days', () => {
  const route = preparePlayback([{ id: 'hourly', points: Array.from({ length: 25 }, (_, hour) => at(hour, hour)) }])
  const bounds = followCamera(route, progressAt(route, 12), { beforeDays: 3 / 24, afterDays: 2 / 24, exact: true })!
  assert(Math.abs(bounds.west - projectLocation(40, 9).x) < 1e-9)
  assert(Math.abs(bounds.east - projectLocation(40, 14).x) < 1e-9)
})

test('zero/zero windows anticipate local movement while still respecting the flight gate', () => {
  const progress = progressAt(trip, 44)
  const exact = followCamera(trip, progress, { ...custom, afterDays: 0, anticipationSeconds: 0 })!
  const early = followCamera(trip, progress, { ...custom, afterDays: 0, anticipationSeconds: 1 })!
  assert(Math.abs(exact.east - exact.west) < 1e-9)
  assert(early.east > exact.east)
  assert(early.east - early.west < .001)
})

test('zero/zero follow starts widening before the current point reaches the screen edge', () => {
  const drive = preparePlayback([{ id: 'drive', points: Array.from({ length: 101 }, (_, index) => at(index / 60, index / 100)) }])
  const options = { duration: 30, camera: 'follow', windowMode: 'custom', cameraWindow: { ...custom, afterDays: 0, anticipationSeconds: 1 } }
  const early = videoCamera(drive, options, 1280, 720)
  const reactive = videoCamera(drive, { ...options, cameraWindow: { ...options.cameraWindow, anticipationSeconds: 0 } }, 1280, 720)
  let widenedEarly = false
  for (let tick = 0; tick < 840; tick++) {
    const frame = early(tick / 30), previous = reactive(tick / 30)
    const head = projectLocation(previous.frame.point.lat, previous.frame.point.lng)
    const distance = Math.abs(head.x - previous.view.x) * 256 * 2 ** previous.view.zoom / 1280
    if (frame.view.zoom < previous.view.zoom - .1 && distance < .34) widenedEarly = true
  }
  assert(widenedEarly, 'zoom only changed after the head approached the outer edge')
})

test('hard attach uses custom hours, keeps its head centred and ignores next-day flights before the gate', () => {
  for (const mapView of ['map', 'globe'] as const) {
    const options = { duration: 60, camera: 'attach', windowMode: 'custom', cameraWindow: custom, mapView }
    const frame = videoCamera(trip, options, 1280, 720)(progressAt(trip, 44) * 58)
    assert(frame.view.zoom > 10, 'a distant future flight widened the local frame')
    const head = projectLocation(frame.frame.point.lat, frame.frame.point.lng)
    assert(Math.abs(frame.view.x + Math.round(head.x - frame.view.x) - head.x) < 1e-10)
    assert(Math.abs(frame.view.y - head.y) < 1e-10)
    const narrow = videoCamera(trip, { ...options, cameraWindow: { ...custom, afterDays: 0, anticipationSeconds: 0 } }, 1280, 720)(progressAt(trip, 46) * 58)
    const wide = videoCamera(trip, options, 1280, 720)(progressAt(trip, 46) * 58)
    assert(wide.view.zoom < narrow.view.zoom - 2, 'Hard attach ignored its custom time window')
  }
})

test('preview jumps and reverse seeks reproduce the continuously encoded camera on both projections', () => {
  for (const mapView of ['map', 'globe'] as const) for (const camera of ['overview', 'follow', 'attach']) {
    const options = { duration: 60, camera, windowMode: 'custom', cameraWindow: custom, mapView }
    const encoding = videoCamera(trip, options, 1280, 720)
    const samples = new Map<number, ReturnType<typeof encoding>>()
    for (let tick = 0; tick <= 1800; tick++) {
      const frame = encoding(tick / 30)
      if ([0, 123, 834, 1456, 1799, 1800].includes(tick)) samples.set(tick, frame)
    }
    const preview = videoCamera(trip, options, 1280, 720)
    for (const tick of [1456, 123, 1800, 834, 0, 1799, 123]) assert.deepEqual(preview(tick / 30), samples.get(tick))
  }
})

test('auto flight lead adapts to playback compression while a short trip retains three hours', () => {
  assert.equal(automaticFollowWindow(3, 58).flightLeadHours, 3)
  assert(automaticFollowWindow(4000, 28).flightLeadHours > automaticFollowWindow(4000, 118).flightLeadHours)
  assert(Math.abs(samplePlayback(trip, 1)!.point.lng - 120.01) < 1e-9)
})
