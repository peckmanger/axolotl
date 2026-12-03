import { useEffect, useMemo, useRef, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { COMPUTER } from '../lib/platform'
import { useAction } from '../lib/useAction'
import { Empty, PageHead } from '../pages/Page'
import { Chip, useProjects } from '../projects/ProjectsPages'
import { SidePanel, Tabs } from '../shell/SidePanel'
import { MAX_BINARY_BYTES, PLASMID_EXT } from '../storage/folder/folderStore'
import { useCanWrite, useRecords, useStorage } from '../storage/StorageProvider'
import { bpLabel, cutsFor, ENZYMES, fragments, singleCutters, type Cut } from '../domain/enzymes'
import { parseSequenceFile } from '../domain/genbank'
import {
  bindings,
  cleanSequence,
  FEATURE_KINDS,
  featureBp,
  gcPercent,
  isSiteKind,
  kindLabel,
  meltingTemperature,
  newFeature,
  newPlasmid,
  newPrimer,
  placed,
  plasmidLength,
  plasmidRow,
  primerRow,
  primerTm,
  sortedFeatures,
  toPlasmid,
  toPrimer,
  type Feature,
  type FeatureKind,
  type Plasmid,
  type Primer,
} from '../domain/plasmids'
import { PlasmidMap } from './PlasmidMap'

// The plasmid and primer repository. One page lists both, in tabs; a plasmid
// has a page of its own with the map, the features and the cut sites. A
// primer is small enough to live in the side panel on the list.
//
// Map files (an image, a GenBank export, a SnapGene .dna) are kept in the Mac
// folder under plasmids/files, the same way attachments are: the record says
// what exists, the file itself never leaves the folder. A GenBank or FASTA
// file is also read, so a plasmid arrives with its features already on it.

const ACCEPT = PLASMID_EXT.map((e) => `.${e}`).join(',')
/** Past this many, a list of cuts stops being something anyone reads. */
const SHOW_CUTS = 36
const SHOW_FRAGMENTS = 8
const TEXT_EXT = /\.(gb|gbk|gbff|genbank|ape|fasta|fa|fna|seq|txt)$/i

export function usePlasmids(): Plasmid[] {
  const records = useRecords('plasmids')
  return useMemo(() => records.map((r) => toPlasmid(r.data)).filter((p) => !p.deleted_at).sort((a, b) => a.name.localeCompare(b.name)), [records])
}

export function usePrimers(): Primer[] {
  const records = useRecords('primers')
  return useMemo(() => records.map((r) => toPrimer(r.data)).filter((p) => !p.deleted_at).sort((a, b) => a.name.localeCompare(b.name)), [records])
}

const tmLabel = (tm: number | null) => (tm === null ? '—' : `${tm.toFixed(1)} °C`)

// ------------------------------------------------------------------ the list

export function PlasmidsPage() {
  const { storage } = useStorage()
  const { canWrite, reason } = useCanWrite('plasmids')
  const plasmids = usePlasmids()
  const primers = usePrimers()
  const projects = useProjects().live
  const { busy, error, run } = useAction()
  const navigate = useNavigate()
  const [tab, setTab] = useState<'plasmids' | 'primers'>('plasmids')
  const [find, setFind] = useState('')
  const [primer, setPrimer] = useState<Primer | null>(null)

  const q = find.trim().toLowerCase()
  const shownPlasmids = plasmids.filter((p) => !q || `${p.name} ${p.selection ?? ''} ${p.source ?? ''} ${p.notes ?? ''}`.toLowerCase().includes(q))
  const shownPrimers = primers.filter((p) => !q || `${p.name} ${p.sequence} ${p.binds ?? ''}`.toLowerCase().includes(q))

  const create = () =>
    run(async () => {
      const p = newPlasmid('New plasmid')
      await storage.save('plasmids', plasmidRow(p))
      navigate(`/plasmids/${p.id}`)
    })

  const createPrimer = () => setPrimer(newPrimer('New primer'))

  return (
    <>
      <PageHead
        crumb="Repository"
        title="Plasmids & primers"
        actions={
          canWrite && (
            <button className="btn primary" disabled={busy} onClick={tab === 'plasmids' ? create : createPrimer}>
              {tab === 'plasmids' ? 'New plasmid' : 'New primer'}
            </button>
          )
        }
      />
      <div className="page wide">
        {error && (
          <p className="error" role="alert">
            {error}
          </p>
        )}
        {!canWrite && <p className="hint">{reason ?? `The repository is written up on the ${COMPUTER}.`}</p>}
        <Tabs
          tabs={[
            { id: 'plasmids' as const, label: 'Plasmids', count: plasmids.length },
            { id: 'primers' as const, label: 'Primers', count: primers.length },
          ]}
          value={tab}
          onChange={setTab}
        />
        <div className="field">
          <label htmlFor="pl-find">Search</label>
          <input id="pl-find" className="input" value={find} placeholder={tab === 'plasmids' ? 'Name, marker, source' : 'Name, sequence, what it binds'} onChange={(e) => setFind(e.target.value)} />
        </div>

        {tab === 'plasmids' ? (
          shownPlasmids.length === 0 ? (
            <Empty title={plasmids.length ? 'Nothing matches' : 'No plasmids yet'}>
              {plasmids.length ? 'Try a shorter search.' : 'A plasmid you add appears here with its length, its marker and its map.'}
            </Empty>
          ) : (
            <div className="plasmid-grid">
              {shownPlasmids.map((p) => {
                const length = plasmidLength(p)
                return (
                  <Link key={p.id} to={`/plasmids/${p.id}`} className="plasmid-card">
                    <div className="row-between">
                      <strong>{p.name}</strong>
                      <span className="num muted">{length ? bpLabel(length) : 'no length'}</span>
                    </div>
                    <small>
                      {p.circular ? 'circular' : 'linear'}
                      {p.selection ? ` · ${p.selection}` : ''}
                      {p.features.length ? ` · ${p.features.length} feature${p.features.length === 1 ? '' : 's'}` : ''}
                      {p.sequence ? ' · sequence' : ''}
                    </small>
                    <div className="culture-tags">
                      {p.project_ids.map((id) => {
                        const project = projects.find((x) => x.id === id)
                        return project ? <Chip key={id} colour={project.colour} label={project.name} /> : null
                      })}
                    </div>
                  </Link>
                )
              })}
            </div>
          )
        ) : shownPrimers.length === 0 ? (
          <Empty title={primers.length ? 'Nothing matches' : 'No primers yet'}>
            {primers.length ? 'Try a shorter search.' : 'A primer you add appears here with its melting temperature worked out from the sequence.'}
          </Empty>
        ) : (
          <table className="tbl primers">
            <thead>
              <tr>
                <th>Name</th>
                <th>Sequence</th>
                <th>Direction</th>
                <th>Tm</th>
                <th>Binds</th>
                <th>Plasmids</th>
              </tr>
            </thead>
            <tbody>
              {shownPrimers.map((p) => (
                <tr key={p.id} onClick={() => canWrite && setPrimer(p)} className={canWrite ? 'clickable' : undefined}>
                  <td>{p.name}</td>
                  <td className="mono">{p.sequence || '—'}</td>
                  <td>{p.direction === 'fwd' ? 'Forward' : 'Reverse'}</td>
                  <td className="num">{tmLabel(primerTm(p))}</td>
                  <td>{p.binds ?? '—'}</td>
                  <td>{p.plasmid_ids.map((id) => plasmids.find((x) => x.id === id)?.name ?? '?').join(', ') || '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      {primer && (
        <PrimerPanel
          primer={primer}
          plasmids={plasmids}
          onClose={() => setPrimer(null)}
          onSave={(next) =>
            void run(async () => {
              await storage.save('primers', primerRow(next))
              setPrimer(null)
            })
          }
          onDelete={() =>
            void run(async () => {
              await storage.save('primers', primerRow({ ...primer, deleted_at: new Date().toISOString() }))
              setPrimer(null)
            })
          }
        />
      )}
    </>
  )
}

// ------------------------------------------------------------------ one plasmid

export function PlasmidPage() {
  const { id } = useParams()
  const { storage } = useStorage()
  const { canWrite } = useCanWrite('plasmids')
  const plasmids = usePlasmids()
  const primers = usePrimers()
  const { busy, error, run } = useAction()
  const [panel, setPanel] = useState<'details' | 'feature' | 'sequence' | 'enzymes' | null>(null)
  const [draft, setDraft] = useState<Feature | null>(null)
  const [selected, setSelected] = useState<string | null>(null)
  const [chosen, setChosen] = useState<string[]>(['EcoRI', 'BamHI', 'HindIII', 'XhoI', 'NotI'])
  const [said, setSaid] = useState<string | null>(null)
  // Two edits in a row (a name typed, then a marker chosen) would otherwise
  // both be built from the record as it was when the panel opened, and the
  // second would quietly undo the first. Each save is merged onto the last
  // one this page made.
  const mine = useRef<Plasmid | null>(null)
  useEffect(() => {
    mine.current = null
  }, [id])

  const plasmid = plasmids.find((p) => p.id === id)
  const length = plasmid ? plasmidLength(plasmid) : 0
  const features = useMemo(() => (plasmid ? sortedFeatures(plasmid) : []), [plasmid])
  const cuts: Cut[] = useMemo(() => (plasmid?.sequence ? cutsFor(plasmid.sequence, chosen, plasmid.circular) : []), [plasmid?.sequence, plasmid?.circular, chosen])
  const pieces = useMemo(() => (plasmid?.sequence ? fragments(plasmid.sequence, cuts, plasmid.circular) : []), [plasmid?.sequence, plasmid?.circular, cuts])
  const bySize = useMemo(() => [...pieces].sort((a, b) => b.bp - a.bp), [pieces])
  const singles = useMemo(() => (plasmid?.sequence ? singleCutters(plasmid.sequence, plasmid.circular) : []), [plasmid?.sequence, plasmid?.circular])

  if (!plasmid)
    return (
      <>
        <PageHead crumb="Repository" title="Not found" />
        <div className="page">
          <Empty title="No such plasmid">
            <Link to="/plasmids" className="linkbtn">
              All plasmids
            </Link>
          </Empty>
        </div>
      </>
    )

  const save = (patch: Partial<Plasmid>) => {
    const next = { ...(mine.current ?? plasmid), ...patch }
    mine.current = next
    return run(() => storage.save('plasmids', plasmidRow(next)))
  }
  const saveFeature = (f: Feature) => {
    const now = (mine.current ?? plasmid).features
    return save({ features: now.some((x) => x.id === f.id) ? now.map((x) => (x.id === f.id ? f : x)) : [...now, f] })
  }
  const dropFeature = (f: Feature) => save({ features: (mine.current ?? plasmid).features.filter((x) => x.id !== f.id) })

  const binders = primers
    .map((p) => ({ primer: p, where: bindings(p.sequence, plasmid) }))
    .filter((b) => b.where.length > 0 || b.primer.plasmid_ids.includes(plasmid.id))

  return (
    <>
      <PageHead
        crumb={`Plasmid${plasmid.selection ? ` · ${plasmid.selection}` : ''}`}
        title={plasmid.name}
        actions={
          canWrite && (
            <>
              <button className="btn" onClick={() => setPanel('sequence')}>
                Sequence
              </button>
              <button className="btn" onClick={() => setPanel('details')}>
                Details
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

        <div className="plasmid-head">
          <PlasmidMap plasmid={plasmid} features={features} cuts={cuts} selected={selected} onSelect={setSelected} />
          <dl className="kv">
            <dt>Length</dt>
            <dd className="num">{length ? `${length} bp` : 'not set'}</dd>
            <dt>Shape</dt>
            <dd>{plasmid.circular ? 'Circular' : 'Linear'}</dd>
            <dt>Sequence</dt>
            <dd>{plasmid.sequence ? `${plasmid.sequence.length} bp · ${gcPercent(plasmid.sequence).toFixed(1)} % GC` : 'none'}</dd>
            <dt>Marker</dt>
            <dd>{plasmid.selection ?? '—'}</dd>
            <dt>Source</dt>
            <dd>{plasmid.source ?? '—'}</dd>
          </dl>
        </div>

        <section className="section" aria-labelledby="p-features">
          <div className="row-between">
            <h2 className="h2" id="p-features">
              Features
            </h2>
            {canWrite && (
              <button
                className="btn"
                onClick={() => {
                  setDraft(newFeature('misc', 1, Math.min(length || 100, 100)))
                  setPanel('feature')
                }}
              >
                Add a feature
              </button>
            )}
          </div>
          {features.length === 0 ? (
            <p className="hint">A feature is a name, a range and a colour. Modification sites (phosphorylation, glycosylation and the rest) go in here too, by base or by residue in a coding sequence.</p>
          ) : (
            <div className="feature-list">
              {features.map((f) => {
                const original = plasmid.features.find((x) => x.id === f.id) ?? f
                return (
                  <button
                    key={f.id}
                    type="button"
                    className={`feature-row${selected === f.id ? ' on' : ''}`}
                    onClick={() => {
                      setSelected(f.id)
                      if (canWrite) {
                        setDraft(original)
                        setPanel('feature')
                      }
                    }}
                  >
                    <span className="feature-dot" style={{ background: f.colour }} aria-hidden="true" />
                    <span className="grow">
                      <strong>{f.name}</strong> <small className="muted">{kindLabel(f.kind)}</small>
                    </span>
                    <span className="num">
                      {isSiteKind(f.kind) && original.aa ? `residue ${original.aa} · ` : ''}
                      {f.start}
                      {f.end !== f.start ? `–${f.end}` : ''}
                      {f.strand === -1 ? ' ←' : ''}
                    </span>
                    <span className="num muted">{length ? bpLabel(featureBp(f, length)) : ''}</span>
                  </button>
                )
              })}
            </div>
          )}
        </section>

        <section className="section" aria-labelledby="p-cuts">
          <div className="row-between">
            <h2 className="h2" id="p-cuts">
              Restriction sites
            </h2>
            <button className="btn" onClick={() => setPanel('enzymes')}>
              Choose enzymes
            </button>
          </div>
          {!plasmid.sequence ? (
            <p className="hint">Cut positions come from the sequence. Paste one in, or drop in a GenBank file, and they are worked out here.</p>
          ) : (
            <>
              <p className="hint">
                {chosen.length} enzyme{chosen.length === 1 ? '' : 's'} chosen · {cuts.length} cut{cuts.length === 1 ? '' : 's'}
              </p>
              {cuts.length > 0 && (
                <div className="cut-list">
                  {cuts.slice(0, SHOW_CUTS).map((c, i) => (
                    <span key={`${c.enzyme}-${c.at}-${i}`} className="tag keepcase">
                      {c.enzyme} <b className="num">{c.at}</b>
                    </span>
                  ))}
                  {cuts.length > SHOW_CUTS && <span className="tag idle keepcase">and {cuts.length - SHOW_CUTS} more</span>}
                </div>
              )}
              {pieces.length > 1 && (
                <>
                  <p className="calc-summary">Fragments: {bySize.slice(0, SHOW_FRAGMENTS).map((f) => bpLabel(f.bp)).join(' + ')}</p>
                  {bySize.length > SHOW_FRAGMENTS && (
                    <p className="hint">
                      Largest {SHOW_FRAGMENTS} of {bySize.length}, as they would run on a gel. The smallest is {bpLabel(bySize[bySize.length - 1].bp)}.
                    </p>
                  )}
                </>
              )}
              {singles.length > 0 && (
                <p className="hint">
                  Cuts once: {singles.slice(0, 24).map((s) => `${s.enzyme} (${s.at})`).join(', ')}
                  {singles.length > 24 ? ` and ${singles.length - 24} more` : ''}.
                </p>
              )}
            </>
          )}
        </section>

        <section className="section" aria-labelledby="p-primers">
          <h2 className="h2" id="p-primers">
            Primers
          </h2>
          {binders.length === 0 ? (
            <p className="hint">A primer whose sequence is found in this plasmid shows up here, with where it binds.</p>
          ) : (
            <table className="tbl primers">
              <thead>
                <tr>
                  <th>Name</th>
                  <th>Tm</th>
                  <th>Binds at</th>
                  <th>Sequence</th>
                </tr>
              </thead>
              <tbody>
                {binders.map(({ primer, where }) => (
                  <tr key={primer.id}>
                    <td>{primer.name}</td>
                    <td className="num">{tmLabel(primerTm(primer))}</td>
                    <td className="num">{where.length ? where.map((w) => `${w.at}${w.strand === -1 ? ' ←' : ''}`).join(', ') : 'listed, not found'}</td>
                    <td className="mono">{primer.sequence}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </section>

        <MapFile plasmid={plasmid} canWrite={canWrite} busy={busy} onSaved={(patch, message) => void run(async () => {
          await storage.save('plasmids', plasmidRow({ ...plasmid, ...patch }))
          setSaid(message)
          setTimeout(() => setSaid(null), 8000)
        })} />

        {plasmid.notes && (
          <section className="section" aria-labelledby="p-notes">
            <h2 className="h2" id="p-notes">
              Notes
            </h2>
            <p className="prewrap">{plasmid.notes}</p>
          </section>
        )}
      </div>

      {panel === 'details' && (
        <SidePanel title={plasmid.name} onClose={() => setPanel(null)}>
          <PlasmidFields plasmid={plasmid} busy={busy} onChange={(patch) => void save(patch)} />
        </SidePanel>
      )}
      {panel === 'sequence' && (
        <SidePanel title="Sequence" onClose={() => setPanel(null)}>
          <SequenceFields plasmid={plasmid} onSave={(patch) => void save(patch).then(() => setPanel(null))} busy={busy} />
        </SidePanel>
      )}
      {panel === 'enzymes' && (
        <SidePanel title="Enzymes" onClose={() => setPanel(null)}>
          <EnzymePicker chosen={chosen} onChange={setChosen} />
        </SidePanel>
      )}
      {panel === 'feature' && draft && (
        <SidePanel
          title={draft.name || 'Feature'}
          onClose={() => {
            setPanel(null)
            setDraft(null)
          }}
        >
          <FeatureFields draft={draft} features={plasmid.features} length={length} onChange={setDraft} />
          <div className="actions">
            <button
              className="btn primary"
              disabled={busy}
              onClick={() =>
                void saveFeature(draft).then(() => {
                  setPanel(null)
                  setDraft(null)
                })
              }
            >
              Save
            </button>
            {plasmid.features.some((x) => x.id === draft.id) && (
              <button
                className="btn"
                disabled={busy}
                onClick={() => {
                  if (!confirm(`Remove “${draft.name}” from the map?`)) return
                  void dropFeature(draft).then(() => {
                    setPanel(null)
                    setDraft(null)
                  })
                }}
              >
                Remove
              </button>
            )}
          </div>
        </SidePanel>
      )}
    </>
  )
}

// ------------------------------------------------------------------ the map file

function MapFile({ plasmid, canWrite, busy, onSaved }: { plasmid: Plasmid; canWrite: boolean; busy: boolean; onSaved: (patch: Partial<Plasmid>, message: string) => void }) {
  const { storage, folder } = useStorage()
  const { error, run } = useAction()
  const input = useRef<HTMLInputElement>(null)
  const [url, setUrl] = useState<string | null>(null)
  const path = plasmid.file_name ? `plasmids/files/${plasmid.file_name}` : null

  useEffect(() => {
    if (!path || folder.state !== 'ready' || !plasmid.mime?.startsWith('image/')) return
    let live = true
    let made: string | null = null
    void storage.folder
      .readBinary(path)
      .then((blob) => {
        if (!live || !blob) return
        made = URL.createObjectURL(blob)
        setUrl(made)
      })
      .catch(() => undefined)
    return () => {
      live = false
      if (made) URL.revokeObjectURL(made)
      setUrl(null)
    }
  }, [path, folder.state, plasmid.mime, storage])

  const add = (file: File | null | undefined) => {
    if (!file) return
    void run(async () => {
      if (file.size > MAX_BINARY_BYTES) throw new Error(`${file.name} is ${Math.round(file.size / 1024 / 1024)} MB, over the ${MAX_BINARY_BYTES / 1024 / 1024} MB limit.`)
      const stem = plasmid.name
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-|-$/g, '')
        .slice(0, 40) || 'plasmid'
      const ext = (file.name.split('.').pop() ?? '').toLowerCase().replace(/[^a-z0-9]/g, '')
      const fileName = `${stem}-${new Date().toISOString().slice(0, 10).replace(/-/g, '')}-${Math.random().toString(36).slice(2, 6)}${ext ? `.${ext}` : ''}`
      await storage.folder.writeBinary(`plasmids/files/${fileName}`, file)
      const patch: Partial<Plasmid> = { file_name: fileName, original_name: file.name, mime: file.type || '', bytes: file.size }
      let read = ''
      if (TEXT_EXT.test(file.name)) {
        const parsed = parseSequenceFile(await file.text())
        if (parsed) {
          const takeSequence = !plasmid.sequence && parsed.sequence.length > 0
          const takeFeatures = plasmid.features.length === 0 && parsed.features.length > 0
          if (takeSequence) {
            patch.sequence = parsed.sequence
            patch.length = parsed.sequence.length
            patch.circular = parsed.circular
          }
          if (takeFeatures) patch.features = parsed.features
          read = [takeSequence ? `${parsed.sequence.length} bases` : '', takeFeatures ? `${parsed.features.length} features` : ''].filter(Boolean).join(' and ')
        }
      }
      if (input.current) input.current.value = ''
      onSaved(patch, `Filed as ${fileName}${read ? `, and read ${read} from it` : ''}.`)
    })
  }

  return (
    <section className="section" aria-labelledby="p-file">
      <div className="row-between">
        <h2 className="h2" id="p-file">
          Map or sequence file
        </h2>
        {canWrite && (
          <label className="btn" style={{ cursor: 'pointer' }}>
            {plasmid.file_name ? 'Replace' : 'Add a file'}
            <input ref={input} type="file" accept={ACCEPT} aria-label="Add a map or sequence file" style={{ display: 'none' }} disabled={busy} onChange={(e) => add(e.target.files?.[0])} />
          </label>
        )}
      </div>
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      {!plasmid.file_name ? (
        <p className="hint">
          A map image, a GenBank export or a SnapGene file. GenBank and FASTA are read as well, so the sequence and the features arrive with it. The file is kept in the lab book folder, under{' '}
          <code>plasmids/files</code>.
        </p>
      ) : (
        <div className="stack">
          <p className="hint">
            <code>plasmids/files/{plasmid.file_name}</code>
            {plasmid.original_name && plasmid.original_name !== plasmid.file_name ? ` · ${plasmid.original_name}` : ''}
            {plasmid.bytes ? ` · ${Math.max(1, Math.round(plasmid.bytes / 1024))} KB` : ''}
          </p>
          {url && <img className="plasmid-image" src={url} alt={`Map of ${plasmid.name}`} />}
          {!url && plasmid.mime?.startsWith('image/') && <p className="hint">The image is in the folder on the {COMPUTER}.</p>}
        </div>
      )}
    </section>
  )
}

// ------------------------------------------------------------------ panels

const fieldId = (label: string) => `pf-${label.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`

function Text({ label, value, onChange, type = 'text' }: { label: string; value: string | null; onChange: (v: string | null) => void; type?: string }) {
  const id = fieldId(label)
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      <input id={id} className="input" type={type} value={value ?? ''} onChange={(e) => onChange(e.target.value || null)} />
    </div>
  )
}

function PlasmidFields({ plasmid, busy, onChange }: { plasmid: Plasmid; busy: boolean; onChange: (patch: Partial<Plasmid>) => void }) {
  const projects = useProjects().live
  const [name, setName] = useState(plasmid.name)
  return (
    <div className="stack">
      <div className="field">
        <label htmlFor="pl-name">Name</label>
        <input
          id="pl-name"
          className="input"
          value={name}
          disabled={busy}
          onChange={(e) => setName(e.target.value)}
          onBlur={() => name.trim() && name !== plasmid.name && onChange({ name: name.trim() })}
        />
      </div>
      <div className="row-fields">
        <div className="field">
          <label htmlFor="pl-length">Length (bp)</label>
          <input
            id="pl-length"
            className="input"
            type="number"
            min={0}
            value={plasmid.length ?? ''}
            disabled={!!plasmid.sequence}
            onChange={(e) => onChange({ length: e.target.value === '' ? null : Number(e.target.value) })}
          />
          {plasmid.sequence && <p className="hint">Taken from the sequence.</p>}
        </div>
        <Text label="Marker" value={plasmid.selection} onChange={(selection) => onChange({ selection })} />
      </div>
      <Text label="Source" value={plasmid.source} onChange={(source) => onChange({ source })} />
      <div className="field">
        <label id="pl-shape">Shape</label>
        <div className="choices" role="group" aria-labelledby="pl-shape">
          {[true, false].map((circular) => (
            <button key={String(circular)} type="button" aria-pressed={plasmid.circular === circular} disabled={busy} onClick={() => onChange({ circular })}>
              {circular ? 'Circular' : 'Linear'}
            </button>
          ))}
        </div>
      </div>
      <div className="field">
        <label id="pl-projects">Projects</label>
        <div className="choices wrap" role="group" aria-labelledby="pl-projects">
          {projects.map((p) => {
            const on = plasmid.project_ids.includes(p.id)
            return (
              <button
                key={p.id}
                type="button"
                aria-pressed={on}
                disabled={busy}
                onClick={() => onChange({ project_ids: on ? plasmid.project_ids.filter((x) => x !== p.id) : [...plasmid.project_ids, p.id] })}
              >
                {p.name}
              </button>
            )
          })}
        </div>
        {projects.length === 0 && <p className="hint">No projects yet.</p>}
      </div>
      <div className="field">
        <label htmlFor="pl-notes">Notes</label>
        <textarea id="pl-notes" className="input" rows={5} defaultValue={plasmid.notes ?? ''} onBlur={(e) => onChange({ notes: e.target.value || null })} />
      </div>
    </div>
  )
}

function SequenceFields({ plasmid, onSave, busy }: { plasmid: Plasmid; onSave: (patch: Partial<Plasmid>) => void; busy: boolean }) {
  const [text, setText] = useState(plasmid.sequence ?? '')
  const [withFeatures, setWithFeatures] = useState(true)
  const parsed = useMemo(() => (/^[\s>A-Za-z]/.test(text) && /LOCUS|^>/m.test(text) ? parseSequenceFile(text) : null), [text])
  const bases = parsed ? parsed.sequence : cleanSequence(text)
  return (
    <div className="stack">
      <div className="field">
        <label htmlFor="pl-seq">Sequence</label>
        <textarea id="pl-seq" className="input mono" rows={12} value={text} onChange={(e) => setText(e.target.value)} placeholder="Paste bases, a FASTA entry or a whole GenBank file" />
        <p className="hint">
          {bases.length ? `${bases.length} bases · ${gcPercent(bases).toFixed(1)} % GC` : 'Nothing yet'}
          {parsed?.features.length ? ` · ${parsed.features.length} features in the file` : ''}
        </p>
      </div>
      {!!parsed?.features.length && (
        <label className="checkline">
          <input type="checkbox" checked={withFeatures} onChange={(e) => setWithFeatures(e.target.checked)} />
          Take the {parsed.features.length} features from the file, replacing what is on the map
        </label>
      )}
      <div className="actions">
        <button
          className="btn primary"
          disabled={busy}
          onClick={() =>
            onSave({
              sequence: bases || null,
              length: bases ? bases.length : plasmid.length,
              ...(parsed ? { circular: parsed.circular } : {}),
              ...(parsed?.features.length && withFeatures ? { features: parsed.features } : {}),
            })
          }
        >
          Save
        </button>
        {plasmid.sequence && (
          <button className="btn" disabled={busy} onClick={() => setText('')}>
            Clear
          </button>
        )}
      </div>
      <p className="hint">The sequence is kept as plain bases. Nothing is edited here: this is where it arrives from a supplier's file or a sequencing result.</p>
    </div>
  )
}

function FeatureFields({ draft, features, length, onChange }: { draft: Feature; features: Feature[]; length: number; onChange: (f: Feature) => void }) {
  const set = (patch: Partial<Feature>) => onChange({ ...draft, ...patch })
  const site = isSiteKind(draft.kind)
  const codingFeatures = features.filter((f) => f.kind === 'cds' && f.id !== draft.id)
  const shown = placed(draft, features, length)
  return (
    <div className="stack">
      <div className="field">
        <label htmlFor="pf-name">Name</label>
        <input id="pf-name" className="input" value={draft.name} onChange={(e) => set({ name: e.target.value })} />
      </div>
      <div className="field">
        <label htmlFor="pf-kind">Kind</label>
        <select
          id="pf-kind"
          className="input"
          value={draft.kind}
          onChange={(e) => {
            const kind = e.target.value as FeatureKind
            const colourWasDefault = FEATURE_KINDS.some((k) => k.colour.toLowerCase() === draft.colour.toLowerCase())
            set({ kind, ...(colourWasDefault ? { colour: FEATURE_KINDS.find((k) => k.id === kind)!.colour } : {}) })
          }}
        >
          {FEATURE_KINDS.map((k) => (
            <option key={k.id} value={k.id}>
              {k.label}
            </option>
          ))}
        </select>
      </div>
      {site && codingFeatures.length > 0 && (
        <>
          <div className="field">
            <label htmlFor="pf-cds">In which coding sequence</label>
            <select id="pf-cds" className="input" value={draft.cds_id ?? ''} onChange={(e) => set({ cds_id: e.target.value || null })}>
              <option value="">Give a position in bases instead</option>
              {codingFeatures.map((f) => (
                <option key={f.id} value={f.id}>
                  {f.name}
                </option>
              ))}
            </select>
          </div>
          {draft.cds_id && (
            <div className="field">
              <label htmlFor="pf-aa">Residue</label>
              <input id="pf-aa" className="input" type="number" min={1} value={draft.aa ?? ''} onChange={(e) => set({ aa: e.target.value === '' ? null : Number(e.target.value) })} />
              <p className="hint">{draft.aa ? `Residue ${draft.aa} is bases ${shown.start}–${shown.end}.` : 'Residue 1 is the first codon of that sequence.'}</p>
            </div>
          )}
        </>
      )}
      {!(site && draft.cds_id) && (
        <div className="row-fields">
          <div className="field">
            <label htmlFor="pf-start">{site ? 'Position' : 'From'}</label>
            <input
              id="pf-start"
              className="input"
              type="number"
              min={1}
              value={draft.start}
              onChange={(e) => {
                const start = Math.max(1, Number(e.target.value) || 1)
                set({ start, ...(site ? { end: start } : {}) })
              }}
            />
          </div>
          {!site && (
            <div className="field">
              <label htmlFor="pf-end">To</label>
              <input id="pf-end" className="input" type="number" min={1} value={draft.end} onChange={(e) => set({ end: Math.max(1, Number(e.target.value) || 1) })} />
            </div>
          )}
        </div>
      )}
      <div className="row-fields">
        <div className="field">
          <label id="pf-strand">Strand</label>
          <div className="choices" role="group" aria-labelledby="pf-strand">
            {([1, -1] as const).map((s) => (
              <button key={s} type="button" aria-pressed={draft.strand === s} onClick={() => set({ strand: s })}>
                {s === 1 ? 'Forward' : 'Reverse'}
              </button>
            ))}
          </div>
        </div>
        <div className="field">
          <label htmlFor="pf-colour">Colour</label>
          <input id="pf-colour" className="input" type="color" value={draft.colour} onChange={(e) => set({ colour: e.target.value })} />
        </div>
      </div>
      {!site && length > 0 && draft.end < draft.start && <p className="hint">This feature runs over position 1, which is how a feature that crosses the origin is written.</p>}
      <div className="field">
        <label htmlFor="pf-note">Note</label>
        <textarea id="pf-note" className="input" rows={3} value={draft.note ?? ''} onChange={(e) => set({ note: e.target.value || null })} />
      </div>
    </div>
  )
}

function EnzymePicker({ chosen, onChange }: { chosen: string[]; onChange: (names: string[]) => void }) {
  const [find, setFind] = useState('')
  const q = find.trim().toLowerCase()
  const shown = ENZYMES.filter((e) => !q || e.name.toLowerCase().includes(q) || e.site.toLowerCase().includes(q))
  return (
    <div className="stack">
      <div className="field">
        <label htmlFor="pe-find">Search</label>
        <input id="pe-find" className="input" value={find} placeholder="Name or site" onChange={(e) => setFind(e.target.value)} />
      </div>
      <div className="actions">
        <button className="btn" onClick={() => onChange([])}>
          None
        </button>
        <button className="btn" onClick={() => onChange(ENZYMES.map((e) => e.name))}>
          All {ENZYMES.length}
        </button>
      </div>
      <div className="enzyme-list">
        {shown.map((e) => (
          <label key={e.name} className="checkline">
            <input type="checkbox" checked={chosen.includes(e.name)} onChange={(ev) => onChange(ev.target.checked ? [...chosen, e.name] : chosen.filter((n) => n !== e.name))} />
            <span className="grow">
              <strong>{e.name}</strong> <small className="mono muted">{e.site}</small>
            </span>
            <small className="muted">{e.group === 'blunt' ? 'blunt' : `${e.group} overhang`}</small>
          </label>
        ))}
      </div>
      <p className="hint">The common bench set. Cut positions are worked out from the sequence, on both strands, and over the origin on a circular plasmid.</p>
    </div>
  )
}

function PrimerPanel({
  primer,
  plasmids,
  onClose,
  onSave,
  onDelete,
}: {
  primer: Primer
  plasmids: Plasmid[]
  onClose: () => void
  onSave: (p: Primer) => void
  onDelete: () => void
}) {
  const [draft, setDraft] = useState(primer)
  const set = (patch: Partial<Primer>) => setDraft({ ...draft, ...patch })
  const calculated = meltingTemperature(draft.sequence)
  const where = plasmids
    .map((p) => ({ plasmid: p, hits: bindings(draft.sequence, p) }))
    .filter((x) => x.hits.length > 0)
  return (
    <SidePanel title={draft.name || 'Primer'} onClose={onClose}>
      <div className="stack">
        <div className="field">
          <label htmlFor="pr-name">Name</label>
          <input id="pr-name" className="input" value={draft.name} onChange={(e) => set({ name: e.target.value })} />
        </div>
        <div className="field">
          <label htmlFor="pr-seq">Sequence</label>
          <textarea id="pr-seq" className="input mono" rows={3} value={draft.sequence} onChange={(e) => set({ sequence: cleanSequence(e.target.value) })} />
          <p className="hint">
            {draft.sequence.length ? `${draft.sequence.length} bases · ${gcPercent(draft.sequence).toFixed(0)} % GC` : 'Paste the oligo as ordered'}
            {calculated !== null ? ` · Tm ${calculated.toFixed(1)} °C` : draft.sequence.length ? ' · Tm needs 8 plain bases or more' : ''}
          </p>
        </div>
        <div className="row-fields">
          <div className="field">
            <label id="pr-dir">Direction</label>
            <div className="choices" role="group" aria-labelledby="pr-dir">
              {(['fwd', 'rev'] as const).map((d) => (
                <button key={d} type="button" aria-pressed={draft.direction === d} onClick={() => set({ direction: d })}>
                  {d === 'fwd' ? 'Forward' : 'Reverse'}
                </button>
              ))}
            </div>
          </div>
          <div className="field">
            <label htmlFor="pr-tm">Tm (°C)</label>
            <input
              id="pr-tm"
              className="input"
              type="number"
              step="0.1"
              value={draft.tm ?? ''}
              placeholder={calculated !== null ? calculated.toFixed(1) : ''}
              onChange={(e) => set({ tm: e.target.value === '' ? null : Number(e.target.value) })}
            />
            <p className="hint">Leave this empty to use the calculated figure.</p>
          </div>
        </div>
        <Text label="Binds" value={draft.binds} onChange={(binds) => set({ binds })} />
        <div className="field">
          <label id="pr-plasmids">Plasmids</label>
          <div className="choices wrap" role="group" aria-labelledby="pr-plasmids">
            {plasmids.map((p) => {
              const on = draft.plasmid_ids.includes(p.id)
              return (
                <button key={p.id} type="button" aria-pressed={on} onClick={() => set({ plasmid_ids: on ? draft.plasmid_ids.filter((x) => x !== p.id) : [...draft.plasmid_ids, p.id] })}>
                  {p.name}
                </button>
              )
            })}
          </div>
          {where.length > 0 && <p className="hint">Found in {where.map((w) => `${w.plasmid.name} (${w.hits.map((h) => h.at).join(', ')})`).join(', ')}.</p>}
        </div>
        <div className="field">
          <label htmlFor="pr-notes">Notes</label>
          <textarea id="pr-notes" className="input" rows={3} value={draft.notes ?? ''} onChange={(e) => set({ notes: e.target.value || null })} />
        </div>
        <div className="actions">
          <button className="btn primary" onClick={() => onSave({ ...draft, name: draft.name.trim() || 'New primer' })}>
            Save
          </button>
          <button
            className="btn"
            onClick={() => {
              if (confirm(`Delete “${draft.name}”?`)) onDelete()
            }}
          >
            Delete
          </button>
        </div>
      </div>
    </SidePanel>
  )
}
