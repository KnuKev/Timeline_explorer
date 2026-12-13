import { parseTimeline } from './timeline.ts'
import { readChangeLog } from './timelineChanges.ts'

export type TimelineReview = { observedPoints: number; reconstructedPoints: number; flights: string[]; corrections: { record: string; fields: { path: string; before: string; after: string }[] }[]; additionalCorrections: number }
/** A bounded, readable preview, calculated locally before downloading a merge. */
function describe(value: { present: false } | { present: true; value: unknown }): string {
  if (!value.present) return '—'
  if (Array.isArray(value.value)) return `${value.value.length} items`
  if (value.value !== null && typeof value.value === 'object') return '…'
  return String(value.value).slice(0, 160)
}
export function reviewTimeline(document: unknown): TimelineReview {
  const points = parseTimeline(document)
  const log = readChangeLog(document)
  return {
    observedPoints: points.filter(point => !point.reconstruction).length,
    reconstructedPoints: points.filter(point => point.reconstruction).length,
    flights: [...new Set(points.flatMap(point => point.reconstruction ? [point.reconstruction.flight] : []))],
    corrections: log.records.slice(0, 100).map(record => ({ record: record.keys[0]!, fields: record.fields.map(field => ({ path: field.path.join('.'), before: describe(field.before), after: describe(field.after) })) })),
    additionalCorrections: Math.max(0, log.records.length - 100),
  }
}
