import { useCallback, useEffect, useRef, useState } from 'react'
import type { TimelineDataset } from './timelineIndex'
import type { TimelinePoint } from './timeline'
import type { EditRequest, EditResult } from './edits.worker'
import { editedFilename, pointIdentity } from './timelineEdits'

export function useTimelineEdits(initial: TimelineDataset, initialFile: File) {
  const base = useRef(initial), file = useRef(initialFile), worker = useRef<Worker | null>(null), revision = useRef(0)
  const deleted = useRef<string[]>([]), url = useRef<string | null>(null)
  const [dataset, setDataset] = useState(initial), [filename, setFilename] = useState('')
  const [pending, setPending] = useState<TimelinePoint[]>([]), [busy, setBusy] = useState(false), [applying, setApplying] = useState(false), [error, setError] = useState(false)
  const [download, setDownload] = useState<{ url: string; filename: string } | null>(null)
  const stop = useCallback(() => { revision.current++; worker.current?.terminate(); worker.current = null }, [])
  const clearDownload = useCallback(() => { if (url.current) URL.revokeObjectURL(url.current); url.current = null; setDownload(null) }, [])
  useEffect(() => () => { revision.current++; worker.current?.terminate(); worker.current = null; if (url.current) URL.revokeObjectURL(url.current) }, [])
  useEffect(() => {
    if (!pending.length) return
    const warn = (event: BeforeUnloadEvent) => { event.preventDefault(); event.returnValue = '' }
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [pending.length])

  const load = useCallback((next: TimelineDataset, nextFile: File) => {
    stop(); clearDownload(); base.current = next; file.current = nextFile; deleted.current = []
    setDataset(next); setFilename(nextFile.name); setPending([]); setBusy(false); setApplying(false); setError(false)
  }, [stop, clearDownload])

  function request(ids: string[], apply = false) {
    const version = ++revision.current
    setBusy(true); setApplying(apply); setError(false)
    try {
      const initialize = !worker.current
      worker.current ??= new Worker(new URL('./edits.worker.ts', import.meta.url), { type: 'module' })
      const task = worker.current
      task.onmessage = ({ data }: MessageEvent<EditResult>) => {
        if (worker.current !== task || data.revision !== revision.current) return
        setBusy(false); setApplying(false)
        if ('error' in data) { setError(true); stop(); return }
        if (data.blob) {
          try {
            const name = editedFilename(file.current.name), nextFile = new File([data.blob], name, { type: 'application/json' })
            const nextUrl = URL.createObjectURL(data.blob)
            clearDownload(); url.current = nextUrl
            base.current = data.dataset; file.current = nextFile; deleted.current = []
            setFilename(name); setPending([]); setDataset(data.dataset); setDownload({ url: nextUrl, filename: name })
            stop()
            try {
              const link = document.createElement('a'); link.href = nextUrl; link.download = name
              ;(document.querySelector('.point-edits-dialog') ?? document.body).append(link); link.click(); link.remove()
            } catch { /* The dialog still offers the completed file for manual download. */ }
          } catch { setError(true) }
        } else setDataset(data.dataset)
      }
      task.onerror = () => {
        if (worker.current !== task) return
        stop(); setBusy(false); setApplying(false); setError(true)
      }
      const wanted = new Set(ids)
      const targets = base.current.points.filter(point => wanted.has(point.id)).map(point => ({ id: point.id, identity: pointIdentity(point) }))
      task.postMessage({ revision: version, ...(initialize ? { file: file.current } : {}), targets, apply } satisfies EditRequest)
    } catch { stop(); setBusy(false); setApplying(false); setError(true) }
  }
  function update(ids: string[]) {
    clearDownload(); deleted.current = ids
    const chosen = new Set(ids)
    setPending(base.current.points.filter(point => chosen.has(point.id)))
    if (!ids.length) { stop(); setDataset(base.current); setBusy(false); setApplying(false); setError(false) }
    else request(ids)
  }
  return { dataset, filename, pending, busy, applying, error, download, load,
    dismissDownload: clearDownload,
    cancelApply: () => { if (applying) { stop(); setBusy(false); setApplying(false) } },
    remove: (id: string) => { if (!deleted.current.includes(id)) update([...deleted.current, id]) },
    undo: (id: string) => update(deleted.current.filter(value => value !== id)),
    discard: () => update([]), retry: () => request(deleted.current), apply: () => { if (deleted.current.length && !applying) request(deleted.current, true) },
  }
}
