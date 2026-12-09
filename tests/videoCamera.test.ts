import test from 'node:test'
import assert from 'node:assert/strict'
import { videoBitrate, videoCamera, videoSize } from '../src/videoCamera.ts'
import { preparePlayback } from '../src/journeyPlayback.ts'
import { projectLocation } from '../src/mapSpatial.ts'
import type { TimelinePoint } from '../src/timeline.ts'

const points: TimelinePoint[] = Array.from({ length: 25 }, (_, i) => ({ id: String(i), lat: 50 + i / 10, lng: i, timestamp: new Date(Date.UTC(2025, 0, i + 1)).toISOString(), kind: 'path', label: '' }))
const journey = preparePlayback([{ id: 'test', points }])
const base = { duration: 30, camera: 'follow', windowMode: 'auto', cameraWindow: { beforeDays: 3, afterDays: 1 } }

test('720p and 1080p preserve all three aspect ratios with even codec dimensions', () => {
  for (const resolution of [720, 1080] as const) {
    for (const [format, ratio] of [['landscape', 16 / 9], ['portrait', 9 / 16], ['square', 1]] as const) {
      const { width, height } = videoSize(format, resolution)
      assert.equal(Math.min(width, height), resolution)
      assert.equal(width / height, ratio); assert.equal(width % 2, 0); assert.equal(height % 2, 0)
    }
  }
  assert.equal(videoBitrate(1280, 720), 4_000_000)
  assert.equal(videoBitrate(1920, 1080), 9_000_000)
  assert.equal(videoBitrate(1080, 1920), 9_000_000)
})
test('all camera modes finish on the same full overview without a last-frame jump', () => {
  for (const size of [videoSize('portrait'), videoSize('landscape')]) {
    let expected
    for (const [camera, windowMode] of [['overview', 'auto'], ['follow', 'auto'], ['follow', 'attach']]) {
      const sample = videoCamera(journey, { ...base, camera: camera!, windowMode: windowMode! }, size.width, size.height)
      let previous
      for (let i = 0; i <= 900; i++) {
        const { view, frame } = sample(i / 30)
        assert(Object.values(view).every(Number.isFinite))
        if (i === 899) previous = view
        if (i === 900) {
          assert.deepEqual(view, previous)
          assert.equal(frame.distanceKm, journey.distanceKm)
          if (expected) assert.deepEqual(view, expected); else expected = view
          const scale = 256 * 2 ** view.zoom
          for (const point of points) {
            const world = projectLocation(point.lat, point.lng)
            assert(Math.abs(world.x - view.x) * scale <= size.width / 2)
            assert(Math.abs(world.y - view.y) * scale <= size.height / 2)
          }
        }
      }
    }
  }
})
test('hard attach keeps the head precisely centered while daily zoom interpolates', () => {
  const sample = videoCamera(journey, { ...base, windowMode: 'attach' }, 1280, 720)
  for (let i = 0; i < 840; i++) {
    const { view, frame } = sample(i / 30)
    const head = projectLocation(frame.point.lat, frame.point.lng)
    assert(Math.abs(view.x - head.x) < 1e-10); assert(Math.abs(view.y - head.y) < 1e-10)
  }
})
test('dateline overview uses the short side of the map', () => {
  const crossing = preparePlayback([{ id: 'flight', transport: 'flight', points: [{ ...points[0]!, lng: 170 }, { ...points[1]!, lng: -170 }] }])
  const { view } = videoCamera(crossing, { ...base, camera: 'overview' }, 1280, 720)(0)
  assert(Math.abs(view.x - 1) < 1e-9)
  assert(view.zoom > 4)
})
test('portrait overview can fit an intercontinental journey', () => {
  const long = preparePlayback([{ id: 'flight', transport: 'flight', points: [{ ...points[0]!, lng: -100 }, { ...points[1]!, lng: 70 }] }])
  const { view } = videoCamera(long, { ...base, camera: 'overview' }, 720, 1280)(0)
  const scale = 256 * 2 ** view.zoom
  for (const lng of [-100, 70]) assert(Math.abs(projectLocation(50, lng).x - view.x) * scale < 360)
})

test('fixed hard attach zoom stays constant across days and only changes for the outro', () => {
  for (const size of [videoSize('portrait'), videoSize('landscape'), videoSize('square')]) {
    const sample = videoCamera(journey, { ...base, windowMode: 'attach', fixedZoom: 10 }, size.width, size.height)
    for (let i = 0; i < 840; i++) {
      const { view, frame } = sample(i / 30)
      assert.equal(view.zoom, 10)
      const head = projectLocation(frame.point.lat, frame.point.lng)
      assert(Math.abs(view.x - head.x) < 1e-10); assert(Math.abs(view.y - head.y) < 1e-10)
    }
    const start = sample(28).view.zoom
    assert(sample(29).view.zoom < start)
    assert(sample(30).view.zoom < start)
  }
})

test('portrait follow keeps the head visible during fast trips and zero-ahead custom windows', () => {
  const history = Array.from({ length: 321 }, (_, i) => {
    const abroad = i >= 80 && i < 120
    return { ...points[0]!, id: `p${i}`, lat: abroad ? 31.23 : 59.91, lng: (abroad ? 121.47 : 10.75) + Math.sin(i) * .15, timestamp: new Date(Date.UTC(2025, 0, 1) + i * 6 * 3600000).toISOString() }
  })
  const trip = preparePlayback(history.slice(1).map((point, i) => ({ id: `s${i}`, points: [history[i]!, point], ...(Math.abs(history[i]!.lng - point.lng) > 20 ? { transport: 'flight' as const } : {}) })))
  for (const cameraWindow of [{ beforeDays: 7, afterDays: 2, settleDays: 2, playbackSeconds: 58, anticipationSeconds: 2 }, { beforeDays: 1, afterDays: 0, exact: true }]) {
    const sample = videoCamera(trip, { ...base, duration: 60, cameraWindow }, 720, 1280)
    for (let i = 0; i < 1740; i++) {
      const { view, frame } = sample(i / 30)
      const head = projectLocation(frame.point.lat, frame.point.lng)
      const scale = 256 * 2 ** view.zoom
      assert(Math.abs(head.x + Math.round(view.x - head.x) - view.x) * scale <= 720 * .45)
      assert(Math.abs(head.y - view.y) * scale <= 1280 * .40)
    }
  }
})
