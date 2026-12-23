import { LabShare, useLabMark } from '../lab/LabShare'
import { useMemo, useRef, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { COMPUTER } from '../lib/platform'
import { useAction } from '../lib/useAction'
import { Empty, PageHead } from '../pages/Page'
import { useOpenTab } from '../shell/tabs'
import { MAX_BINARY_BYTES, PLASMID_EXT } from '../storage/folder/folderStore'
import { useCanWrite, useStorage } from '../storage/StorageProvider'
import { bpLabel, gcPercent, reverseComplement } from '../domain/enzymes'
import { readSequenceFile } from '../domain/genbank'
import {
  annealing,
  bindings,
  cleanSequence,
  meltingTemperature,
  newPrimer,
  PRIMER_PURPOSES,
  primerRow,
  primerTm,
  purposeLabel,
  type Plasmid,
  type Primer,
  type PrimerPurpose,
} from '../domain/plasmids'
import { Num, Text, tmLabel, usePlasmidRecords, usePlasmids, usePrimerRecords, usePrimers } from './PlasmidsPages'

// The primer repository: its own list and its own page for each oligo, with
// the things a primer actually has — what it was ordered for, the
// modification on its ends, the vendor and order number, the stock it was
// resuspended to, and where in the freezer it sits.
//
// What binds where is never typed in: the sequence is searched against every
// plasmid in the repository, both strands, and the matches are listed with a
// way through to that plasmid's editor.

const ACCEPT = PLASMID_EXT.map((e) => `.${e}`).join(',')

const day = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) : '—')

/** Where this primer binds, over the whole repository. */
export function bindingPlasmids(primer: Pick<Primer, 'sequence'>, plasmids: Plasmid[]) {
  return plasmids
    .map((plasmid) => ({ plasmid, hits: bindings(primer.sequence, plasmid) }))
    .filter((x) => x.hits.length > 0)
}

export function PrimersPage() {
  const { storage } = useStorage()
  const { canWrite, reason } = useCanWrite('primers')
  const primers = usePrimerRecords(false, true)
  const plasmids = usePlasmidRecords(false, true)
  const mark = useLabMark('primers')
  const { busy, error, run } = useAction()
  const navigate = useNavigate()
  const openTab = useOpenTab()
  const [find, setFind] = useState('')
  const [purpose, setPurpose] = useState<PrimerPurpose | 'all'>('all')
  const [said, setSaid] = useState<string | null>(null)
  const input = useRef<HTMLInputElement>(null)

  const q = find.trim().toLowerCase()
  const shown = primers.filter(
    (p) =>
      (purpose === 'all' || p.purpose === purpose) &&
      (!q || `${p.name} ${p.sequence} ${p.binds ?? ''} ${p.vendor ?? ''} ${p.order_ref ?? ''} ${p.location ?? ''}`.toLowerCase().includes(q)),
  )

  const create = () =>
    run(async () => {
      const p = newPrimer('New primer')
      await storage.save('primers', primerRow(p))
      navigate(`/primers/${p.id}`)
    })

  /** Takes only the primers out of a file: a SnapGene .dna file carries them. */
  const importFrom = (files: File[]) =>
    run(async () => {
      let added = 0
      let seen = 0
      for (const file of files) {
        if (file.size > MAX_BINARY_BYTES) throw new Error(`${file.name} is over the ${MAX_BINARY_BYTES / 1024 / 1024} MB limit.`)
        const parsed = await readSequenceFile(file)
        for (const found of parsed?.primers ?? []) {
          seen++
          if (primers.some((x) => x.sequence === found.sequence)) continue
          await storage.save('primers', primerRow({ ...newPrimer(found.name), sequence: found.sequence, notes: found.note }))
          added++
        }
      }
      if (input.current) input.current.value = ''
      setSaid(seen ? `${added} primer${added === 1 ? '' : 's'} added, ${seen - added} already in the repository.` : 'No primers in that file. SnapGene .dna files carry them; GenBank files do not.')
    })

  return (
    <>
      <PageHead
        crumb="Repository"
        title="Primers"
        actions={
          canWrite && (
            <>
              <button className="btn" onClick={() => openTab('/primers/design', 'Primer designer')}>
                Design a pair
              </button>
              <label className="btn" style={{ cursor: 'pointer' }}>
                Import from a file
                <input
                  ref={input}
                  type="file"
                  accept={ACCEPT}
                  multiple
                  aria-label="Import primers from a file"
                  style={{ display: 'none' }}
                  disabled={busy}
                  onChange={(e) => void importFrom(Array.from(e.target.files ?? []))}
                />
              </label>
              <button className="btn primary" disabled={busy} onClick={create}>
                New primer
              </button>
            </>
          )
        }
      />
      <div className="page wide">
        {error && (
          <p className="error" role="alert">
            {error}
          </p>
        )}
        {said && (
          <p className="notice" role="status">
            {said}
          </p>
        )}
        {!canWrite && <p className="hint">{reason ?? `The repository is written up on the ${COMPUTER}.`}</p>}
        <div className="row-fields">
          <div className="field">
            <label htmlFor="pr-find">Search</label>
            <input id="pr-find" className="input" value={find} placeholder="Name, sequence, vendor, box" onChange={(e) => setFind(e.target.value)} />
          </div>
          <div className="field">
            <label htmlFor="pr-purpose">Purpose</label>
            <select id="pr-purpose" className="input" value={purpose} onChange={(e) => setPurpose(e.target.value as PrimerPurpose | 'all')}>
              <option value="all">All</option>
              {PRIMER_PURPOSES.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.label}
                </option>
              ))}
            </select>
          </div>
        </div>

        {shown.length === 0 ? (
          <Empty title={primers.length ? 'Nothing matches' : 'No primers yet'}>
            {primers.length ? 'Try a shorter search, or All purposes.' : 'A primer you add appears here with its melting temperature worked out from the sequence, and with every plasmid it binds.'}
          </Empty>
        ) : (
          <table className="tbl primers">
            <thead>
              <tr>
                <th>Name</th>
                <th>Purpose</th>
                <th>Direction</th>
                <th>Length</th>
                <th>Tm</th>
                <th>Binds</th>
                <th>Where it is</th>
              </tr>
            </thead>
            <tbody>
              {shown.map((p) => {
                const where = bindingPlasmids(p, plasmids)
                return (
                  <tr key={p.id} className="clickable" onClick={() => navigate(`/primers/${p.id}`)}>
                    <td>
                      {p.name}
                      {mark(p.id)}
                    </td>
                    <td>{purposeLabel(p.purpose)}</td>
                    <td>{p.direction === 'fwd' ? 'Forward' : 'Reverse'}</td>
                    <td className="num">{p.sequence.length || '—'}</td>
                    <td className="num">{tmLabel(primerTm(p))}</td>
                    <td>{where.length ? where.map((w) => w.plasmid.name).join(', ') : p.binds ?? '—'}</td>
                    <td>{p.location ?? '—'}</td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        )}
      </div>
    </>
  )
}

// ------------------------------------------------------------------ one primer

export function PrimerPage() {
  const { id } = useParams()
  const { storage } = useStorage()
  const { canWrite } = useCanWrite('primers')
  const primers = usePrimers()
  const plasmids = usePlasmids()
  const { busy, error, run } = useAction()
  const navigate = useNavigate()
  const openTab = useOpenTab()
  const mine = useRef<Primer | null>(null)

  const primer = primers.find((p) => p.id === id)
  const where = useMemo(() => (primer ? bindingPlasmids(primer, plasmids) : []), [primer, plasmids])
  const partners = useMemo(
    () =>
      primer
        ? primers
            .filter((p) => p.id !== primer.id && p.direction !== primer.direction && p.plasmid_ids.some((x) => primer.plasmid_ids.includes(x)))
            .map((p) => ({ p, ta: annealing(primerTm(primer), primerTm(p)) }))
        : [],
    [primer, primers],
  )

  if (!primer)
    return (
      <>
        <PageHead crumb="Repository" title="Not found" />
        <div className="page">
          <Empty title="No such primer">
            <Link to="/primers" className="linkbtn">
              All primers
            </Link>
          </Empty>
        </div>
      </>
    )

  const save = (patch: Partial<Primer>) => {
    const next = { ...(mine.current ?? primer), ...patch }
    mine.current = next
    return run(() => storage.save('primers', primerRow(next)))
  }

  return (
    <>
      <PageHead
        crumb={`Primer${primer.purpose ? ` · ${purposeLabel(primer.purpose)}` : ''}`}
        title={primer.name}
        actions={
          canWrite && (
            <button
              className="btn"
              disabled={busy}
              onClick={() => {
                if (!confirm(`Archive “${primer.name}”? It leaves the repository and waits in Settings → Archive until you restore it or delete it for good.`)) return
                void save({ archived_at: new Date().toISOString() }).then(() => navigate('/primers'))
              }}
            >
              Archive
            </button>
          )
        }
      />
      <div className="page">
        <LabShare kind="primers" id={primer.id} />
        {error && (
          <p className="error" role="alert">
            {error}
          </p>
        )}
        {!canWrite && <p className="hint">{`A primer is written up on the ${COMPUTER}.`}</p>}

        <section className="section" aria-labelledby="pr-seq-head">
          <h2 className="h2" id="pr-seq-head">
            The oligo
          </h2>
          {/* Only the sign-in state disables a field, never a save in flight:
              a keystroke typed while an earlier save lands must not be lost. */}
          <PrimerFields primer={primer} disabled={!canWrite} onChange={(patch) => void save(patch)} />
        </section>

        <section className="section" aria-labelledby="pr-binds">
          <h2 className="h2" id="pr-binds">
            Where it binds
          </h2>
          {where.length === 0 ? (
            <p className="hint">
              Not found in any plasmid in the repository. The search is exact, on both strands, and runs over the origin of a circular plasmid; a primer with an overhang will
              not match until the overhang is taken off.
            </p>
          ) : (
            <table className="tbl primers">
              <thead>
                <tr>
                  <th>Plasmid</th>
                  <th>At</th>
                  <th>Strand</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {where.map(({ plasmid, hits }) => (
                  <tr key={plasmid.id}>
                    <td>{plasmid.name}</td>
                    <td className="num">{hits.map((h) => h.at).join(', ')}</td>
                    <td>{hits.every((h) => h.strand === 1) ? 'Forward' : hits.every((h) => h.strand === -1) ? 'Reverse' : 'Both'}</td>
                    <td>
                      <button className="btn" onClick={() => openTab(`/plasmids/${plasmid.id}`, plasmid.name)}>
                        Open the map
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </section>

        {partners.length > 0 && (
          <section className="section" aria-labelledby="pr-pairs">
            <h2 className="h2" id="pr-pairs">
              Pairs with
            </h2>
            <p className="hint">Primers on the same plasmid pointing the other way, with the annealing temperature 3 °C under the lower Tm.</p>
            <ul className="plain">
              {partners.map(({ p, ta }) => (
                <li key={p.id}>
                  <Link to={`/primers/${p.id}`} className="linkbtn">
                    {p.name}
                  </Link>{' '}
                  <small className="muted">
                    Tm {tmLabel(primerTm(p))}
                    {ta !== null ? ` · Ta ${ta.toFixed(1)} °C` : ''}
                  </small>
                </li>
              ))}
            </ul>
          </section>
        )}
      </div>
    </>
  )
}

export function PrimerFields({ primer, disabled, onChange }: { primer: Primer; disabled: boolean; onChange: (patch: Partial<Primer>) => void }) {
  const plasmids = usePlasmids()
  const [name, setName] = useState(primer.name)
  const [sequence, setSequence] = useState(primer.sequence)
  const bases = cleanSequence(sequence)
  // From what is in the box, not from what was last saved, so the figure
  // moves with the typing.
  const calculated = meltingTemperature(bases)
  return (
    <div className="stack">
      <div className="field">
        <label htmlFor="prf-name">Name</label>
        <input
          id="prf-name"
          className="input"
          value={name}
          disabled={disabled}
          onChange={(e) => setName(e.target.value)}
          onBlur={() => name.trim() && name !== primer.name && onChange({ name: name.trim() })}
        />
      </div>
      <div className="field">
        <label htmlFor="prf-seq">Sequence</label>
        <textarea
          id="prf-seq"
          className="input mono"
          rows={3}
          value={sequence}
          disabled={disabled}
          onChange={(e) => setSequence(e.target.value)}
          onBlur={() => bases !== primer.sequence && onChange({ sequence: bases })}
        />
        <p className="hint">
          {bases.length ? `${bases.length} bases · ${gcPercent(bases).toFixed(0)} % GC` : 'Paste the oligo as ordered'}
          {calculated !== null ? ` · Tm ${calculated.toFixed(1)} °C calculated` : bases.length ? ' · Tm needs 8 plain bases or more' : ''}
          {bases.length ? ` · reverse complement ${reverseComplement(bases).slice(0, 40)}` : ''}
        </p>
      </div>
      <div className="row-fields">
        <div className="field">
          <label id="prf-dir">Direction</label>
          <div className="choices" role="group" aria-labelledby="prf-dir">
            {(['fwd', 'rev'] as const).map((d) => (
              <button key={d} type="button" aria-pressed={primer.direction === d} disabled={disabled} onClick={() => onChange({ direction: d })}>
                {d === 'fwd' ? 'Forward' : 'Reverse'}
              </button>
            ))}
          </div>
        </div>
        <div className="field">
          <label htmlFor="prf-purpose">Purpose</label>
          <select id="prf-purpose" className="input" value={primer.purpose ?? ''} disabled={disabled} onChange={(e) => onChange({ purpose: (e.target.value || null) as PrimerPurpose | null })}>
            <option value="">Not said</option>
            {PRIMER_PURPOSES.map((p) => (
              <option key={p.id} value={p.id}>
                {p.label}
              </option>
            ))}
          </select>
        </div>
        <Num
          label="Tm (°C)"
          value={primer.tm}
          step="0.1"
          disabled={disabled}
          placeholder={calculated !== null ? calculated.toFixed(1) : ''}
          hint="Empty uses the calculated figure."
          onChange={(tm) => onChange({ tm })}
        />
      </div>
      <div className="row-fields">
        <Text
          label="Modification"
          value={primer.modification}
          disabled={disabled}
          onChange={(modification) => onChange({ modification })}
          hint="A 5′ phosphate, biotin, a fluorophore, a tail."
        />
        <Text label="Binds" value={primer.binds} disabled={disabled} onChange={(binds) => onChange({ binds })} hint="In your words, for anything the search cannot find." />
      </div>
      <div className="row-fields">
        <Text label="Vendor" value={primer.vendor} disabled={disabled} onChange={(vendor) => onChange({ vendor })} />
        <Text label="Order number" value={primer.order_ref} disabled={disabled} onChange={(order_ref) => onChange({ order_ref })} />
        {/* The label is upper-cased by the stylesheet, which would turn µM
            into MM, so the unit is in the hint. */}
        <Num label="Stock" value={primer.stock_um} step="1" disabled={disabled} hint="Concentration in µM, as resuspended." onChange={(stock_um) => onChange({ stock_um })} />
      </div>
      <div className="row-fields">
        <Text label="Where it is" value={primer.location} disabled={disabled} onChange={(location) => onChange({ location })} hint="Freezer, box and position." />
        <div className="field">
          <label htmlFor="prf-ordered">Ordered</label>
          <input id="prf-ordered" className="input" type="date" disabled={disabled} value={primer.ordered_at ?? ''} onChange={(e) => onChange({ ordered_at: e.target.value || null })} />
        </div>
        <div className="field">
          <label htmlFor="prf-arrived">Arrived</label>
          <input id="prf-arrived" className="input" type="date" disabled={disabled} value={primer.arrived_at ?? ''} onChange={(e) => onChange({ arrived_at: e.target.value || null })} />
        </div>
      </div>
      <div className="field">
        <label id="prf-plasmids">Plasmids it belongs to</label>
        <div className="choices wrap" role="group" aria-labelledby="prf-plasmids">
          {plasmids.map((p) => {
            const on = primer.plasmid_ids.includes(p.id)
            return (
              <button
                key={p.id}
                type="button"
                aria-pressed={on}
                disabled={disabled}
                onClick={() => onChange({ plasmid_ids: on ? primer.plasmid_ids.filter((x) => x !== p.id) : [...primer.plasmid_ids, p.id] })}
              >
                {p.name}
                {p.sequence ? ` · ${bpLabel(p.sequence.length)}` : ''}
              </button>
            )
          })}
        </div>
        {plasmids.length === 0 && <p className="hint">No plasmids yet.</p>}
      </div>
      <div className="field">
        <label htmlFor="prf-notes">Notes</label>
        <textarea id="prf-notes" className="input" rows={3} disabled={disabled} defaultValue={primer.notes ?? ''} onBlur={(e) => onChange({ notes: e.target.value || null })} />
      </div>
      <p className="hint">
        Ordered {day(primer.ordered_at)} · arrived {day(primer.arrived_at)}
      </p>
    </div>
  )
}
