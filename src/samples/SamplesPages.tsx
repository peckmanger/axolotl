import { useMemo, useState, type FormEvent } from 'react'
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import {
  DEFAULT_BOX,
  MAX_COLS,
  MAX_ROWS,
  SAMPLE_KINDS,
  kindColour,
  UNIT_KINDS,
  boxFill,
  boxRow,
  boxesByUnit,
  firstFreePosition,
  listSamples,
  newBox,
  newSample,
  newUnit,
  nextSampleNumber,
  placeOf,
  positionProblem,
  sampleRow,
  showSampleNumber,
  unitRow,
  type Sample,
  type SampleBox,
  type SampleKind,
  type SampleSort,
  type StorageUnit,
  type UnitKind,
} from '../domain/samples'
import { useAction } from '../lib/useAction'
import { Empty, PageHead } from '../pages/Page'
import { SidePanel, Tabs } from '../shell/SidePanel'
import { useOpenTab } from '../shell/tabs'
import { useCanWrite, useStorage } from '../storage/StorageProvider'
import { useStorageUnits } from './useSamples'
import { BoxGrid } from './BoxGrid'
import { usePlasmids } from '../plasmids/PlasmidsPages'
import { History, Lineage, SampleTools, UsedIn, useSampleEvents } from './SampleHistory'
import { eventRow, newEvent, type SampleEvent } from '../domain/sampleEvents'
import { showCode } from '../domain/codes'
import { useExperiments, useProjects } from '../projects/ProjectsPages'

// Personal storage (V2.13.0): the boxes as they look on the bench, and a
// table of every tube. A sample's number is permanent — S-0248 is that tube
// for ever — and your own label sits beside it.

const kindLabel = (k: SampleKind) => SAMPLE_KINDS.find((x) => x.id === k)?.label ?? k
const unitLabel = (k: UnitKind) => UNIT_KINDS.find((x) => x.id === k)?.label ?? k
const unitShort = (k: UnitKind) => UNIT_KINDS.find((x) => x.id === k)?.short ?? k

type Tab = 'boxes' | 'all'

export function SamplesPage() {
  const { storage } = useStorage()
  const { canWrite, reason } = useCanWrite('samples')
  const { units, boxes, samples } = useStorageUnits()
  const { busy, error, run } = useAction()
  const [params, setParams] = useSearchParams()
  const tab = (params.get('tab') === 'all' ? 'all' : 'boxes') as Tab
  const setTab = (t: Tab) => setParams(t === 'boxes' ? {} : { tab: t }, { replace: true })
  const [panel, setPanel] = useState<'unit' | 'box' | 'sample' | null>(null)
  const [chosen, setChosen] = useState<Sample | null>(null)
  const [into, setInto] = useState<{ box: SampleBox; position: string } | null>(null)
  const live = useMemo(() => listSamples(samples, boxes, units, {}), [samples, boxes, units])

  const addSample = (fields: Partial<Sample>, name: string) =>
    run(async () => {
      const s = newSample(nextSampleNumber(samples), name, fields)
      await storage.save('samples', sampleRow(s))
      setChosen(s)
    })

  return (
    <>
      <PageHead
        crumb="Storage"
        title="Samples"
        actions={
          canWrite && (
            <span className="actions tight" style={{ paddingTop: 0 }}>
              <button className="btn" onClick={() => setPanel('unit')}>
                New freezer
              </button>
              <button className="btn" onClick={() => setPanel('box')} disabled={!units.length} title={units.length ? undefined : 'Add a freezer first'}>
                New box
              </button>
              <button className="btn primary" onClick={() => (setInto(null), setPanel('sample'))}>
                New sample
              </button>
            </span>
          )
        }
      />
      <Tabs<Tab>
        tabs={[
          { id: 'boxes', label: 'Boxes', count: boxes.length },
          { id: 'all', label: 'All samples', count: live.length },
        ]}
        value={tab}
        onChange={setTab}
      />
      <div className="page wide">
        {error && (
          <p className="error" role="alert">
            {error}
          </p>
        )}
        {!canWrite && <p className="hint">{reason}</p>}
        {tab === 'boxes' ? (
          <BoxesTab
            units={units}
            boxes={boxes}
            samples={samples}
            chosen={chosen}
            onPick={(box, cell) => {
              if (cell.sample) setChosen(cell.sample)
              else if (canWrite) (setChosen(null), setInto({ box, position: cell.position }), setPanel('sample'))
            }}
            onClose={() => setChosen(null)}
            onNewBox={() => setPanel('box')}
            canWrite={canWrite}
            busy={busy}
          />
        ) : (
          <AllSamplesTab units={units} boxes={boxes} samples={samples} onPick={setChosen} />
        )}
      </div>
      {panel === 'unit' && (
        <SidePanel title="New freezer" onClose={() => setPanel(null)}>
          <UnitForm onDone={() => setPanel(null)} />
        </SidePanel>
      )}
      {panel === 'box' && (
        <SidePanel title="New box" onClose={() => setPanel(null)}>
          <BoxForm units={units} onDone={() => setPanel(null)} />
        </SidePanel>
      )}
      {panel === 'sample' && (
        <SidePanel title={into ? `New sample in ${into.position}` : 'New sample'} onClose={() => (setPanel(null), setInto(null))}>
          <SampleForm
            units={units}
            boxes={boxes}
            samples={samples}
            into={into}
            busy={busy}
            onSave={async (fields, name) => {
              await addSample(fields, name)
              setPanel(null)
              setInto(null)
            }}
          />
        </SidePanel>
      )}
    </>
  )
}

// ------------------------------------------------------------------ boxes

function BoxesTab({
  units,
  boxes,
  samples,
  chosen,
  onPick,
  onClose,
  onNewBox,
  canWrite,
  busy,
}: {
  units: StorageUnit[]
  boxes: SampleBox[]
  samples: Sample[]
  chosen: Sample | null
  onPick: (box: SampleBox, cell: { position: string; sample?: Sample }) => void
  onClose: () => void
  onNewBox: () => void
  canWrite: boolean
  busy: boolean
}) {
  const [unit, setUnit] = useState<'all' | string>('all')
  const [q, setQ] = useState('')
  const [sort, setSort] = useState<'name' | 'full' | 'empty'>('name')
  const groups = boxesByUnit(units, boxes)
    .filter((g) => unit === 'all' || g.unit.id === unit)
    .map((g) => ({
      ...g,
      boxes: g.boxes
        .filter((b) => !q.trim() || `${g.unit.name} ${b.name} ${b.place ?? ''}`.toLowerCase().includes(q.trim().toLowerCase()))
        .sort((a, b) => {
          if (sort === 'name') return a.name.localeCompare(b.name, undefined, { numeric: true })
          const fa = boxFill(a, samples)
          const fb = boxFill(b, samples)
          const left = (f: { used: number; size: number }) => f.size - f.used
          return sort === 'full' ? fb.used - fa.used : left(fb) - left(fa)
        }),
    }))
    .filter((g) => g.boxes.length || !q.trim())

  if (!units.length)
    return (
      <Empty title="No freezers yet">
        Add a freezer or a fridge with the lab's own number, then a box in it. A box is drawn from above, a circle per position, coloured by what the tube holds.
      </Empty>
    )

  return (
    <div className="boxes-page">
      <div className="boxes-main">
        <div className="filterbar">
          <input className="input grow" placeholder="Search freezer, box or shelf" aria-label="Search boxes" value={q} onChange={(e) => setQ(e.target.value)} />
          <select className="input" aria-label="Freezer" value={unit} onChange={(e) => setUnit(e.target.value)}>
            <option value="all">All freezers</option>
            {units.map((u) => (
              <option key={u.id} value={u.id}>
                {u.name} · {unitShort(u.kind)}
              </option>
            ))}
          </select>
          <select className="input" aria-label="Sort boxes" value={sort} onChange={(e) => setSort(e.target.value as 'name' | 'full' | 'empty')}>
            <option value="name">Sort: Name</option>
            <option value="full">Sort: Fullest first</option>
            <option value="empty">Sort: Most room first</option>
          </select>
        </div>
        <KindKey samples={samples} />
        {groups.map(({ unit: u, boxes: list }) => (
          <section key={u.id} className="unit-group">
            <div className="ov-head">
              <h2 className="h3">{u.name}</h2>
              <span className="muted small">
                {unitLabel(u.kind)}
                {u.location ? ` · ${u.location}` : ''}
              </span>
            </div>
            {!list.length && <p className="muted">No boxes in here yet.</p>}
            <div className="box-row">
              {list.map((b) => {
                const fill = boxFill(b, samples)
                return (
                  <div key={b.id} className="box-card">
                    <div className="box-card-head">
                      <b>{b.name}</b>
                      <span className="muted small num">
                        {fill.used}/{fill.size}
                      </span>
                    </div>
                    {b.place && <div className="muted small">{b.place}</div>}
                    <BoxGrid box={b} samples={samples} chosen={chosen?.id} onPick={(cell) => onPick(b, cell)} legend={false} />
                  </div>
                )
              })}
              {canWrite && (
                <button className="box-add" onClick={onNewBox} disabled={busy}>
                  + Box
                </button>
              )}
            </div>
          </section>
        ))}
      </div>
      {chosen && <SampleCard sample={chosen} boxes={boxes} units={units} onClose={onClose} />}
    </div>
  )
}

/** One key for the whole page, naming only the kinds that are actually here. */
function KindKey({ samples }: { samples: Sample[] }) {
  const here = SAMPLE_KINDS.filter((k) => samples.some((s) => !s.deleted_at && s.kind === k.id && s.position))
  if (!here.length) return null
  return (
    <div className="boxgrid-key">
      {here.map((k) => (
        <span key={k.id}>
          <i style={{ background: kindColour(k.id) }} />
          {k.label}
        </span>
      ))}
      <span>
        <i className="free" />
        Empty — click to put a sample there
      </span>
    </div>
  )
}

/** The card beside the boxes: what the tube is, where it is, and the way in. */
function SampleCard({ sample, boxes, units, onClose }: { sample: Sample; boxes: SampleBox[]; units: StorageUnit[]; onClose: () => void }) {
  const openTab = useOpenTab()
  return (
    <aside className="sample-card" aria-label={`Sample ${showSampleNumber(sample.number)}`}>
      <div className="ov-head">
        <h2 className="h3">{showSampleNumber(sample.number)}</h2>
        <button className="iconbtn" aria-label="Close" onClick={onClose}>
          ×
        </button>
      </div>
      <p className="strong">{sample.name}</p>
      <dl className="facts">
        <dt>Kind</dt>
        <dd>{kindLabel(sample.kind)}</dd>
        <dt>Where</dt>
        <dd>{placeOf(sample, boxes, units)}</dd>
        {sample.own_ref && (
          <>
            <dt>Your label</dt>
            <dd>{sample.own_ref}</dd>
          </>
        )}
        {sample.stored_on && (
          <>
            <dt>Stored</dt>
            <dd className="num">{sample.stored_on}</dd>
          </>
        )}
        {sample.owner_name && (
          <>
            <dt>Owner</dt>
            <dd>{sample.owner_name}</dd>
          </>
        )}
      </dl>
      {sample.notes && <p className="pre small">{sample.notes}</p>}
      <div className="actions">
        <Link className="btn" to={`/samples/${sample.id}`}>
          Open
        </Link>
        <button className="btn" onClick={() => openTab(`/samples/${sample.id}`, showSampleNumber(sample.number))}>
          New tab ↗
        </button>
      </div>
    </aside>
  )
}

// -------------------------------------------------------------- the table

function AllSamplesTab({ units, boxes, samples, onPick }: { units: StorageUnit[]; boxes: SampleBox[]; samples: Sample[]; onPick: (s: Sample) => void }) {
  const [query, setQuery] = useState('')
  const [kind, setKind] = useState<'all' | SampleKind>('all')
  const [unit, setUnit] = useState<'all' | string>('all')
  const [sort, setSort] = useState<SampleSort>('number')
  const [descending, setDescending] = useState(false)
  const rows = listSamples(samples, boxes, units, { query, kind, unit, sort, descending })
  const head = (id: SampleSort, label: string) => (
    <th scope="col">
      <button className="th-sort" aria-label={`Sort by ${label}`} onClick={() => (sort === id ? setDescending(!descending) : (setSort(id), setDescending(false)))}>
        {label}
        {sort === id && <span aria-hidden="true">{descending ? ' ↓' : ' ↑'}</span>}
      </button>
    </th>
  )
  return (
    <>
      <div className="filterbar">
        <input className="input grow" placeholder="Search number, name, label or place" aria-label="Search samples" value={query} onChange={(e) => setQuery(e.target.value)} />
        <select className="input" aria-label="Kind" value={kind} onChange={(e) => setKind(e.target.value as 'all' | SampleKind)}>
          <option value="all">All kinds</option>
          {SAMPLE_KINDS.map((k) => (
            <option key={k.id} value={k.id}>
              {k.label}
            </option>
          ))}
        </select>
        <select className="input" aria-label="Freezer" value={unit} onChange={(e) => setUnit(e.target.value)}>
          <option value="all">All freezers</option>
          {units.map((u) => (
            <option key={u.id} value={u.id}>
              {u.name}
            </option>
          ))}
        </select>
      </div>
      {!rows.length ? (
        <Empty title="Nothing to show">No sample matches that. Clear the search, or add one with New sample.</Empty>
      ) : (
        <table className="tbl samples-table">
          <thead>
            <tr>
              {head('number', 'Number')}
              {head('name', 'Name')}
              {head('kind', 'Kind')}
              {head('place', 'Where')}
              {head('date', 'Stored')}
            </tr>
          </thead>
          <tbody>
            {rows.map((s) => (
              <tr key={s.id} onClick={() => onPick(s)}>
                <td className="num">
                  <Link to={`/samples/${s.id}`}>{showSampleNumber(s.number)}</Link>
                </td>
                <td>
                  {s.name}
                  {s.own_ref && <span className="muted small"> · {s.own_ref}</span>}
                </td>
                <td>{kindLabel(s.kind)}</td>
                <td>{placeOf(s, boxes, units)}</td>
                <td className="num small muted">{s.stored_on ?? ''}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </>
  )
}

// -------------------------------------------------------------- the forms

function UnitForm({ onDone }: { onDone: () => void }) {
  const { storage } = useStorage()
  const { busy, error, run } = useAction()
  const [name, setName] = useState('')
  const [kind, setKind] = useState<UnitKind>('freezer_minus80')
  const [location, setLocation] = useState('')
  const save = async (e: FormEvent) => {
    e.preventDefault()
    if (!name.trim()) return
    await run(() => storage.save('storage_units', unitRow(newUnit(name, { kind, location: location.trim() || null }))))
    onDone()
  }
  return (
    <form className="stack" onSubmit={save}>
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      <div className="field">
        <label htmlFor="u-name">The lab's name for it</label>
        <input id="u-name" className="input" placeholder="F3" value={name} onChange={(e) => setName(e.target.value)} />
      </div>
      <div className="field">
        <label htmlFor="u-kind">Type</label>
        <select id="u-kind" className="input" value={kind} onChange={(e) => setKind(e.target.value as UnitKind)}>
          {UNIT_KINDS.map((k) => (
            <option key={k.id} value={k.id}>
              {k.label}
            </option>
          ))}
        </select>
      </div>
      <div className="field">
        <label htmlFor="u-where">Where it stands</label>
        <input id="u-where" className="input" placeholder="Cold room" value={location} onChange={(e) => setLocation(e.target.value)} />
      </div>
      <div className="actions">
        <button className="btn primary" disabled={busy || !name.trim()}>
          Add freezer
        </button>
      </div>
    </form>
  )
}

function BoxForm({ units, onDone }: { units: StorageUnit[]; onDone: () => void }) {
  const { storage } = useStorage()
  const { busy, error, run } = useAction()
  const [unitId, setUnitId] = useState(units[0]?.id ?? '')
  const [name, setName] = useState('')
  const [rows, setRows] = useState(DEFAULT_BOX.rows)
  const [cols, setCols] = useState(DEFAULT_BOX.cols)
  const [place, setPlace] = useState('')
  const unit = units.find((u) => u.id === unitId)
  const save = async (e: FormEvent) => {
    e.preventDefault()
    if (!unit || !name.trim()) return
    await run(() => storage.save('sample_boxes', boxRow(newBox(unit, name, { rows, cols, place: place.trim() || null }))))
    onDone()
  }
  return (
    <form className="stack" onSubmit={save}>
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      <div className="field">
        <label htmlFor="b-unit">Freezer</label>
        <select id="b-unit" className="input" value={unitId} onChange={(e) => setUnitId(e.target.value)}>
          {units.map((u) => (
            <option key={u.id} value={u.id}>
              {u.name} · {unitLabel(u.kind)}
            </option>
          ))}
        </select>
      </div>
      <div className="field">
        <label htmlFor="b-name">Name</label>
        <input id="b-name" className="input" placeholder="Box 1" value={name} onChange={(e) => setName(e.target.value)} />
      </div>
      <div className="row-fields">
        <div className="field">
          <label htmlFor="b-rows">Rows</label>
          <input id="b-rows" className="input num" type="number" min={1} max={MAX_ROWS} value={rows} onChange={(e) => setRows(Number(e.target.value))} />
        </div>
        <div className="field">
          <label htmlFor="b-cols">Columns</label>
          <input id="b-cols" className="input num" type="number" min={1} max={MAX_COLS} value={cols} onChange={(e) => setCols(Number(e.target.value))} />
        </div>
      </div>
      <p className="hint">A cryobox is usually 9 × 9. The positions run A1 across the top row.</p>
      <div className="field">
        <label htmlFor="b-place">Shelf, rack or drawer</label>
        <input id="b-place" className="input" placeholder="Rack 2, shelf 3" value={place} onChange={(e) => setPlace(e.target.value)} />
      </div>
      <div className="actions">
        <button className="btn primary" disabled={busy || !name.trim() || !unit}>
          Add box
        </button>
      </div>
    </form>
  )
}

function SampleForm({
  units,
  boxes,
  samples,
  into,
  busy,
  onSave,
}: {
  units: StorageUnit[]
  boxes: SampleBox[]
  samples: Sample[]
  into: { box: SampleBox; position: string } | null
  busy: boolean
  onSave: (fields: Partial<Sample>, name: string) => Promise<void> | void
}) {
  const projects = useProjects().live
  const plasmids = usePlasmids()
  const [name, setName] = useState('')
  const [kind, setKind] = useState<SampleKind>('dna')
  const [plasmidId, setPlasmidId] = useState('')
  const [ownRef, setOwnRef] = useState('')
  const [boxId, setBoxId] = useState(into?.box.id ?? boxes[0]?.id ?? '')
  const [position, setPosition] = useState(into?.position ?? '')
  const [projectId, setProjectId] = useState('')
  const [notes, setNotes] = useState('')
  const box = boxes.find((b) => b.id === boxId)
  const free = box ? firstFreePosition(box, samples) : null
  const wanted = position.trim() || free || ''
  const problem = box && wanted ? positionProblem(box, samples, wanted) : null
  const next = nextSampleNumber(samples)

  const save = async (e: FormEvent) => {
    e.preventDefault()
    if (!name.trim() || problem) return
    await onSave(
      {
        kind,
        own_ref: ownRef.trim() || null,
        box_id: box ? box.id : null,
        position: box && wanted ? wanted.toUpperCase() : null,
        project_id: projectId || null,
        plasmid_id: plasmidId || null,
      },
      name,
    )
  }

  return (
    <form className="stack" onSubmit={save}>
      <p className="hint">
        This one will be <b className="num">{showSampleNumber(next)}</b>. The number is yours for good: it is never handed to another tube, even after this one is gone.
      </p>
      <div className="field">
        <label htmlFor="s-name">Name</label>
        <input id="s-name" className="input" placeholder="Gel-purified insert" value={name} onChange={(e) => setName(e.target.value)} />
      </div>
      <div className="row-fields">
        <div className="field">
          <label htmlFor="s-kind">Kind</label>
          <select id="s-kind" className="input" value={kind} onChange={(e) => setKind(e.target.value as SampleKind)}>
            {SAMPLE_KINDS.map((k) => (
              <option key={k.id} value={k.id}>
                {k.label}
              </option>
            ))}
          </select>
        </div>
        <div className="field">
          <label htmlFor="s-ref">Your own label</label>
          <input id="s-ref" className="input" placeholder="PF-11" value={ownRef} onChange={(e) => setOwnRef(e.target.value)} />
        </div>
      </div>
      {/* V2.15.0: a tube of a plasmid belongs to that plasmid, so the plasmid's
          page can list every prep of it with what each one measured. */}
      {(kind === 'plasmid' || kind === 'dna') && plasmids.length > 0 && (
        <div className="field">
          <label htmlFor="s-plasmid">Plasmid</label>
          <select id="s-plasmid" className="input" value={plasmidId} onChange={(e) => setPlasmidId(e.target.value)}>
            <option value="">Not a plasmid prep</option>
            {plasmids.map((pl) => (
              <option key={pl.id} value={pl.id}>
                {pl.name}
              </option>
            ))}
          </select>
        </div>
      )}
      <div className="row-fields">
        <div className="field">
          <label htmlFor="s-box">Box</label>
          <select
            id="s-box"
            className="input"
            value={boxId}
            onChange={(e) => {
              setBoxId(e.target.value)
              setPosition('')
            }}
          >
            <option value="">Not stored yet</option>
            {boxes.map((b) => (
              <option key={b.id} value={b.id}>
                {units.find((u) => u.id === b.unit_id)?.name} · {b.name}
              </option>
            ))}
          </select>
        </div>
        <div className="field">
          <label htmlFor="s-pos">Position</label>
          <input id="s-pos" className="input num" placeholder={free ?? 'A1'} disabled={!box} value={position} onChange={(e) => setPosition(e.target.value)} />
        </div>
      </div>
      {box && !position.trim() && free && <p className="hint">Empty means the first free position, {free}.</p>}
      {box && !free && !position.trim() && <p className="error">This box is full.</p>}
      {problem && <p className="error">{problem}</p>}
      <div className="field">
        <label htmlFor="s-project">Project</label>
        <select id="s-project" className="input" value={projectId} onChange={(e) => setProjectId(e.target.value)}>
          <option value="">None</option>
          {projects.map((p) => (
            <option key={p.id} value={p.id}>
              {showCode(p.code)} {p.name}
            </option>
          ))}
        </select>
      </div>
      <div className="field">
        <label htmlFor="s-notes">Notes</label>
        <textarea id="s-notes" className="input" rows={3} value={notes} onChange={(e) => setNotes(e.target.value)} />
      </div>
      <div className="actions">
        <button className="btn primary" disabled={busy || !name.trim() || !!problem}>
          Add sample
        </button>
      </div>
    </form>
  )
}

// --------------------------------------------------------------- one sample

export function SamplePage() {
  const { id } = useParams()
  const { storage } = useStorage()
  const { canWrite } = useCanWrite('samples')
  const { units, boxes, samples } = useStorageUnits()
  const { busy, error, run } = useAction()
  const navigate = useNavigate()
  const projects = useProjects().live
  const experiments = useExperiments().live
  const sample = samples.find((s) => s.id === id)
  const events = useSampleEvents()

  if (!sample)
    return (
      <>
        <PageHead crumb="Samples" title="Sample not found" />
        <div className="page">
          <Link to="/samples" className="linkbtn">
            Back to samples
          </Link>
        </div>
      </>
    )

  const box = boxes.find((b) => b.id === sample.box_id)
  /** A change that is also worth remembering: the record and the line in its history. */
  const saveWith = (patch: Partial<Sample>, event: SampleEvent, extra?: { rows: ReturnType<typeof sampleRow>[]; events: ReturnType<typeof eventRow>[] }) =>
    void run(async () => {
      await storage.save('samples', sampleRow({ ...sample, ...patch }))
      await storage.save('sample_events', eventRow(event))
      for (const r of extra?.rows ?? []) await storage.save('samples', r)
      for (const e of extra?.events ?? []) await storage.save('sample_events', e)
    })
  const moveAndLog = (patch: Partial<Sample>) =>
    run(async () => {
      const moved = { ...sample, ...patch }
      await storage.save('samples', sampleRow(moved))
      await storage.save('sample_events', eventRow(newEvent(sample, 'moved', `Moved to ${placeOf(moved, boxes, units)}`)))
    })
  const retire = () => {
    if (!confirm(`Retire ${showSampleNumber(sample.number)} “${sample.name}”? Its number stays used for ever.`)) return
    void run(async () => {
      await storage.save('samples', sampleRow({ ...sample, deleted_at: new Date().toISOString() }))
      await storage.save('sample_events', eventRow(newEvent(sample, 'retired', 'Retired')))
      navigate('/samples')
    })
  }
  const project = projects.find((p) => p.id === sample.project_id)
  const experiment = experiments.find((x) => x.id === sample.experiment_ref)

  return (
    <>
      <PageHead
        crumb={`Samples / ${showSampleNumber(sample.number)}`}
        title={sample.name}
        tabTitle={showSampleNumber(sample.number)}
        actions={
          canWrite && (
            <span className="actions tight" style={{ paddingTop: 0 }}>
              <button className="btn" onClick={retire} disabled={busy || !!sample.deleted_at}>
                Retire
              </button>
            </span>
          )
        }
      />
      <div className="page">
        {error && (
          <p className="error" role="alert">
            {error}
          </p>
        )}
        {sample.deleted_at && <p className="hint">Retired on {sample.deleted_at.slice(0, 10)}. Its number is still used.</p>}
        <dl className="facts">
          <dt>Number</dt>
          <dd className="num">{showSampleNumber(sample.number)}</dd>
          <dt>Kind</dt>
          <dd>{kindLabel(sample.kind)}</dd>
          <dt>Where</dt>
          <dd>{placeOf(sample, boxes, units)}</dd>
          {sample.own_ref && (
            <>
              <dt>Your label</dt>
              <dd>{sample.own_ref}</dd>
            </>
          )}
          {sample.stored_on && (
            <>
              <dt>Stored</dt>
              <dd className="num">{sample.stored_on}</dd>
            </>
          )}
          {sample.conc_ng_ul !== null && (
            <>
              <dt>Concentration</dt>
              <dd className="num">
                {sample.conc_ng_ul} ng/µL{' '}
                <span className="muted small">
                  {sample.a260_280 !== null ? `A260/280 ${sample.a260_280}` : ''}
                  {sample.measured_on ? ` · ${sample.measured_on}` : ''}
                </span>
              </dd>
            </>
          )}
          {sample.made_as && (
            <>
              <dt>Made as</dt>
              <dd>
                {sample.made_as}
                {sample.from_step ? <span className="muted small"> · step {sample.from_step}</span> : null}
              </dd>
            </>
          )}
          <dt>Freeze–thaw</dt>
          <dd className="num">{sample.thaw_count}</dd>
          {sample.access_note && (
            <>
              <dt>Access</dt>
              <dd>
                <span className="tag warn">{sample.access_note}</span>
              </dd>
            </>
          )}
          {project && (
            <>
              <dt>Project</dt>
              <dd>
                <Link to={`/projects/${project.id}`}>
                  {showCode(project.code)} {project.name}
                </Link>
              </dd>
            </>
          )}
          {experiment && (
            <>
              <dt>Experiment</dt>
              <dd>
                <Link to={`/experiments/${experiment.id}`}>
                  {showCode(experiment.code)} {experiment.name}
                </Link>
              </dd>
            </>
          )}
        </dl>
        {box && (
          <section className="ov-region">
            <div className="ov-head">
              <h2 className="h3">{box.name}</h2>
              <span className="muted small">{units.find((u) => u.id === box.unit_id)?.name}</span>
            </div>
            <BoxGrid box={box} samples={samples} chosen={sample.id} onPick={(cell) => cell.sample && navigate(`/samples/${cell.sample.id}`)} />
          </section>
        )}
        <Lineage sample={sample} samples={samples} boxes={boxes} units={units} />
        <History sample={sample} events={events} />
        <UsedIn sample={sample} events={events} experiments={experiments} />
        {canWrite && <SampleTools sample={sample} samples={samples} boxes={boxes} units={units} busy={busy} onDo={saveWith} />}
        {canWrite && (
          <section className="ov-region">
            <div className="ov-head">
              <h2 className="h3">Move it</h2>
            </div>
            <MoveForm sample={sample} boxes={boxes} units={units} samples={samples} busy={busy} onSave={moveAndLog} />
          </section>
        )}
        {canWrite && <MeasureForm sample={sample} busy={busy} onSave={saveWith} />}
        {sample.notes && <p className="pre">{sample.notes}</p>}
      </div>
    </>
  )
}

/**
 * What the tube measured (V2.15.0), and who may use it (V2.16.0). Both land
 * on the sample; the concentration also shows on the plasmid's page, listed
 * per tube, so you can see which prep was the good one.
 */
function MeasureForm({
  sample,
  busy,
  onSave,
}: {
  sample: Sample
  busy: boolean
  onSave: (patch: Partial<Sample>, event: SampleEvent) => void
}) {
  const [conc, setConc] = useState(sample.conc_ng_ul === null ? '' : String(sample.conc_ng_ul))
  const [ratio, setRatio] = useState(sample.a260_280 === null ? '' : String(sample.a260_280))
  const [access, setAccess] = useState(sample.access_note ?? '')
  const n = (v: string) => (v.trim() && Number.isFinite(Number(v)) ? Number(v) : null)
  return (
    <section className="ov-region">
      <div className="ov-head">
        <h2 className="h3">Measure it</h2>
      </div>
      <form
        className="row-fields"
        onSubmit={(e) => {
          e.preventDefault()
          const value = n(conc)
          onSave(
            { conc_ng_ul: value, a260_280: n(ratio), measured_on: value === null ? null : new Date().toISOString().slice(0, 10), access_note: access.trim() || null },
            newEvent(sample, value === null ? 'note' : 'measured', value === null ? 'Concentration cleared' : `${value} ng/µL${n(ratio) === null ? '' : ` · A260/280 ${n(ratio)}`}`),
          )
        }}
      >
        <div className="field">
          <label htmlFor="s-conc">Concentration (ng/µL)</label>
          <input id="s-conc" className="input" inputMode="decimal" value={conc} onChange={(e) => setConc(e.target.value)} />
        </div>
        <div className="field">
          <label htmlFor="s-ratio">A260/280</label>
          <input id="s-ratio" className="input" inputMode="decimal" value={ratio} onChange={(e) => setRatio(e.target.value)} />
        </div>
        <div className="field">
          <label htmlFor="s-access">Access note</label>
          <input id="s-access" className="input" maxLength={200} placeholder="e.g. ask before using" value={access} onChange={(e) => setAccess(e.target.value)} />
        </div>
        <button className="btn" type="submit" disabled={busy}>
          Save
        </button>
      </form>
    </section>
  )
}

function MoveForm({
  sample,
  boxes,
  units,
  samples,
  busy,
  onSave,
}: {
  sample: Sample
  boxes: SampleBox[]
  units: StorageUnit[]
  samples: Sample[]
  busy: boolean
  onSave: (patch: Partial<Sample>) => Promise<unknown> | unknown
}) {
  const [boxId, setBoxId] = useState(sample.box_id ?? '')
  const [position, setPosition] = useState(sample.position ?? '')
  const box = boxes.find((b) => b.id === boxId)
  const problem = box && position.trim() ? positionProblem(box, samples, position.trim(), sample.id) : null
  return (
    <form
      className="row-fields"
      onSubmit={(e) => {
        e.preventDefault()
        if (problem) return
        void onSave({ box_id: box ? box.id : null, position: box && position.trim() ? position.trim().toUpperCase() : null })
      }}
    >
      <div className="field">
        <label htmlFor="m-box">Box</label>
        <select id="m-box" className="input" value={boxId} onChange={(e) => setBoxId(e.target.value)}>
          <option value="">Not stored</option>
          {boxes.map((b) => (
            <option key={b.id} value={b.id}>
              {units.find((u) => u.id === b.unit_id)?.name} · {b.name}
            </option>
          ))}
        </select>
      </div>
      <div className="field">
        <label htmlFor="m-pos">Position</label>
        <input id="m-pos" className="input num" disabled={!box} value={position} onChange={(e) => setPosition(e.target.value)} />
      </div>
      <div className="actions">
        <button className="btn" disabled={busy || !!problem}>
          Move
        </button>
      </div>
      {problem && <p className="error">{problem}</p>}
    </form>
  )
}
