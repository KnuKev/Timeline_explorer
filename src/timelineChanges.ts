import { parseTimeline, type TimelinePoint, type TimelineSourceIndex } from './timeline.ts'
import { deleteTimelinePoints, pointIdentity } from './timelineEdits.ts'

type RecordValue = Record<string, unknown>
type Value = { present: false } | { present: true; value: unknown }
export type FieldChange = { path: string[]; before: Value; after: Value }
export type RecordChange = { keys: string[]; fields: FieldChange[] }
export type ChangeLog = { version: 1; deletedPoints: string[]; removedRecords: { key: string; signature: string }[]; records: RecordChange[] }
export const changeLogKey = 'timelineExplorerEdits'
const collections = ['semanticSegments', 'rawSignals', 'timelineObjects', 'locations']
const object = (value: unknown): value is RecordValue => value !== null && typeof value === 'object' && !Array.isArray(value)
const emptyLog = (): ChangeLog => ({ version: 1, deletedPoints: [], removedRecords: [], records: [] })
const forbidden = new Set(['__proto__', 'prototype', 'constructor', changeLogKey])
// Canonical source values, independent of object property order. No internal point IDs.
export const changeSignature = (value: unknown): string => JSON.stringify(value, (_key, item) => object(item)
  ? Object.fromEntries(Object.keys(item).sort().map(key => [key, item[key]])) : item)
const equal = (a: unknown, b: unknown) => changeSignature(a) === changeSignature(b)
const valueAt = (record: unknown, path: string[]): Value => {
  let current = record
  for (const key of path) {
    if (!object(current) || !Object.hasOwn(current, key)) return { present: false }
    current = current[key]
  }
  return { present: true, value: current }
}
const validValue = (value: unknown): value is Value => object(value) && (value.present === false || (value.present === true && Object.hasOwn(value, 'value')))

export function readChangeLog(document: unknown): ChangeLog {
  if (!object(document) || !Object.hasOwn(document, changeLogKey)) return emptyLog()
  const log = document[changeLogKey]
  if (!object(log) || log.version !== 1 || !Array.isArray(log.deletedPoints) || !log.deletedPoints.every(x => typeof x === 'string')
    || !Array.isArray(log.removedRecords) || !log.removedRecords.every(x => object(x) && typeof x.key === 'string' && typeof x.signature === 'string')
    || !Array.isArray(log.records) || !log.records.every(x => object(x) && Array.isArray(x.keys) && x.keys.length && x.keys.every(k => typeof k === 'string')
      && Array.isArray(x.fields) && x.fields.every(f => object(f) && Array.isArray(f.path) && f.path.length && f.path.every(k => typeof k === 'string' && !forbidden.has(k)) && validValue(f.before) && validValue(f.after)))) {
    throw new Error('invalid-change-log')
  }
  return log as ChangeLog
}
export function combineChangeLogs(...logs: ChangeLog[]): ChangeLog {
  const unique = <T,>(values: T[]): T[] => [...new Map(values.map(value => [changeSignature(value), value])).values()]
  return { version: 1, deletedPoints: [...new Set(logs.flatMap(log => log.deletedPoints))].sort(),
    removedRecords: unique(logs.flatMap(log => log.removedRecords)), records: unique(logs.flatMap(log => log.records)) }
}
export function hasChanges(log: ChangeLog) { return !!(log.deletedPoints.length || log.removedRecords.length || log.records.length) }
export function withChangeLog(document: unknown, log: ChangeLog): unknown {
  if (!hasChanges(log)) return document
  return Array.isArray(document) ? { semanticSegments: document, [changeLogKey]: log }
    : object(document) && collections.some(key => Array.isArray(document[key])) ? { ...document, [changeLogKey]: log }
      : { semanticSegments: [document], [changeLogKey]: log }
}
export function rememberPointDeletions(document: unknown, points: TimelinePoint[]): unknown {
  return withChangeLog(document, combineChangeLogs(readChangeLog(document), { ...emptyLog(), deletedPoints: points.map(pointIdentity) }))
}

function recordKey(collection: string, record: unknown): string | undefined {
  if (!object(record)) return
  const legacy = object(record.activitySegment) ? record.activitySegment : object(record.placeVisit) ? record.placeVisit : undefined
  const duration = legacy && object(legacy.duration) ? legacy.duration : undefined
  const position = object(record.position) ? record.position : undefined
  const raw = record.startTime ?? duration?.startTimestamp ?? record.timestamp ?? record.time ?? position?.timestamp
  const ms = raw === undefined ? Number(duration?.startTimestampMs ?? record.timestampMs ?? position?.timestampMs) : typeof raw === 'string' ? Date.parse(raw) : NaN
  if (!Number.isFinite(ms)) return
  const kind = 'activitySegment' in record ? 'activitySegment' : 'placeVisit' in record ? 'placeVisit'
    : 'startTime' in record ? ('activity' in record ? 'activity' : 'visit' in record ? 'visit' : 'path') : 'point'
  // Raw exports may contain several distinct observations at one timestamp.
  // Coordinates distinguish them, including after a manual position correction.
  const point = kind === 'point' ? parseTimeline(record).find(point => Date.parse(point.timestamp) === ms) : undefined
  return `${collection}:${kind}:${ms}${point ? `:${point.lat}:${point.lng}` : ''}`
}
function recordArrays(document: unknown): [string, unknown[]][] {
  if (Array.isArray(document)) return [['semanticSegments', document]]
  if (!object(document)) return []
  const arrays = collections.flatMap(key => Array.isArray(document[key]) ? [[key, document[key]] as [string, unknown[]]] : [])
  return arrays.length ? arrays : [['semanticSegments', [document]]]
}
function indexRecords(document: unknown) {
  const index = new Map<string, unknown[]>()
  for (const [collection, records] of recordArrays(document)) for (const record of records) {
    const key = recordKey(collection, record)
    if (key) index.set(key, [...index.get(key) ?? [], record])
  }
  return index
}
function fieldChanges(before: RecordValue, after: RecordValue, path: string[] = []): FieldChange[] {
  return [...new Set([...Object.keys(before), ...Object.keys(after)])].flatMap(key => {
    // Path samples are merged normally; exact removed observations are handled by deletedPoints.
    if (key === 'timelinePath' || forbidden.has(key)) return []
    const next = [...path, key], a = valueAt(before, [key]), b = valueAt(after, [key])
    if (equal(a, b)) return []
    return a.present && b.present && object(a.value) && object(b.value)
      ? fieldChanges(a.value, b.value, next) : [{ path: next, before: a, after: b }]
  })
}

/** Explicit migration: the second document is the user's corrected master, not another export. */
export function captureTimelineChanges(original: unknown, corrected: unknown) {
  const before = indexRecords(original), after = indexRecords(corrected), log = emptyLog()
  const remaining = new Set(parseTimeline(corrected).map(pointIdentity))
  log.deletedPoints = parseTimeline(original).map(pointIdentity).filter(key => !remaining.has(key))
  const ambiguous: string[] = []
  const timeFields = new Set(['startTime', 'endTime', 'timestamp', 'time', 'timestampMs', 'startTimestamp', 'endTimestamp', 'startTimestampMs', 'endTimestampMs'])
  const withoutTimes = (value: unknown): unknown => Array.isArray(value) ? value.map(withoutTimes)
    : object(value) ? Object.fromEntries(Object.entries(value).filter(([key]) => !timeFields.has(key)).map(([key, value]) => [key, withoutTimes(value)])) : value
  const oldMissing = new Map<string, string[]>(), newMissing = new Map<string, string[]>()
  for (const [records, other, missing] of [[before, after, oldMissing], [after, before, newMissing]] as const) {
    for (const [key, values] of records) if (!other.has(key) && values.length === 1) {
      const signature = changeSignature([key.split(':').slice(0, 2), withoutTimes(values[0])])
      missing.set(signature, [...missing.get(signature) ?? [], key])
    }
  }
  const aliases = new Map<string, string>()
  const rawMissing = (records: Map<string, unknown[]>, other: Map<string, unknown[]>) => {
    const groups = new Map<string, string[]>()
    for (const [key, values] of records) if (!other.has(key) && values.length === 1 && key.split(':')[1] === 'point') {
      const group = key.split(':').slice(0, 3).join(':')
      groups.set(group, [...groups.get(group) ?? [], key])
    }
    return groups
  }
  const oldRaw = rawMissing(before, after), newRaw = rawMissing(after, before)
  for (const [group, keys] of oldRaw) {
    const targets = newRaw.get(group)
    if (keys.length === 1 && targets?.length === 1) aliases.set(keys[0]!, targets[0]!)
  }
  for (const [signature, keys] of oldMissing) {
    const targets = newMissing.get(signature)
    if (keys.length === 1 && targets?.length === 1) aliases.set(keys[0]!, targets[0]!)
  }
  for (const [key, oldRecords] of before) {
    const nextKey = aliases.get(key) ?? key, newRecords = after.get(nextKey)
    if (!newRecords) {
      log.removedRecords.push(...oldRecords.map(record => ({ key, signature: changeSignature(record) })))
    } else if (equal(oldRecords, newRecords)) continue
    else if (oldRecords.length !== 1 || newRecords.length !== 1) ambiguous.push(key)
    else {
      const fields = fieldChanges(oldRecords[0] as RecordValue, newRecords[0] as RecordValue)
      if (fields.length) log.records.push({ keys: [...new Set([key, nextKey])], fields })
    }
  }
  const combined = combineChangeLogs(readChangeLog(original), readChangeLog(corrected), log)
  return { document: withChangeLog(corrected, combined), log: combined, ambiguous }
}

/** Apply to each source before normal merging, so old and corrected variants deduplicate. */
export function applyTimelineChanges(document: unknown, log: ChangeLog) {
  let conflicts = 0, applied = 0, suppressed = 0
  // Resolve successive field edits as a chain. Diverging branches stay unresolved.
  const fields = new Map<string, { keys: Set<string>; path: string[]; edits: FieldChange[] }>()
  for (const record of log.records) for (const field of record.fields) {
    const matches = [...fields.entries()].filter(([, group]) => equal(group.path, field.path) && record.keys.some(key => group.keys.has(key)))
    const group = matches[0]?.[1] ?? { keys: new Set<string>(), path: field.path, edits: [] }
    for (const [key, other] of matches.slice(1)) {
      other.keys.forEach(key => group.keys.add(key)); group.edits.push(...other.edits); fields.delete(key)
    }
    record.keys.forEach(key => group.keys.add(key)); group.edits.push(field)
    fields.set(matches[0]?.[0] ?? changeSignature([record.keys, field.path]), group)
  }
  const rules = new Map<string, { path: string[]; allowed: Value[]; target?: Value }[]>()
  for (const group of fields.values()) {
    const unique = [...new Map(group.edits.map(edit => [changeSignature(edit), edit])).values()]
    const starts = new Set(unique.map(edit => changeSignature(edit.before)))
    const ends = [...new Map(unique.filter(edit => !starts.has(changeSignature(edit.after))).map(edit => [changeSignature(edit.after), edit.after])).values()]
    const outgoing = new Map<string, Set<string>>()
    for (const edit of unique) {
      const key = changeSignature(edit.before), values = outgoing.get(key) ?? new Set<string>()
      values.add(changeSignature(edit.after)); outgoing.set(key, values)
    }
    const terminal = ends.length === 1 ? changeSignature(ends[0]) : undefined
    const reachesTerminal = (start: string) => {
      const visited = new Set<string>()
      while (start !== terminal) {
        if (visited.has(start)) return false
        visited.add(start)
        const next = outgoing.get(start)
        if (!next || next.size !== 1) return false
        start = next.values().next().value!
      }
      return true
    }
    const target = terminal && [...starts].every(reachesTerminal) ? ends[0] : undefined
    if (!target) conflicts++
    const rule = { path: group.path, allowed: unique.flatMap(edit => [edit.before, edit.after]), target }
    for (const key of group.keys) rules.set(key, [...rules.get(key) ?? [], rule])
  }
  const removed = new Map<string, Set<string>>()
  for (const record of log.removedRecords) {
    const signatures = removed.get(record.key) ?? new Set<string>()
    signatures.add(record.signature); removed.set(record.key, signatures)
  }
  function editRecords(collection: string, records: unknown[]) {
    return records.flatMap(record => {
      const key = recordKey(collection, record)
      if (!key) return [record]
      if (removed.get(key)?.has(changeSignature(record))) { suppressed++; return [] }
      const applicable = rules.get(key) ?? []
      if (!applicable.length) return [record]
      if (applicable.some(rule => !rule.target || !rule.allowed.some(value => equal(value, valueAt(record, rule.path))))) {
        conflicts++; return [record]
      }
      const next = structuredClone(record) as RecordValue
      for (const rule of applicable) {
        let parent = next
        for (const part of rule.path.slice(0, -1)) {
          if (!object(parent[part])) parent[part] = {}
          parent = parent[part] as RecordValue
        }
        const key = rule.path.at(-1)!, target = rule.target!
        if (target.present) Object.defineProperty(parent, key, { value: target.value, enumerable: true, configurable: true, writable: true })
        else delete parent[key]
      }
      if (!equal(next, record)) applied++
      return [next]
    })
  }
  let data: unknown
  if (Array.isArray(document)) data = editRecords('semanticSegments', document)
  else if (object(document) && collections.some(key => Array.isArray(document[key]))) {
    data = Object.fromEntries(Object.entries(document).filter(([key]) => key !== changeLogKey).map(([key, value]) => [key, collections.includes(key) && Array.isArray(value) ? editRecords(key, value) : value]))
  } else data = editRecords('semanticSegments', [document])[0] ?? []
  if (log.deletedPoints.length) {
    const sources: TimelineSourceIndex = new Map(), points = parseTimeline(data, sources), deleted = new Set(log.deletedPoints)
    const targets = points.filter(point => deleted.has(pointIdentity(point)))
    if (targets.length) {
      try { data = deleteTimelinePoints(data, points, sources, targets.map(point => point.id)).document; suppressed += targets.length }
      catch { conflicts++; /* Preserve observations rather than deleting unselected nested data. */ }
    }
  }
  return { document: data, conflicts, applied, suppressed }
}
