import { analyseAdministrativeAreas, type AreaCountry } from './administrativeAreas'
import type { CountryFeature, PlaceEntry } from './places'
import type { TimelinePoint } from './timeline'

type AreaGroup = { country: AreaCountry; points: TimelinePoint[] }
export type AreaRequest = { groups: AreaGroup[] }
export type AreaMessage =
  | { type: 'country'; entries: PlaceEntry[] }
  | { type: 'complete'; failedCountries: string[] }
  | { type: 'error' }

const MAX_CONCURRENT_COUNTRIES = 3

async function loadAreas({ country, points }: AreaGroup) {
  const response = await fetch(`${import.meta.env.BASE_URL}areas/${country}.json.gz`)
  if (!response.ok) throw new Error(`Boundary download failed (${response.status})`)
  const bytes = new Uint8Array(await response.arrayBuffer())
  // Vite can serve .gz files with Content-Encoding, so fetch may already
  // have decompressed the response. Check the body before inflating it.
  const gzip = bytes[0] === 0x1f && bytes[1] === 0x8b
  const body = gzip ? new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip')) : bytes
  const boundaries = await new Response(body).json() as CountryFeature[]
  return analyseAdministrativeAreas(points, country, boundaries)
}

self.onmessage = async ({ data }: MessageEvent<AreaRequest>) => {
  try {
    const failedCountries: string[] = []
    let nextGroup = 0
    async function loadNextCountries() {
      let group: AreaGroup | undefined
      while ((group = data.groups[nextGroup++])) {
        try {
          const entries = await loadAreas(group)
          self.postMessage({ type: 'country', entries } satisfies AreaMessage)
        } catch (error) {
          console.warn('Could not load boundaries for', group.country, error)
          failedCountries.push(group.country)
        }
      }
    }
    await Promise.all(Array.from({ length: Math.min(MAX_CONCURRENT_COUNTRIES, data.groups.length) }, loadNextCountries))
    self.postMessage({ type: 'complete', failedCountries } satisfies AreaMessage)
  } catch (error) {
    console.warn('Could not load administrative boundaries:', error)
    self.postMessage({ type: 'error' } satisfies AreaMessage)
  }
}
