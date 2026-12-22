import { useMemo } from 'react'
import { Link } from 'react-router-dom'
import { materialsOf, type Material } from '../domain/experimentBuild'
import type { Module } from '../domain/modules'
import type { Entry, Run } from '../domain/runs'
import { showSampleNumber } from '../domain/samples'
import { useStorageUnits } from '../samples/useSamples'

// Everything the experiment used (V2.18.0), gathered from the protocols it
// ran and from what the runs actually recorded. The protocols say what was
// asked for; the runs say which lot came off the shelf, and which tubes the
// experiment made. One line each, every one a link to its own card.

const KIND_WORD: Record<Material['kind'], string> = {
  reagent: 'Reagent',
  equipment: 'Equipment',
  instrument: 'Instrument',
  culture: 'Culture',
  sample: 'Sample',
  plasmid: 'Plasmid',
}

/** lot numbers the runs recorded, reagent id (or lowercased name) → lot number. */
function lotsUsed(runs: { run: Run; entries: Entry[] }[]): Map<string, string> {
  const out = new Map<string, string>()
  for (const { entries } of runs) {
    for (const e of entries) {
      if (e.kind !== 'value') continue
      const body = e.body as { kind?: string; reagent?: string; reagent_id?: string | null; lot_no?: string }
      if (body.kind !== 'lot' || !body.lot_no) continue
      out.set(`reagent:${body.reagent_id ?? (body.reagent ?? '').toLowerCase()}`, body.lot_no)
    }
  }
  return out
}

export function EverythingUsed({ experimentId, versions, runs }: { experimentId: string; versions: { name: string; modules: Module[] }[]; runs: { run: Run; entries: Entry[] }[] }) {
  const { samples } = useStorageUnits()
  const materials = useMemo(() => materialsOf(versions), [versions])
  const lots = useMemo(() => lotsUsed(runs), [runs])
  const made = samples.filter((s) => s.experiment_ref === experimentId && !s.deleted_at)
  if (!materials.length && !made.length) return null

  return (
    <section className="section" aria-labelledby="s-used">
      <div className="row-between">
        <h2 className="h2" id="s-used">
          Everything used
        </h2>
        <span className="muted small">gathered from the protocols that ran</span>
      </div>
      <table className="table">
        <thead>
          <tr>
            <th>Material</th>
            <th>Which</th>
            <th>What the protocol asked for</th>
            <th>Lot</th>
          </tr>
        </thead>
        <tbody>
          {materials.map((m) => (
            <tr key={m.key}>
              <td>{m.kind === 'reagent' && m.id ? <Link to={`/reagents/${m.id}`}>{m.name}</Link> : m.name}</td>
              <td className="muted small">{KIND_WORD[m.kind]}</td>
              <td className="muted small">{m.detail ?? '—'}</td>
              <td className="num">{lots.get(m.key) ?? '—'}</td>
            </tr>
          ))}
          {made.map((s) => (
            <tr key={s.id}>
              <td>
                <Link to={`/samples/${s.id}`}>
                  <span className="num">{showSampleNumber(s.number)}</span> {s.name}
                </Link>
              </td>
              <td className="muted small">Sample it made</td>
              <td className="muted small">{s.made_as ?? '—'}</td>
              <td className="num">{s.conc_ng_ul === null ? '—' : `${s.conc_ng_ul} ng/µL`}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  )
}
