import { preparePlayback } from '../src/playbackPreparation.ts'
import test from 'node:test'
import assert from 'node:assert/strict'
import { retimePlayback, samplePlayback } from '../src/journeyPlayback.ts'
import { projectLocation } from '../src/mapSpatial.ts'
import type { TimelinePoint } from '../src/timeline.ts'
const point = (lng: number, lat = 0): TimelinePoint => ({ id: `${lng},${lat}`, lng, lat, timestamp: '2025-01-01T12:00:00Z', kind: 'path', label: '' })

test('playback interpolates distance, starts at the first point and finishes at the last', () => {
  const journey = preparePlayback([{ id: 'route', points: [point(0), point(1), point(3)] }])
  assert.equal(samplePlayback(journey, 0)!.point.lng, 0)
  assert(Math.abs(samplePlayback(journey, .5)!.point.lng - 1.5) < 1e-8)
  assert.equal(samplePlayback(journey, 1)!.point.lng, 3)
  assert.equal(samplePlayback(journey, 1)!.distanceKm, journey.distanceKm)
})

test('custom days use the current instant when motion anticipation is disabled', async () => {
  const { followCamera } = await import('../src/journeyPlayback.ts')
  const points = Array.from({ length: 11 }, (_, i) => ({ ...point(i * 10), timestamp: new Date(Date.UTC(2025, 0, i + 1)).toISOString() }))
  const journey = preparePlayback([{ id: 'days', points }])
  const options = { beforeDays: 1, afterDays: 0, exact: true, playbackSeconds: 10, anticipationSeconds: 0 }
  const x = (lng: number) => projectLocation(0, lng).x
  const past = followCamera(journey, .41, options)!
  assert(Math.abs(past.west - x(31)) < 1e-9)
  assert(Math.abs(past.east - x(41)) < 1e-9)
  const future = followCamera(journey, .41, { ...options, beforeDays: 0, afterDays: 1 })!
  assert(Math.abs(future.west - x(41)) < 1e-9)
  assert(Math.abs(future.east - x(51)) < 1e-9)
  const headOnly = followCamera(journey, .42, { ...options, beforeDays: 0 })!
  assert(Math.abs(headOnly.west - x(42)) < 1e-9)
  assert(Math.abs(headOnly.east - x(42)) < 1e-9)
})

test('playback preserves disconnected segments and keeps chunks bounded', () => {
  const journey = preparePlayback([{ id: 'a', points: Array.from({ length: 600 }, (_, i) => point(i / 1000)) }, { id: 'b', points: [point(50), point(51)] }])
  assert(journey.chunks.every(chunk => chunk.points.length <= 257))
  assert(journey.edges.every(edge => Math.abs(edge.to.lng - edge.from.lng) < 2))
  assert(samplePlayback(journey, .99)!.tail.points.every(point => point.lng >= 50))
  assert.equal(samplePlayback(preparePlayback([]), .5), null)
  assert.equal(samplePlayback(preparePlayback([{ id: 'still', points: [point(0), point(0)] }]), .5), null)
})

test('flights follow the flat map line and cross the dateline on the short side', () => {
  const journey = preparePlayback([{ id: 'flight', transport: 'flight', points: [point(170, 40), point(-170, 40)] }])
  const halfway = samplePlayback(journey, .5)!
  assert(Math.abs(Math.abs(halfway.point.lng) - 180) < 1e-8)
  assert(Math.abs(halfway.point.lat - 40) < 1e-8)
  assert(Number.isFinite(samplePlayback(preparePlayback([{ id: 'antipodal', transport: 'flight', points: [point(0), point(180)] }]), .5)!.point.lat))
})

test('a long-haul return flight gets at most 15% of a mixed animation', () => {
  const journey = preparePlayback([
    { id: 'outbound', transport: 'flight', points: [point(0), point(80)] },
    { id: 'local', points: [point(80), point(81)] },
    { id: 'inbound', transport: 'flight', points: [point(81), point(0)] },
  ])
  const flightWeight = journey.edges.filter(edge => edge.flight).reduce((total, edge) => total + edge.endWeight - edge.startWeight, 0)
  assert(flightWeight / journey.weight <= .150000001)
  assert(samplePlayback(journey, .5)!.point.lng > 80)
  assert(samplePlayback(journey, .5)!.point.lng < 81)
  assert.equal(samplePlayback(journey, 1)!.distanceKm, journey.distanceKm)
})

test('moving point stays on a straight Mercator line at different latitudes', () => {
  const from = point(10, 15), to = point(90, 65)
  const halfway = samplePlayback(preparePlayback([{ id: 'flight', transport: 'flight', points: [from, to] }]), .5)!.point
  assert(Math.abs(projectLocation(halfway.lat, halfway.lng).y - (projectLocation(from.lat, from.lng).y + projectLocation(to.lat, to.lng).y) / 2) < 1e-10)
})

test('follow frames three past weeks and one upcoming week in recorded time', async () => {
  const { followCamera } = await import('../src/journeyPlayback.ts')
  const start = Date.parse('2025-01-01T00:00:00Z')
  const points = Array.from({ length: 61 }, (_, i) => ({ ...point(i), timestamp: new Date(start + i * 86_400_000).toISOString() }))
  const journey = preparePlayback([{ id: 'two-months', points }])
  const bounds = followCamera(journey, .5, { beforeDays: 21, afterDays: 7 })!
  assert(Math.abs(bounds.west - projectLocation(0, 9.5).x) < 1e-9)
  assert(Math.abs(bounds.east - projectLocation(0, 37.5).x) < 1e-9)
})

test('follow camera includes the head at gaps, endpoints and the dateline', async () => {
  const { followCamera } = await import('../src/journeyPlayback.ts')
  const journey = preparePlayback([{ id: 'seam', points: [point(175, 30), point(-175, 35)] }])
  for (const progress of [0, .5, 1]) {
    const bounds = followCamera(journey, progress)!
    const head = projectLocation(samplePlayback(journey, progress)!.point.lat, samplePlayback(journey, progress)!.point.lng)
    const headX = head.x + Math.round((bounds.west + bounds.east) / 2 - head.x)
    assert(headX >= bounds.west && headX <= bounds.east)
    assert(head.y >= bounds.north && head.y <= bounds.south)
    assert(bounds.east - bounds.west < .1)
  }
  assert.equal(followCamera(preparePlayback([]), .5), undefined)
})

test('follow holds its frame through local back-and-forth movement', async () => {
  const { planFollowView } = await import('../src/journeyPlayback.ts')
  const view = { x: .5, y: .5, zoom: 12 }
  for (let i = 0; i < 20; i++) {
    const shift = (i % 2 ? 1 : -1) * .00003
    assert.deepEqual(planFollowView({ west: .5 + shift - .00002, east: .5 + shift + .00002, north: .49997, south: .50003 }, view, 900, 500, 1), view)
  }
  const moved = planFollowView({ west: .501, east: .5011, north: .49997, south: .50003 }, view, 900, 500, 1)
  assert(moved.x > view.x)
  assert(Math.abs(moved.x - .50105) < .0001)
  assert.equal(moved.zoom, view.zoom)
})

test('follow includes intermediate bends rather than just evenly spaced positions', async () => {
  const { followCamera } = await import('../src/journeyPlayback.ts')
  const points = [point(0), point(.01, .1), point(.02), point(.03, -.1), point(.04)]
  const bounds = followCamera(preparePlayback([{ id: 'bends', points }]), .5)!
  for (const point of points) {
    const position = projectLocation(point.lat, point.lng)
    assert(position.x >= bounds.west && position.x <= bounds.east)
    assert(position.y >= bounds.north && position.y <= bounds.south)
  }
})

test('automatic windows grow from short trips to eleven years', async () => {
  const { automaticFollowWindow } = await import('../src/journeyPlayback.ts')
  const cases = [[7, 6 / 24, 2 / 24], [30, 6 / 24, 2 / 24], [90, 7, 2], [365, 10, 3], [730, 7, 14], [1800, 7, 14], [4018, 90, 30]]
  for (const [days, before, after] of cases) {
    const window = automaticFollowWindow(days!)
    assert.equal(window.beforeDays, before)
    assert.equal(window.afterDays, after)
  }
})

test('automatic focus drops a distant flight after two local days while custom retains it', async () => {
  const { followCamera } = await import('../src/journeyPlayback.ts')
  const start = Date.parse('2025-01-01T00:00:00Z')
  const at = (lng: number, day: number) => ({ ...point(lng, 59.9), timestamp: new Date(start + day * 86_400_000).toISOString() })
  const locals = Array.from({ length: 8 }, (_, i) => at(10.75 + (i % 2) * .02, i + 1))
  const journey = preparePlayback([{ id: 'return', transport: 'flight', points: [at(100, 0), locals[0]!] }, { id: 'home', points: locals }])
  const edge = journey.edges.find(edge => edge.startAt === start + 4 * 86_400_000)!
  const progress = (edge.startWeight + edge.endWeight) / (2 * journey.weight)
  const auto = followCamera(journey, progress, { beforeDays: 90, afterDays: 30, settleDays: 2 })!
  const custom = followCamera(journey, progress, { beforeDays: 21, afterDays: 7 })!
  assert(auto.east - auto.west < .001)
  assert(custom.east - custom.west > .1)
})

test('a synthetic year of local Oslo loops does not accumulate micro pans', async () => {
  const { planFollowView } = await import('../src/journeyPlayback.ts')
  const origin = projectLocation(59.91, 10.75)
  let view = { ...origin, zoom: 10 }, movements = 0
  for (let day = 0; day < 365; day++) {
    const dx = Math.sin(day * 1.7) * .000025, dy = Math.cos(day * .7) * .00002
    const next = planFollowView({ west: origin.x + dx - .000025, east: origin.x + dx + .000025, north: origin.y + dy - .000025, south: origin.y + dy + .000025 }, view, 900, 500, 1)
    if (next.x !== view.x || next.y !== view.y) movements++
    view = next
  }
  assert(movements <= 1)
})

test('eleven synthetic years stay framed in a sixty-second overview/follow plan', async () => {
  const { followCamera, automaticFollowWindow, planFollowView } = await import('../src/journeyPlayback.ts')
  const start = Date.parse('2014-01-01T00:00:00Z')
  const at = (day: number, hour: number, lng: number, lat: number): TimelinePoint => ({ ...point(lng, lat), timestamp: new Date(start + (day * 24 + hour) * 3600000).toISOString() })
  const segments: import('../src/routes.ts').RouteSegment[] = []
  let previous = { lng: 10.75, lat: 59.91 }
  for (let day = 0; day < 4018; day++) {
    const abroad = day % 365 >= 100 && day % 365 < 115
    const city = abroad ? { lng: 116.4, lat: 39.9 } : { lng: 10.75, lat: 59.91 }
    if (previous.lng !== city.lng) segments.push({ id: `flight-${day}`, transport: 'flight', points: [at(day, 0, previous.lng, previous.lat), at(day, 6, city.lng, city.lat)] })
    segments.push({ id: `local-${day}`, points: [at(day, 8, city.lng, city.lat), at(day, 18, city.lng + Math.sin(day) * .04, city.lat + Math.cos(day) * .02)] })
    previous = city
  }
  const journey = preparePlayback(segments)
  const options = { ...automaticFollowWindow(4018), playbackSeconds: 60 }
  let view = { x: .5, y: .5, zoom: 1 }
  for (let step = 0; step <= 200; step++) {
    const progress = step / 200
    view = planFollowView(followCamera(journey, progress, options)!, view, 900, 500, -2)
    const head = samplePlayback(journey, progress)!.point
    const position = projectLocation(head.lat, head.lng)
    const x = position.x + Math.round(view.x - position.x)
    assert(Math.abs(x - view.x) * 256 * 2 ** view.zoom <= 450)
    assert(Math.abs(position.y - view.y) * 256 * 2 ** view.zoom <= 250)
  }
})

test('video lookahead anticipates a sparse distant flight before the calendar window reaches it', async () => {
  const { followCamera } = await import('../src/journeyPlayback.ts')
  const start = Date.parse('2025-01-01T00:00:00Z')
  const at = (lng: number, day: number) => ({ ...point(lng, 40), timestamp: new Date(start + day * 86400000).toISOString() })
  const journey = preparePlayback([
    { id: 'before', points: [at(10, 0), at(10.05, 1)] },
    { id: 'flight', transport: 'flight', points: [at(10.05, 30), at(116, 30.5)] },
    { id: 'after', points: [at(116, 31), at(116.05, 32)] },
  ])
  const calendar = followCamera(journey, .42, { beforeDays: 1, afterDays: 1 })!
  const early = followCamera(journey, .42, { beforeDays: 1, afterDays: 1, playbackSeconds: 60, anticipationSeconds: 2 })!
  assert(calendar.east - calendar.west < .001)
  assert(early.east - calendar.east > .01)
})

test('camera zoom is quantized and small changes stay inside the holding region', async () => {
  const { planFollowView } = await import('../src/journeyPlayback.ts')
  let view = { x: .5, y: .5, zoom: 11.5 }
  for (let i = 0; i < 200; i++) {
    const n = Math.sin(i) * .00001
    const next = planFollowView({ west: .4999 + n, east: .5001 + n, north: .49982 + n, south: .50018 + n }, view, 900, 500, -2)
    assert.deepEqual(next, view)
    assert(Number.isInteger(next.zoom * 2))
    view = next
  }
})

test('hard attach zoom widens with daily distance and stays constant within a day', async () => {
  const { attachedCamera, attachedZoom } = await import('../src/journeyPlayback.ts')
  const start = Date.parse('2025-01-01T00:00:00Z')
  const at = (lng: number, hour: number) => ({ ...point(lng, 40), timestamp: new Date(start + hour * 3600000).toISOString() })
  const short = preparePlayback([{ id: 'walk', points: [at(0, 8), at(.01, 12)] }])
  const long = preparePlayback([{ id: 'drive', points: [at(0, 8), at(4, 20)] }])
  const walking = attachedCamera(short, .5)!, driving = attachedCamera(long, .5)!
  assert(attachedZoom(driving, 900, 500, 1) < attachedZoom(walking, 900, 500, 1) - 3)
  assert.strictEqual(attachedCamera(long, .1), attachedCamera(long, .9))
  assert.equal(driving.distanceKm, long.distanceKm)
})

test('fixed attach zoom frames the same geographic extent in preview and export', async () => {
  const { attachedZoom } = await import('../src/journeyPlayback.ts')
  const camera = { distanceKm: 10, worldSpan: .001 }
  const preview = attachedZoom(camera, 300, 300 * 16 / 9, -4, 10)
  const output = attachedZoom(camera, 720, 1280, -4, 10)
  assert(Math.abs(300 / 2 ** preview - 720 / 2 ** output) < 1e-9)
  assert.equal(output, 10)
})

test('hard attach splits travel at midnight and excludes disconnected gaps', async () => {
  const { attachedCamera } = await import('../src/journeyPlayback.ts')
  const at = (lng: number, time: string) => ({ ...point(lng), timestamp: time })
  const journey = preparePlayback([
    { id: 'overnight', points: [at(0, '2025-01-01T22:00:00Z'), at(4, '2025-01-02T02:00:00Z')] },
    { id: 'local', points: [at(90, '2025-01-03T08:00:00Z'), at(90.01, '2025-01-03T09:00:00Z')] },
  ])
  assert(Math.abs(attachedCamera(journey, .1)!.distanceKm - journey.edges[0]!.end / 2) < 1e-8)
  assert(attachedCamera(journey, 1)!.distanceKm < 2)
  assert.equal(attachedCamera(preparePlayback([]), .5), undefined)
})

test('the final two seconds show the completed journey without extending duration', async () => {
  const { playbackTiming } = await import('../src/journeyPlayback.ts')
  assert.equal(playbackTiming(0, 60).journeyProgress, 0)
  assert.equal(playbackTiming(57 / 60, 60).ending, false)
  assert.deepEqual(playbackTiming(58 / 60, 60), { journeyProgress: 1, ending: true, outroProgress: 0, travelSeconds: 58 })
  assert.equal(playbackTiming(59 / 60, 60).outroProgress, .5)
  assert.equal(playbackTiming(1, 60).outroProgress, 1)
})

test('a completed overseas trip does not reappear when local focus later loosens', async () => {
  const { followCamera } = await import('../src/journeyPlayback.ts')
  const start = Date.parse('2025-01-01T00:00:00Z')
  const at = (lng: number, day: number) => ({ ...point(lng, 59.9), timestamp: new Date(start + day * 86400000).toISOString() })
  const journey = preparePlayback([
    { id: 'outbound', transport: 'flight', points: [at(10.75, 0), at(116, 1)] },
    { id: 'abroad', points: [at(116, 2), at(116.1, 7)] },
    { id: 'return', transport: 'flight', points: [at(116.1, 7), at(10.75, 8)] },
    { id: 'home', points: Array.from({length: 9}, (_,i) => at(10.75 + i * 1.5, 8 + i)) },
  ])
  for (let day = 10; day < 16; day++) {
    const edge = journey.edges.find(edge => edge.startAt === start + day * 86400000)!
    const progress = (edge.startWeight + edge.endWeight) / (2 * journey.weight)
    const bounds = followCamera(journey, progress, {beforeDays: 90, afterDays: 30, settleDays: 2})!
    assert(bounds.east - bounds.west < .05, 'old Asia points must remain retired after arrival')
  }
})


test('video focus releases a dense flight one second after arrival and preserves custom history', async () => {
  const { followCamera } = await import('../src/journeyPlayback.ts')
  const start = Date.parse('2025-01-01T00:00:00Z')
  const at = (lng: number, hour: number) => ({ ...point(lng, 59.9), timestamp: new Date(start + hour * 3600000).toISOString() })
  const flight = Array.from({ length: 41 }, (_, i) => at(100 - i * 89.25 / 40, i * 6 / 40))
  const locals = Array.from({ length: 25 }, (_, i) => at(10.75 + (i % 2) * .02, 6 + i))
  const journey = preparePlayback([{ id: 'flight', transport: 'flight', points: flight }, { id: 'local', points: locals }])
  const landing = journey.flights.at(-1)!.endWeight / journey.weight
  const options = { beforeDays: 90, afterDays: 0, exact: true, playbackSeconds: 58, arrivalHoldSeconds: 1 }
  const span = (progress: number, window = options) => {
    const bounds = followCamera(journey, progress, window)!
    return bounds.east - bounds.west
  }
  assert(span(landing * .9) > .1, 'keep the route visible while still flying')
  assert(span(landing + .9 / 58) > .1, 'hold arrival context for one video second')
  assert(span(landing + 1.1 / 58) < .001, 'then focus on local movement')
  const custom = followCamera(journey, landing + 1.1 / 58, { beforeDays: 90, afterDays: 0, exact: true })!
  assert(custom.east - custom.west > .1)
})


test('flight share can increase or decrease without changing distances, geometry or the original journey', () => {
  const original = preparePlayback([
    { id: 'out', transport: 'flight', points: [point(0), point(80)] },
    { id: 'local', points: [point(80), point(81)] },
    { id: 'back', transport: 'flight', points: [point(81), point(0)] },
  ])
  const before = JSON.stringify(original)
  const flightDistance = original.flights.reduce((total, edge) => total + edge.end - edge.start, 0)
  const naturalShare = flightDistance * .04 / (original.distanceKm - flightDistance + flightDistance * .04)
  for (const share of [.01, .1, .15, .25, .4, .95]) {
    const changed = retimePlayback(original, share)
    const flightWeight = changed.flights.reduce((total, edge) => total + edge.endWeight - edge.startWeight, 0)
    assert(Math.abs(flightWeight / changed.weight - Math.min(share, naturalShare)) < 1e-10)
    assert.equal(changed.chunks, original.chunks)
    assert.equal(changed.distanceKm, original.distanceKm)
    assert.equal(samplePlayback(changed, 1)!.distanceKm, original.distanceKm)
    assert(samplePlayback(changed, share / 4)!.point.lng < 80)
    assert(samplePlayback(changed, .5)!.point.lng > 80)
    assert(changed.flights.every(edge => changed.edges.includes(edge)))
  }
  assert.equal(JSON.stringify(original), before)
})

test('flight share stays an upper limit and handles unmixed, empty and invalid inputs', () => {
  const shortFlight = preparePlayback([
    { id: 'flight', transport: 'flight', points: [point(0), point(1)] },
    { id: 'ground', points: [point(1), point(11)] },
  ])
  const changed = retimePlayback(shortFlight, .5)
  assert(changed.flights[0]!.endWeight / changed.weight < .01, 'short flights need not consume the whole allowance')
  for (const segments of [[], [{ id: 'flight', transport: 'flight' as const, points: [point(0), point(80)] }], [{ id: 'ground', points: [point(0), point(1)] }]]) {
    const journey = preparePlayback(segments)
    for (const share of [.01, .95, NaN, Infinity, -2, 2]) {
      const timed = retimePlayback(journey, share)
      assert(Number.isFinite(timed.weight))
      if (timed.edges.length) assert(Number.isFinite(samplePlayback(timed, .5)!.point.lng))
      else assert.equal(samplePlayback(timed, .5), null)
    }
  }
  assert.deepEqual(retimePlayback(shortFlight, NaN), shortFlight)
})
