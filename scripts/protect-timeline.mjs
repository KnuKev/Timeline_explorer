// Run with: node --import ./scripts/register-typescript.mjs scripts/protect-timeline.mjs original.json corrected.json protected.json
import { readFile, writeFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { captureTimelineChanges, readChangeLog } from '../src/timelineChanges.ts'
import { parseTimeline } from '../src/timeline.ts'
import { pointIdentity } from '../src/timelineEdits.ts'
import { mergeTimelineFiles } from '../src/timelineMerge.ts'

const args = process.argv.slice(2)
if (args.length !== 3) throw new Error('Expected original.json corrected.json protected.json')
const [originalPath, correctedPath, outputPath] = args.map(value => resolve(value))
if (outputPath === originalPath || outputPath === correctedPath) throw new Error('Choose a new output file; source files are never overwritten.')
const [original, corrected] = await Promise.all([originalPath, correctedPath].map(async path => JSON.parse(await readFile(path, 'utf8'))))
const migration = captureTimelineChanges(original, corrected)
if (migration.ambiguous.length) throw new Error(`${migration.ambiguous.length} ambiguous record groups require review; no file was written.`)
const expected = parseTimeline(corrected)
function observations(document) {
  return parseTimeline(document).map(point => JSON.stringify([pointIdentity(point), point.endTimestamp, point.label,
    point.activities?.map(({ id: _id, ...activity }) => JSON.stringify(activity)).sort()])).sort()
}
const expectedObservations = JSON.stringify(observations(corrected))
if (JSON.stringify(observations(migration.document)) !== expectedObservations) throw new Error('Change-log attachment altered map data; no file was written.')
// A new full Google export can include all the old, uncorrected observations.
// Verify this exact case against the actual corrected master, including modes and times.
for (const pair of [[migration.document, original], [original, migration.document]]) {
  const result = mergeTimelineFiles(...pair)
  if (result.summary.edits?.conflicts) throw new Error(`${result.summary.edits.conflicts} edit conflicts require review; no file was written.`)
  if (JSON.stringify(observations(result.data)) !== expectedObservations) throw new Error('Merging the original changes the corrected observations; no file was written.')
}
const data = JSON.stringify(migration.document)
if (JSON.stringify(observations(JSON.parse(data))) !== expectedObservations) throw new Error('Round-trip validation failed; no file was written.')
await writeFile(outputPath, data, { flag: 'wx' })
const log = readChangeLog(migration.document)
console.log(JSON.stringify({ outputPath, points: expected.length, protectedPointDeletions: log.deletedPoints.length,
  removedRecords: log.removedRecords.length, correctedRecords: log.records.length,
  correctedFields: log.records.reduce((total, record) => total + record.fields.length, 0),
  fieldPaths: [...new Set(log.records.flatMap(record => record.fields.map(field => field.path.join('.'))))],
  validation: 'Both merge orders preserve corrected observations, activity modes, times and labels.' }, null, 2))
