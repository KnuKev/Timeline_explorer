import { parseTimeline, type TimelineSourceIndex } from './timeline'
import { prepareTimeline, type TimelineDataset } from './timelineIndex'
import { rememberPointDeletions } from './timelineChanges'
import { deleteTimelinePoints, pointIdentity, stableEditedPoints } from './timelineEdits'

export type EditRequest = { revision: number; file?: File; targets: { id: string; identity: string }[]; apply: boolean }
export type EditResult = { revision: number; dataset: TimelineDataset; blob?: Blob } | { revision: number; error: true }
let source: Promise<{ document: unknown; points: ReturnType<typeof parseTimeline>; sources: TimelineSourceIndex }> | undefined
let latest = 0
self.onmessage = async ({ data }: MessageEvent<EditRequest>) => {
  latest = data.revision
  try {
    if (data.file) source = data.file.text().then(text => {
      const document: unknown = JSON.parse(text), sources: TimelineSourceIndex = new Map()
      return { document, points: parseTimeline(document, sources), sources }
    })
    if (!source) throw new Error('no-source')
    const original = await source
    if (data.revision !== latest) return
    const ids = data.targets.map(target => target.id), chosen = new Set(ids)
    const actual = new Map(original.points.filter(point => chosen.has(point.id)).map(point => [point.id, pointIdentity(point)]))
    if (data.targets.some(target => actual.get(target.id) !== target.identity)) throw new Error('source-changed')
    const edited = deleteTimelinePoints(original.document, original.points, original.sources, ids)
    const points = data.apply ? edited.points : stableEditedPoints(edited.points, original.points)
    const dataset = prepareTimeline(points)
    const blob = data.apply ? new Blob([JSON.stringify(rememberPointDeletions(edited.document, original.points.filter(point => chosen.has(point.id))))], { type: 'application/json' }) : undefined
    self.postMessage({ revision: data.revision, dataset, blob } satisfies EditResult, { transfer: dataset.days.map(day => day.indices.buffer as ArrayBuffer) })
  } catch { self.postMessage({ revision: data.revision, error: true } satisfies EditResult) }
}
