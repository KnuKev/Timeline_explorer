import type { TransportMode } from './timeline'
import { getMapColors } from './mapAppearance'

/** Shared 24px glyphs for the interface, both previews and encoded video. */
export const transportIconPaths: Record<TransportMode, string[]> = {
  flight: ['M12 3a2 2 0 0 1 2 2v4l7 4v2l-7-2v5l2 2v1l-4-1-4 1v-1l2-2v-5l-7 2v-2l7-4V5a2 2 0 0 1 2-2Z'],
  road: ['m5 9 2-5h10l2 5M4 16v3m16-3v3M3 9h18v7H3Z', 'M6 12h2m8 0h2'],
  rail: ['M8 3h8a3 3 0 0 1 3 3v9a3 3 0 0 1-3 3H8a3 3 0 0 1-3-3V6a3 3 0 0 1 3-3Z', 'M5 10h14M12 3v7M8 18l-3 3m11-3 3 3M8 14h1m6 0h1'],
  ferry: ['M6 11V6h12v5M9 6V3h6v3', 'm3 13 9-3 9 3-3 6H6Z', 'M3 21q3-3 6 0 3-3 6 0 3-3 6 0'],
  walking: ['M15 4a1.5 1.5 0 1 1-3 0 1.5 1.5 0 0 1 3 0Z', 'm8 13 2-5 4 1 3 5 3 1M14 9l-3 7-4 5m4-5 5 5'],
  cycling: ['M10 17a4 4 0 1 1-8 0 4 4 0 0 1 8 0Zm12 0a4 4 0 1 1-8 0 4 4 0 0 1 8 0Z', 'm6 17 5-9 4 9H6l-2-8H2m9-1h5m2 9-3-12h-3'],
}

export const TRANSPORT_MARKER_SIZE = 28
const glyphCache = new Map<TransportMode, Path2D[]>()

export function transportMarkerSvg(mode: TransportMode | undefined, dark: boolean): string {
  const colors = getMapColors(dark)
  const glyph = mode ? `<g transform="translate(6 6) scale(.6666667)" fill="none" stroke="${dark ? '#14253a' : '#ffffff'}" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${transportIconPaths[mode].map(path => `<path d="${path}"/>`).join('')}</g>` : ''
  return `<svg xmlns="http://www.w3.org/2000/svg" width="28" height="28" viewBox="0 0 28 28" aria-hidden="true"><circle cx="14" cy="14" r="${mode ? 12 : 8}" fill="${colors.route}" stroke="${colors.border}" stroke-width="2.5"/>${glyph}</svg>`
}

export function drawTransportMarker(ctx: CanvasRenderingContext2D, x: number, y: number, mode: TransportMode | undefined, dark: boolean) {
  const colors = getMapColors(dark)
  ctx.save()
  ctx.setLineDash([])
  ctx.fillStyle = colors.route; ctx.strokeStyle = colors.border; ctx.lineWidth = 2.5
  ctx.beginPath(); ctx.arc(x, y, mode ? 12 : 8, 0, Math.PI * 2); ctx.fill(); ctx.stroke()
  if (mode) {
    let paths = glyphCache.get(mode)
    if (!paths) { paths = transportIconPaths[mode].map(path => new Path2D(path)); glyphCache.set(mode, paths) }
    ctx.translate(x - 8, y - 8); ctx.scale(2 / 3, 2 / 3)
    ctx.strokeStyle = dark ? '#14253a' : '#ffffff'; ctx.lineWidth = 1.8
    ctx.lineCap = 'round'; ctx.lineJoin = 'round'
    for (const path of paths) ctx.stroke(path)
  }
  ctx.restore()
}

export function transportMarkerImage(mode: TransportMode | undefined, dark: boolean): ImageData {
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = TRANSPORT_MARKER_SIZE * 2
  const ctx = canvas.getContext('2d')!
  ctx.scale(2, 2)
  drawTransportMarker(ctx, TRANSPORT_MARKER_SIZE / 2, TRANSPORT_MARKER_SIZE / 2, mode, dark)
  return ctx.getImageData(0, 0, canvas.width, canvas.height)
}
