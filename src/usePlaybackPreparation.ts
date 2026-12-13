import { useEffect, useState } from 'react'
import type { TimelinePoint } from './timeline'
import type { PlaybackJourney } from './journeyPlayback'

export const emptyJourney: PlaybackJourney = { chunks: [], edges: [], flights: [], distanceKm: 0, weight: 0 }
const cache = new WeakMap<TimelinePoint[], Map<string, PlaybackJourney>>()

export function usePlaybackPreparation(points: TimelinePoint[], allPoints: TimelinePoint[], selectionKey: string) {
  const [result, setResult] = useState<{ points: TimelinePoint[]; journey?: PlaybackJourney; error?: boolean }>()
  const [attempt, setAttempt] = useState(0)
  const cached = cache.get(allPoints)?.get(selectionKey)
  useEffect(() => {
    if (cached) return
    let active = true
    let worker: Worker | undefined
    try {
      worker = new Worker(new URL('./playback.worker.ts', import.meta.url), { type: 'module' })
      worker.onmessage = event => {
        if (!active) return
        const { journey, error } = event.data as { journey?: PlaybackJourney; error?: boolean }
        if (journey) {
          const entries = cache.get(allPoints) ?? new Map<string, PlaybackJourney>()
          entries.set(selectionKey, journey)
          while (entries.size > 2) entries.delete(entries.keys().next().value!)
          cache.set(allPoints, entries)
        }
        setResult({ points, journey, error })
        worker?.terminate()
      }
      worker.onerror = () => { if (active) setResult({ points, error: true }); worker?.terminate() }
      worker.postMessage({ points, allPoints })
    } catch { queueMicrotask(() => { if (active) setResult({ points, error: true }) }) }
    return () => { active = false; worker?.terminate() }
  }, [points, allPoints, selectionKey, attempt, cached])
  const current = result?.points === points ? result : undefined
  return { journey: cached ?? current?.journey ?? emptyJourney, loading: !cached && !current, error: current?.error, retry: () => { setResult(undefined); setAttempt(value => value + 1) } }
}
