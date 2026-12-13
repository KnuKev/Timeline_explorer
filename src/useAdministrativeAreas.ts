import { useEffect, useState } from 'react'
import { hasAreaDataset } from './administrativeAreas'
import type { AreaRequest, AreaMessage } from './administrativeAreas.worker'
import type { PlaceEntry } from './places'
import type { TimelinePoint } from './timeline'

type AreaResult = { entries: PlaceEntry[]; failedCountries?: string[] } | { error: true }

export function useAdministrativeAreas(entries: readonly PlaceEntry[] | undefined, pointsById: ReadonlyMap<string, TimelinePoint>) {
  const [attempt, setAttempt] = useState(0)
  const [result, setResult] = useState<{ entries: readonly PlaceEntry[]; pointsById: ReadonlyMap<string, TimelinePoint>; attempt: number; data: AreaResult }>()
  useEffect(() => {
    if (!entries?.length) return
    let worker: Worker | undefined
    let active = true
    const publish = (data: AreaResult) => {
      if (active) setResult({ entries, pointsById, attempt, data })
    }
    const finish = (data: AreaResult) => {
      worker?.terminate()
      publish(data)
    }
    try {
      worker = new Worker(new URL('./administrativeAreas.worker.ts', import.meta.url), { type: 'module' })
      let areas: PlaceEntry[] = []
      worker.onmessage = ({ data }: MessageEvent<AreaMessage>) => {
        if (data.type === 'country') {
          if (!data.entries.length) return
          areas = [...areas, ...data.entries].sort((a, b) =>
            b.days - a.days || b.pointCount - a.pointCount || a.name.localeCompare(b.name) || a.key.localeCompare(b.key))
          publish({ entries: areas })
        } else if (data.type === 'complete') {
          finish({ entries: areas, failedCountries: data.failedCountries })
        } else finish({ error: true })
      }
      worker.onerror = () => finish({ error: true })
      const groups = entries.flatMap(entry => {
        const country = entry.countryCode
        if (!country || !hasAreaDataset(country)) return []
        const points = entry.pointIds.map(id => pointsById.get(id)).filter((point): point is TimelinePoint => Boolean(point))
        return [{ country, points }]
      })
      worker.postMessage({ groups } satisfies AreaRequest)
    } catch {
      queueMicrotask(() => finish({ error: true }))
    }
    return () => {
      active = false
      worker?.terminate()
    }
  }, [entries, pointsById, attempt])
  const data = entries?.length && result && result.entries === entries && result.pointsById === pointsById && result.attempt === attempt ? result.data : undefined
  const failures = data && 'entries' in data ? data.failedCountries : undefined
  return {
    entries: data && 'entries' in data ? data.entries : undefined,
    loading: Boolean(entries?.length && (!data || ('entries' in data && !failures))),
    error: Boolean(data && ('error' in data || (failures?.length && data.entries.length === 0))),
    partial: Boolean(data && 'entries' in data && failures?.length && data.entries.length > 0),
    retry: () => setAttempt(value => value + 1),
  }
}
