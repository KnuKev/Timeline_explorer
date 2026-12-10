import { parseTimeline, type TimelinePoint, type TimelineSourceIndex } from './timeline.ts'

export const pointIdentity = (point: TimelinePoint) => `${point.kind}:${point.lat}:${point.lng}:${point.timestamp}`

/** Only group observations at the exact coordinate in the current map selection. */
export function pointsAtLocation(points: readonly TimelinePoint[], selected: TimelinePoint): TimelinePoint[] {
  return points.filter(point => point.lat === selected.lat && point.lng === selected.lng)
}
type Removal = { remove: boolean; children: Map<string | number, Removal> }
const removal = (): Removal => ({ remove: false, children: new Map() })
const removed = Symbol('removed')

/** Delete source registrations, preserving the original document's other fields. */
export function deleteTimelinePoints(input: unknown, base: TimelinePoint[], sources: TimelineSourceIndex, ids: readonly string[]) {
  const wanted = new Set(ids), tree = removal()
  const targets = base.filter(point => wanted.has(point.id))
  if (targets.length !== wanted.size) throw new Error('unknown-point')
  for (const point of targets) {
    const paths = sources.get(point.id)
    if (!paths?.length || paths.some(path => !path.length)) throw new Error('unsupported-point')
    for (const path of paths) {
      let node = tree
      for (const key of path) {
        if (!node.children.has(key)) node.children.set(key, removal())
        node = node.children.get(key)!
      }
      node.remove = true
    }
  }
  function edit(value: unknown, node: Removal): unknown {
    if (node.remove) return removed
    if (!node.children.size) return value
    if (Array.isArray(value)) {
      return value.flatMap((item, index) => {
        const child = node.children.get(index)
        const next = child ? edit(item, child) : item
        return next === removed ? [] : [next]
      })
    }
    if (value && typeof value === 'object') {
      const result = { ...value } as Record<string, unknown>
      for (const [key, child] of node.children) {
        if (!Object.hasOwn(result, key)) throw new Error('source-changed')
        const next = edit(result[String(key)], child)
        if (next === removed) delete result[String(key)]
        else Object.defineProperty(result, key, { value: next, enumerable: true, writable: true, configurable: true })
      }
      return result
    }
    throw new Error('source-changed')
  }
  const document = edit(input, tree)
  const points = parseTimeline(document)
  const expected = new Set(base.filter(point => !wanted.has(point.id)).map(pointIdentity))
  // Never silently remove another registration or leave a duplicate behind.
  if (points.length !== expected.size || points.some(point => !expected.has(pointIdentity(point)))) throw new Error('unsafe-edit')
  return { document, points }
}

/** Keep point selection IDs stable while previewing a pending batch. */
export function stableEditedPoints(points: TimelinePoint[], base: TimelinePoint[]) {
  const original = new Map(base.map(point => [pointIdentity(point), point.id]))
  const ids = new Map(points.map(point => [point.id, original.get(pointIdentity(point))!]))
  return points.map(point => ({ ...point, id: ids.get(point.id)!, ...(point.minutePathLink ? {
    minutePathLink: { ...point.minutePathLink, previousId: ids.get(point.minutePathLink.previousId)! },
  } : {}) }))
}

export function editedFilename(name: string) {
  return `${name.replace(/\.json$/i, '').replace(/-edited$/, '') || 'Timeline'}-edited.json`
}
