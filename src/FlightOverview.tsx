import { useMemo, useState } from 'react'
import type { TimelinePoint } from './timeline'
import { buildRouteSegments } from './routes'
import type { Language } from './i18n'

function FlightOverviewContents({ points, language }: { points: TimelinePoint[]; language: Language }) {
  const flights = useMemo(() => {
    const records = new Map<string, { name: string; start: string; end: string; source: string; description?: string }>()
    for (const point of points) {
      const reconstruction = point.reconstruction
      if (reconstruction) {
        const key = `reconstruction:${reconstruction.flight}`
        const record = records.get(key)
        if (record) { record.start = point.timestamp < record.start ? point.timestamp : record.start; record.end = point.timestamp > record.end ? point.timestamp : record.end }
        else records.set(key, { name: [reconstruction.flight, reconstruction.route].filter(Boolean).join(' · '), start: point.timestamp, end: point.timestamp, source: reconstruction.evidence === 'photo' ? (language === 'nb' ? 'Bildestøttet rekonstruksjon' : 'Photo-supported reconstruction') : (language === 'nb' ? 'Estimat' : 'Estimate'), description: reconstruction.description })
      }
      for (const activity of point.activities ?? []) if (activity.mode === 'flight' && !reconstruction) {
        records.set(activity.id, { name: language === 'nb' ? 'Registrert flyreise' : 'Recorded flight', start: activity.startTimestamp, end: activity.endTimestamp, source: language === 'nb' ? 'Tidslinjens transportregistrering' : 'Timeline transport record' })
      }
    }
    // Include flights inferred by the same route classifier used on the map.
    for (const segment of buildRouteSegments(points).segments) if (segment.transport === 'flight') {
      const start = segment.points[0]!.timestamp, end = segment.points.at(-1)!.timestamp
      if ([...records.values()].some(record => start <= record.end && end >= record.start)) continue
      records.set(segment.id, { name: language === 'nb' ? 'Antatt flyreise' : 'Inferred flight', start, end, source: language === 'nb' ? 'Utledet fra avstand og tid' : 'Inferred from distance and time' })
    }
    return [...records.values()].sort((a, b) => a.start.localeCompare(b.start))
  }, [points, language])
  return <div><p>{flights.length} {language === 'nb' ? 'flyreiser i perioden' : 'flights in this period'}</p>
    <p>{language === 'nb' ? 'Flypunkter teller ikke som besøk. Rekonstruerte ruter og tidspunkt er omtrentlige.' : 'Flight points do not count as visits. Reconstructed routes and timestamps are approximate.'}</p>
    {flights.map((flight, index) => <details key={index}><summary>{flight.start.slice(0, 10)} · {flight.name}</summary><p>{flight.source}</p><p>{flight.start} – {flight.end}</p>{flight.description && <p>{flight.description}</p>}</details>)}
  </div>
}

export default function FlightOverview({ points, language }: { points: TimelinePoint[]; language: Language }) {
  const [open, setOpen] = useState(false)
  return <details className="flight-overview" onToggle={event => setOpen(event.currentTarget.open)}><summary>{language === 'nb' ? 'Flyreiser og datagrunnlag' : 'Flights and evidence'}</summary>{open && <FlightOverviewContents points={points} language={language} />}</details>
}
