import { buildRouteSegments } from './routes'
import { preparePlayback } from './playbackPreparation'
import type { TimelinePoint } from './timeline'

self.onmessage = (event: MessageEvent<{ points: TimelinePoint[]; allPoints: TimelinePoint[] }>) => {
  try {
    const { points, allPoints } = event.data
    self.postMessage({ journey: preparePlayback(buildRouteSegments(points, allPoints).segments, points) })
  } catch {
    self.postMessage({ error: true })
  }
}
