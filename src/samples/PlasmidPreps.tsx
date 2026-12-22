import { Link } from 'react-router-dom'
import { placeOf, showSampleNumber } from '../domain/samples'
import { useStorageUnits } from './useSamples'

/**
 * Every tube of this plasmid, with what each one measured (V2.15.0). Two preps
 * of the same plasmid are never equally good, and this is where you see which
 * one to reach for.
 */
export function PlasmidPreps({ plasmidId }: { plasmidId: string }) {
  const { units, boxes, samples } = useStorageUnits()
  const preps = samples
    .filter((s) => s.plasmid_id === plasmidId && !s.deleted_at)
    .sort((a, b) => (b.conc_ng_ul ?? -1) - (a.conc_ng_ul ?? -1) || a.number - b.number)
  if (!preps.length) return null
  return (
    <section className="section" aria-labelledby="p-preps">
      <div className="row-between">
        <h2 className="h2" id="p-preps">
          Tubes of it
        </h2>
        <span className="muted small">strongest first</span>
      </div>
      <table className="table">
        <thead>
          <tr>
            <th>Tube</th>
            <th>Where</th>
            <th className="num">ng/µL</th>
            <th className="num">A260/280</th>
            <th className="num">Measured</th>
          </tr>
        </thead>
        <tbody>
          {preps.map((s) => (
            <tr key={s.id}>
              <td>
                <Link to={`/samples/${s.id}`}>
                  <span className="num">{showSampleNumber(s.number)}</span> {s.name}
                </Link>
              </td>
              <td className="muted small">{placeOf(s, boxes, units)}</td>
              <td className="num">{s.conc_ng_ul ?? '—'}</td>
              <td className="num">{s.a260_280 ?? '—'}</td>
              <td className="num muted small">{s.measured_on ?? 'not yet'}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  )
}
