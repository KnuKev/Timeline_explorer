export type TransportMode = 'flight' | 'ferry' | 'rail' | 'road' | 'walking' | 'cycling'
export type TimelineActivity = {
  id: string; mode: TransportMode; startTimestamp: string; endTimestamp: string; distanceKm: number
  // Keep Google's selected label and confidence for conservative statistics.
  // Qualitative legacy confidence is not a calibrated numeric probability.
  sourceType?: string
  confidence?: number
  confidenceUnavailable?: boolean
  confidenceLevel?: 'low' | 'medium' | 'high'
}

export type Reconstruction = { flight: string; route?: string; evidence: 'photo' | 'estimate'; description: string }

export type TimelinePoint = {
  reconstruction?: Reconstruction
  id: string
  lat: number
  lng: number
  timestamp: string
  // Keep observed paths separate from Google's inferred visits/activity anchors.
  // Routes can then prefer timed path evidence when semantic records conflict.
  source?: 'timelinePath' | 'raw' | 'activity' | 'visit'
  // Consecutive samples from one timelinePath can share a whole-minute offset.
  minutePathLink?: { previousId: string; runDistanceKm: number }
  // Canonical activities are retained on their endpoints, including duplicate
  // endpoints that also occur in a measured path. Alternatives are not imported.
  activities?: TimelineActivity[]
  // Only visits have a known stay interval. Do not infer stays between route points.
  endTimestamp?: string
  kind: 'path' | 'visit'
  label: string
}

type UnknownRecord = Record<string, unknown>

function asRecord(value: unknown): UnknownRecord | null {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    ? (value as UnknownRecord)
    : null
}

function finiteNumber(value: unknown): number | null {
  if (typeof value !== 'number' && (typeof value !== 'string' || value.trim() === '')) return null
  const number = Number(value)
  return Number.isFinite(number) ? number : null
}

function validCoordinate(lat: number | null, lng: number | null): { lat: number; lng: number } | null {
  if (lat === null || lng === null) return null
  if (!Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180) {
    return null
  }
  return { lat, lng }
}

function parseCoordinate(value: unknown): { lat: number; lng: number } | null {
  if (typeof value === 'string') {
    // iOS exports use geo: URIs; Android exports also use degree-marked strings.
    const match = value.trim().match(/^(?:geo:\s*)?([+-]?\d+(?:\.\d+)?)\s*°?\s*,\s*([+-]?\d+(?:\.\d+)?)\s*°?(?:\s*(?:,|;).*)?$/i)
    return match ? validCoordinate(Number(match[1]), Number(match[2])) : null
  }
  const record = asRecord(value)
  if (!record) return null
  const latLng = record.latLng ?? record.LatLng
  if (typeof latLng === 'string') return parseCoordinate(latLng)
  const latE7 = finiteNumber(record.latitudeE7 ?? record.latE7)
  const lngE7 = finiteNumber(record.longitudeE7 ?? record.lngE7)
  return validCoordinate(latE7 === null ? null : latE7 / 1e7, lngE7 === null ? null : lngE7 / 1e7)
}

function isoTime(value: unknown): string | null {
  if (typeof value !== 'string') return null
  const text = value.trim()
  // Require a dated instant, not Date's permissive interpretations of e.g. "1".
  const match = text.match(/^(\d{4})-(\d{2})-(\d{2})T\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:?\d{2})$/i)
  if (!match) return null
  const year = Number(match[1])
  const month = Number(match[2])
  const day = Number(match[3])
  const leapYear = year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0)
  const monthDays = [31, leapYear ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31]
  if (month < 1 || month > 12 || day < 1 || day > monthDays[month - 1]!) return null
  const date = new Date(text)
  return Number.isNaN(date.getTime()) ? null : date.toISOString()
}

function millisecondsTime(value: unknown): string | null {
  const milliseconds = finiteNumber(value)
  if (milliseconds === null) return null
  const date = new Date(milliseconds)
  return Number.isNaN(date.getTime()) ? null : date.toISOString()
}

function transportMode(value: unknown): TransportMode | undefined {
  if (typeof value !== 'string') return undefined
  const type = value.toLowerCase().replace(/[^a-z]/g, '')
  if (['flying', 'inairplane', 'airplane', 'flight', 'inflight'].includes(type)) return 'flight'
  if (['inferry', 'ferry', 'sailing', 'inboat', 'boating'].includes(type)) return 'ferry'
  if (['intrain', 'train', 'intram', 'tram', 'insubway', 'subway'].includes(type)) return 'rail'
  if (['inpassengervehicle', 'invehicle', 'incar', 'driving', 'inbus', 'motorcycling', 'inmotorcycle'].includes(type)) return 'road'
  if (['walking', 'running', 'onfoot'].includes(type)) return 'walking'
  if (['cycling', 'onbicycle', 'bicycling'].includes(type)) return 'cycling'
  return undefined
}

function probability(value: unknown, scale: 1 | 100): number | undefined {
  const number = finiteNumber(value)
  return number !== null && number >= 0 && number <= scale ? number / scale : undefined
}

function confidenceLevel(value: unknown): TimelineActivity['confidenceLevel'] {
  if (typeof value !== 'string') return undefined
  const level = value.trim().toLowerCase()
  return level === 'low' || level === 'medium' || level === 'high' ? level : undefined
}

function legacyConfidenceUnavailable(activity: UnknownRecord, candidate: UnknownRecord | null): boolean {
  // The older mobile export uses a fixed zero for selected-type confidence
  // while omitting activity.probability. Preserve the raw zero but distinguish
  // this observed export representation from an explicit modern zero score.
  // Unavailable confidence does not mean high confidence: consumers still
  // validate the selected mode against timing, geometry and conflicting data.
  return candidate?.probability === '0.000000'
    && !Object.hasOwn(activity, 'probability')
    && typeof candidate.type === 'string' && /^[a-z]+(?: [a-z]+)*$/.test(candidate.type)
    && typeof activity.start === 'string' && activity.start.startsWith('geo:')
    && typeof activity.end === 'string' && activity.end.startsWith('geo:')
    && typeof activity.distanceMeters === 'string' && /^\d+\.\d{6}$/.test(activity.distanceMeters)
    && Number.isFinite(Number(activity.distanceMeters))
}

function legacyProbability(activity: UnknownRecord): number | undefined {
  if (typeof activity.activityType !== 'string' || !Array.isArray(activity.activities)) return undefined
  const key = (type: string) => type.toLowerCase().replace(/[^a-z]/g, '')
  const selected = key(activity.activityType)
  let confidence: number | undefined
  for (const value of activity.activities) {
    const candidate = asRecord(value)
    if (typeof candidate?.activityType !== 'string' || key(candidate.activityType) !== selected) continue
    const valueConfidence = probability(candidate.probability, 100)
    // Duplicate selected labels can occur in merged exports. Do not promote a
    // conflicting low probability by retaining only its higher counterpart.
    if (valueConfidence !== undefined) confidence = Math.min(confidence ?? valueConfidence, valueConfidence)
  }
  return confidence
}

function recordMinuteLinks(run: TimelinePoint[]) {
  if (run.length < 2) return
  const runDistanceKm = distanceKm(run)
  for (let index = 1; index < run.length; index++) {
    run[index]!.minutePathLink ??= { previousId: run[index - 1]!.id, runDistanceKm }
  }
}

export type TimelineSourcePath = (string | number)[]
export type TimelineSourceIndex = Map<string, TimelineSourcePath[]>

export function parseTimeline(input: unknown, sources?: TimelineSourceIndex): TimelinePoint[] {
  const points: TimelinePoint[] = []
  const seen = new WeakSet<object>()
  const pointKeys = new Map<string, TimelinePoint>()
  let activityCount = 0

  const addPoint = (location: unknown, timestamp: string | null, kind: TimelinePoint['kind'], label: string, source: NonNullable<TimelinePoint['source']>, endTimestamp: string | null = null, paths: TimelineSourcePath[] = [], reconstruction?: Reconstruction) => {
    const coordinate = parseCoordinate(location)
    if (!coordinate || !timestamp) return
    const end = kind === 'visit' && endTimestamp && endTimestamp >= timestamp ? endTimestamp : undefined
    const key = `${kind}:${coordinate.lat}:${coordinate.lng}:${timestamp}`
    const existing = pointKeys.get(key)
    if (existing) {
      if (!reconstruction && source !== 'activity') delete existing.reconstruction
      if (sources) sources.set(existing.id, [...sources.get(existing.id) ?? [], ...paths])
      if (end && (!existing.endTimestamp || end > existing.endTimestamp)) existing.endTimestamp = end
      // A duplicate may first appear as an inferred activity endpoint. Retain
      // its stronger provenance when the same observation also has path data.
      if (source === 'timelinePath' || (source === 'raw' && existing.source !== 'timelinePath')) existing.source = source
      return existing
    }
    const point: TimelinePoint = {
      id: kind + '-' + points.length,
      ...coordinate,
      timestamp,
      source,
      ...(reconstruction ? { reconstruction } : {}),
      ...(end ? { endTimestamp: end } : {}),
      kind,
      label,
    }
    points.push(point)
    if (sources) sources.set(point.id, paths)
    pointKeys.set(key, point)
    return point
  }

  const addActivity = (start: unknown, end: unknown, from: string | null, to: string | null, modeValue: unknown, reportedMeters: unknown,
    confidence?: number, level?: TimelineActivity['confidenceLevel'], confidenceUnavailable = false, paths?: [TimelineSourcePath, TimelineSourcePath], reconstruction?: Reconstruction) => {
    const first = addPoint(start, from, 'path', 'Rutepunkt', 'activity', null, paths ? [paths[0]] : [], reconstruction)
    const last = addPoint(end, to, 'path', 'Rutepunkt', 'activity', null, paths ? [paths[1]] : [], reconstruction)
    const mode = transportMode(modeValue)
    if (!mode || !first || !last || !from || !to || to <= from) return
    const reported = finiteNumber(reportedMeters)
    const activity: TimelineActivity = { id: `activity-${activityCount++}`, mode, startTimestamp: from, endTimestamp: to,
      distanceKm: Math.max(distanceKm([first, last]), reported !== null && reported >= 0 ? reported / 1000 : 0),
      ...(typeof modeValue === 'string' ? { sourceType: modeValue } : {}),
      ...(confidence === undefined ? {} : { confidence }),
      ...(confidenceUnavailable && confidence === 0 ? { confidenceUnavailable: true } : {}),
      ...(level === undefined ? {} : { confidenceLevel: level }) }
    // Older Google exports write probability zero even for the selected activity.
    // Retain that canonical mode; routes validate its timing before using it.
    for (const point of first === last ? [first] : [first, last]) (point.activities ??= []).push(activity)
  }

  const visitNode = (value: unknown, path?: TimelineSourcePath, inherited?: Reconstruction) => {
    if (value === null || typeof value !== 'object' || seen.has(value)) return
    seen.add(value)
    if (Array.isArray(value)) {
      value.forEach((item, index) => visitNode(item, path ? [...path, index] : undefined, inherited))
      return
    }

    const record = asRecord(value)
    if (!record) return

    const metadata = asRecord(record.reconstruction)
    const reconstruction: Reconstruction | undefined = metadata ? {
      flight: String(metadata.flight ?? 'Flight'),
      route: typeof metadata.route === 'string' ? metadata.route : undefined,
      evidence: /photo|bilde|IMG_/i.test(JSON.stringify([metadata.sources, metadata.sourceFiles, metadata.sourceFile, metadata.photoUpdate, metadata.geometry])) ? 'photo' : 'estimate',
      description: String(metadata.geometry ?? metadata.note ?? metadata.method ?? ''),
    } : inherited
    const start = isoTime(record.startTime)
    const end = isoTime(record.endTime)

    if (Array.isArray(record.timelinePath)) {
      const minuteRun: TimelinePoint[] = []
      for (const [index, rawPoint] of record.timelinePath.entries()) {
        const item = asRecord(rawPoint)
        const offset = finiteNumber(item?.durationMinutesOffsetFromStartTime)
        const offsetTime = start && offset !== null
          ? millisecondsTime(new Date(start).getTime() + offset * 60_000)
          : null
        const exactTime = isoTime(item?.time) ?? isoTime(item?.timestamp)
        const point = addPoint(item?.point, exactTime ?? offsetTime, 'path', 'Rutepunkt', 'timelinePath', null, path ? [[...path, 'timelinePath', index]] : [], reconstruction)
        const wholeMinute = point && !exactTime && Number.isInteger(offset)
        if (!wholeMinute || point.timestamp !== minuteRun[0]?.timestamp) {
          recordMinuteLinks(minuteRun)
          minuteRun.length = 0
        }
        if (wholeMinute && point !== minuteRun.at(-1)) minuteRun.push(point)
      }
      recordMinuteLinks(minuteRun)
    }

    const visit = asRecord(record.visit)
    const topCandidate = asRecord(visit?.topCandidate)
    if (topCandidate) {
      const semanticType = typeof topCandidate?.semanticType === 'string'
        ? topCandidate.semanticType
        : 'Besøkt sted'
      addPoint(topCandidate.placeLocation, start, 'visit', semanticType === 'Unknown' ? 'Besøkt sted' : semanticType, 'visit', end, path ? [[...path, 'visit', 'topCandidate', 'placeLocation']] : [])
    }

    // Some days only contain activity endpoints, with no timelinePath at all.
    const activity = asRecord(record.activity)
    if (activity) {
      const candidate = asRecord(activity.topCandidate)
      addActivity(activity.start, activity.end, start, end, candidate?.type ?? activity.activityType, activity.distanceMeters,
        candidate?.type == null ? undefined : probability(candidate.probability, 1), undefined, legacyConfidenceUnavailable(activity, candidate), path ? [[...path, 'activity', 'start'], [...path, 'activity', 'end']] : undefined, reconstruction)
    }

    // Older Takeout semantic history represents visits and journeys separately.
    const placeVisit = asRecord(record.placeVisit)
    if (placeVisit) {
      const duration = asRecord(placeVisit.duration)
      const location = asRecord(placeVisit.location)
      const visitStart = isoTime(duration?.startTimestamp) ?? millisecondsTime(duration?.startTimestampMs)
      const visitEnd = isoTime(duration?.endTimestamp) ?? millisecondsTime(duration?.endTimestampMs)
      addPoint(location, visitStart, 'visit', typeof location?.name === 'string' ? location.name : 'Besøkt sted', 'visit', visitEnd, path ? [[...path, 'placeVisit', 'location']] : [])
    }
    const activitySegment = asRecord(record.activitySegment)
    if (activitySegment) {
      const duration = asRecord(activitySegment.duration)
      const segmentStart = isoTime(duration?.startTimestamp) ?? millisecondsTime(duration?.startTimestampMs)
      const segmentEnd = isoTime(duration?.endTimestamp) ?? millisecondsTime(duration?.endTimestampMs)
      addActivity(activitySegment.startLocation, activitySegment.endLocation, segmentStart, segmentEnd, activitySegment.activityType, activitySegment.distance,
        legacyProbability(activitySegment), confidenceLevel(activitySegment.confidence), false, path ? [[...path, 'activitySegment', 'startLocation'], [...path, 'activitySegment', 'endLocation']] : undefined, reconstruction)
    }

    // Records.json, timestamped simplifiedRawPath points, and Android raw positions.
    // Untimed waypoints and likely-location candidates are deliberately not dated.
    const rawTime = isoTime(record.timestamp) ?? millisecondsTime(record.timestampMs)
    if (rawTime) {
      const paths = !path ? [] : path.length && typeof path.at(-1) === 'number' ? [path]
        : ['latitudeE7', 'latE7', 'longitudeE7', 'lngE7', 'latLng', 'LatLng'].filter(key => Object.hasOwn(record, key)).map(key => [...path, key])
      addPoint(record, rawTime, 'path', 'Rutepunkt', 'raw', null, paths)
    }

    Object.entries(record).forEach(([key, item]) => {
      // Change-log snapshots describe history, not observations to put on the map.
      if (key !== 'timelineExplorerEdits' && key !== 'reconstruction') visitNode(item, path ? [...path, key] : undefined, reconstruction)
    })
  }

  visitNode(input, sources ? [] : undefined)
  return points.sort((a, b) => a.timestamp.localeCompare(b.timestamp))
}

export function localDateKey(timestamp: string): string {
  const date = new Date(timestamp)
  const year = date.getFullYear()
  const month = String(date.getMonth() + 1).padStart(2, '0')
  const day = String(date.getDate()).padStart(2, '0')
  return [year, month, day].join('-')
}

export function formatTime(timestamp: string, locale = 'nb-NO'): string {
  return new Intl.DateTimeFormat(locale, { hour: '2-digit', minute: '2-digit' }).format(new Date(timestamp))
}

export function formatLongDate(dateKey: string, locale = 'nb-NO'): string {
  const date = new Date(dateKey + 'T12:00:00')
  return new Intl.DateTimeFormat(locale, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }).format(date)
}

export function distanceKm(points: TimelinePoint[]): number {
  let meters = 0
  for (let index = 1; index < points.length; index += 1) {
    const previous = points[index - 1]
    const current = points[index]
    if (!previous || !current) continue
    const radians = (degrees: number) => (degrees * Math.PI) / 180
    const dLat = radians(current.lat - previous.lat)
    const dLng = radians(current.lng - previous.lng)
    const a =
      Math.sin(dLat / 2) ** 2 +
      Math.cos(radians(previous.lat)) * Math.cos(radians(current.lat)) * Math.sin(dLng / 2) ** 2
    meters += 6_371_000 * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(Math.max(0, 1 - a)))
  }
  return meters / 1000
}
