import { BufferTarget, CanvasSource, Mp4OutputFormat, Output, Quality, WebMOutputFormat, canEncodeVideo } from 'mediabunny'
import type { PlaybackJourney } from './journeyPlayback'
import { createVideoRenderer, validateExportTiles, type VideoOptions } from './videoRenderer'
import { videoBitrate } from './videoCamera'

const encodingHints = { latencyMode: 'quality', contentHint: 'detail' } as const
const encodingQuality = (width: number, height: number) => new Quality({ bitrate: videoBitrate(width, height), bitrateMode: 'variable' })

export async function supportedVideoFormat(width: number, height: number) {
  const options = { width, height, frameRate: 30, quality: encodingQuality(width, height), ...encodingHints }
  if (await canEncodeVideo('avc', options)) return 'mp4' as const
  if (await canEncodeVideo('vp9', options)) return 'webm' as const
  if (await canEncodeVideo('vp8', options)) return 'webm-vp8' as const
  throw new Error('unsupported')
}

export async function exportJourneyVideo(journey: PlaybackJourney, options: VideoOptions, signal: AbortSignal, onProgress: (progress: number) => void, canvas: HTMLCanvasElement) {
  if (!journey.edges.length) throw new Error('empty')
  if (options.tiles && options.mapView !== 'globe') validateExportTiles(options.tiles)
  signal.throwIfAborted()
  const format = await supportedVideoFormat(options.width, options.height)
  const controller = new AbortController()
  const activeSignal = AbortSignal.any([signal, controller.signal])
  const target = new BufferTarget()
  const output = new Output({ target, format: format === 'mp4' ? new Mp4OutputFormat() : new WebMOutputFormat() })
  const source = new CanvasSource(canvas, { codec: format === 'mp4' ? 'avc' : format === 'webm' ? 'vp9' : 'vp8', quality: encodingQuality(options.width, options.height), ...encodingHints, keyFrameInterval: 4 })
  let renderer: ReturnType<typeof createVideoRenderer> | undefined
  let finished = false
  try {
    renderer = createVideoRenderer(canvas, journey, options, activeSignal)
    output.addVideoTrack(source, { frameRate: 30 })
    await document.fonts.ready
    activeSignal.throwIfAborted()
    await output.start()
    const frames = Math.round(options.duration * 30)
    for (let i = 0; i < frames; i++) {
      activeSignal.throwIfAborted()
      await renderer.draw(i / (frames - 1) * options.duration)
      await source.add(i / 30, 1 / 30)
      activeSignal.throwIfAborted()
      onProgress((i + 1) / frames * .98)
      if (i % 5 === 0) await new Promise(resolve => setTimeout(resolve, 0))
    }
    source.close()
    await output.finalize()
    activeSignal.throwIfAborted()
    finished = true
    onProgress(1)
    return { blob: new Blob([target.buffer!], { type: format === 'mp4' ? 'video/mp4' : 'video/webm' }), extension: format === 'mp4' ? 'mp4' : 'webm' }
  } finally {
    controller.abort()
    if (!finished) { try { await output.cancel() } catch { /* The encoder may already have failed. */ } }
    renderer?.dispose()
  }
}
