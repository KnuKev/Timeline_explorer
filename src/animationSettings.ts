export const animationSettingsKey = 'timeline-animation-v1'
export const defaultAnimationSettings = {
  duration: '60', format: 'landscape', mapView: 'map' as 'map' | 'globe', camera: 'overview', windowMode: 'auto', attachZoomMode: 'window',
  fixedZoom: 10, customBefore: 6, customAfter: 2, windowUnit: 'hours', flightLeadHours: 3, maxFlightPercent: 15,
  showHeading: true, showDistance: true, showTransport: false,
}
export function parseAnimationSettings(raw: string | null): typeof defaultAnimationSettings {
  const settings = { ...defaultAnimationSettings }
  try {
    const input = JSON.parse(raw ?? '{}')
    if (!input || typeof input !== 'object' || Array.isArray(input)) return settings
    const options = { duration: ['30', '60', '120'], format: ['landscape', 'portrait', 'square'], mapView: ['map', 'globe'], camera: ['overview', 'follow', 'attach'], windowMode: ['auto', 'custom'], attachZoomMode: ['window', 'fixed'], windowUnit: ['hours', 'days'] }
    for (const key of Object.keys(options) as (keyof typeof options)[]) if (options[key].includes(input[key])) Object.assign(settings, { [key]: input[key] })
    const bounds = { fixedZoom: [3, 16], customBefore: [0, 17520], customAfter: [0, 17520], flightLeadHours: [0, 720], maxFlightPercent: [1, 95] }
    for (const key of Object.keys(bounds) as (keyof typeof bounds)[]) if (typeof input[key] === 'number' && Number.isFinite(input[key])) Object.assign(settings, { [key]: Math.max(bounds[key][0]!, Math.min(bounds[key][1]!, input[key])) })
    for (const key of ['showHeading', 'showDistance', 'showTransport'] as const) if (typeof input[key] === 'boolean') settings[key] = input[key]
  } catch { /* An old or inaccessible setting uses safe defaults. */ }
  return settings
}
export function storedAnimationSettings() {
  try { return parseAnimationSettings(localStorage.getItem(animationSettingsKey)) } catch { return { ...defaultAnimationSettings } }
}
