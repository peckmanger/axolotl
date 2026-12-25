import { Fragment, useMemo, useState } from 'react'
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import {
  ageText,
  cageRow,
  changeEvent,
  experimentsOfMouse,
  freeMarking,
  FURS,
  groupCages,
  historyOfMouse,
  isAlone,
  isHere,
  markingText,
  miceCsv,
  miceIn,
  mouseEventRow,
  mouseFacts,
  mouseMatches,
  mouseRow,
  moveMouse,
  moveWarnings,
  needsOf,
  newCage,
  newMouse,
  newMouseEvent,
  nextNumber,
  sexLabel,
  showCage,
  showMouse,
  sortMice,
  SEXES,
  STATUSES,
  statusLabel,
  type Cage,
  type CageGroup,
  type CageSort,
  type Fur,
  type Mouse,
  type MouseLookups,
  type MouseSort,
  type Sex,
  type MouseStatus,
} from '../domain/mice'
import { showCode } from '../domain/codes'
import { today } from '../domain/calendar'
import { useMouseRules } from '../lib/mouseStore'
import { useAction } from '../lib/useAction'
import { Empty, PageHead } from '../pages/Page'
import { useExperiments } from '../projects/ProjectsPages'
import { SidePanel, Tabs } from '../shell/SidePanel'
import { readDrag } from '../shell/dragDrop'
import { useOpenTab } from '../shell/tabs'
import { useCanWrite, useStorage } from '../storage/StorageProvider'
import type { Row } from '../storage/kinds'
import { CageBox, FurDot, Marking } from './Drawings'
import { CodeBlock } from './MouseCodes'
import { MouseBleeds, MouseCounts, MouseDiscardLog } from './MouseWatch'
import { printCard } from './printCard'
import { useAllCages, useMouseEvents, useMouseHouse } from './useMice'

// The Mouse House (V2.M1.0): the cages as they stand on the shelf, the mice
// in the one you pick, and a table of every mouse under them. A mouse's
// number is permanent — M-0248 is that mouse for ever — and your own lab
// number sits beside it.

const row = (x: object) => x as Row
const niceDay = (d: string | null) => (d ? new Date(`${d}T12:00:00`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) : '—')

/** The names a page needs to turn ids into words. */
function useLookups(): MouseLookups & { experiments: { id: string; label: string }[] } {
  const { mice } = useMouseHouse()
  const all = useAllCages()
  const experiments = useExperiments().live
  return {
    cage: (id) => all.find((c) => c.id === id),
    mouse: (id) => mice.find((m) => m.id === id),
    experiment: (id) => {
      const x = experiments.find((e) => e.id === id)
      return x ? `${showCode(x.code)} · ${x.name}` : ''
    },
    experiments: experiments.map((e) => ({ id: e.id, label: `${showCode(e.code)} · ${e.name}` })),
  }
}

type Tab = 'cages' | 'all'

export function MouseHousePage() {
  const { storage } = useStorage()
  const { canWrite, reason } = useCanWrite('mice')
  const { cages, mice } = useMouseHouse()
  const rules = useMouseRules()
  const { busy, error, run } = useAction()
  const [params, setParams] = useSearchParams()
  const tab: Tab = params.get('tab') === 'all' ? 'all' : 'cages'
  const picked = params.get('cage')
  const setTab = (t: Tab) => setParams(t === 'cages' ? {} : { tab: t }, { replace: true })
  const pick = (id: string | null) => setParams(id ? { cage: id } : {}, { replace: true })
  const [panel, setPanel] = useState<'cage' | 'mouse' | null>(null)
  const here = mice.filter(isHere)

  const addCage = () =>
    run(async () => {
      const c = newCage(nextNumber(await storage.list('mouse_cages').then((rs) => rs.map((r) => ({ number: Number(r.data.number) || 0 })))))
      await storage.save('mouse_cages', row(cageRow(c)))
      pick(c.id)
    })

  return (
    <>
      <PageHead
        crumb="Animals"
        title="Mouse House"
        actions={
          canWrite && (
            <span className="actions tight" style={{ paddingTop: 0 }}>
              <button className="btn" onClick={() => void addCage()} disabled={busy}>
                New cage
              </button>
              <button className="btn primary" onClick={() => setPanel('mouse')} disabled={busy}>
                New mouse
              </button>
            </span>
          )
        }
      />
      <Tabs<Tab>
        tabs={[
          { id: 'cages', label: 'Cages', count: cages.length },
          { id: 'all', label: 'All mice', count: here.length },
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
        {tab === 'cages' ? (
          <CagesTab cages={cages} mice={mice} picked={picked} onPick={pick} canWrite={canWrite} busy={busy} onNewCage={() => void addCage()} onNewMouse={() => setPanel('mouse')} />
        ) : (
          <MiceTable mice={here} cages={cages} />
        )}
      </div>
      {panel === 'cage' && (
        <SidePanel title="New cage" onClose={() => setPanel(null)}>
          <CageForm onDone={() => setPanel(null)} />
        </SidePanel>
      )}
      {panel === 'mouse' && (
        <SidePanel title="New mouse" onClose={() => setPanel(null)}>
          <MouseForm mice={mice} cages={cages} into={picked} rulesScheme={rules.scheme} onDone={() => setPanel(null)} />
        </SidePanel>
      )}
    </>
  )
}

// ------------------------------------------------------------------ cages

function CagesTab({
  cages,
  mice,
  picked,
  onPick,
  canWrite,
  busy,
  onNewCage,
  onNewMouse,
}: {
  cages: Cage[]
  mice: Mouse[]
  picked: string | null
  onPick: (id: string | null) => void
  canWrite: boolean
  busy: boolean
  onNewCage: () => void
  onNewMouse: () => void
}) {
  const { storage } = useStorage()
  const rules = useMouseRules()
  const look = useLookups()
  const { error, run } = useAction()
  const [q, setQ] = useState('')
  const [group, setGroup] = useState<CageGroup>('none')
  const [sort, setSort] = useState<CageSort>('number')
  const [over, setOver] = useState<string | null>(null)

  const shown = cages.filter((c) => !q.trim() || showCage(c.number).toLowerCase().includes(q.trim().toLowerCase()) || miceIn(mice, c.id).some((m) => mouseMatches(m, c, q)))
  const groups = groupCages(shown, mice, group, sort, (id) => look.experiment(id))
  const chosen = cages.find((c) => c.id === picked) ?? null

  /** A mouse dragged onto a cage: the move, with a question when something is off. */
  const drop = (cage: Cage, e: React.DragEvent) => {
    e.preventDefault()
    setOver(null)
    const item = readDrag(e.dataTransfer)
    const id = item?.path.match(/^\/mice\/([0-9a-f-]+)/i)?.[1]
    const m = id ? mice.find((x) => x.id === id) : null
    if (!m || !canWrite) return
    const warnings = moveWarnings(m, cage, mice, rules)
    if (warnings.length && !confirm(`${warnings.join('\n')}\n\nMove ${showMouse(m.number)} anyway?`)) return
    const move = moveMouse(m, cage, cages)
    if (!move) return
    void run(async () => {
      await storage.save('mice', row(mouseRow(move.mouse)))
      await storage.save('mouse_events', row(mouseEventRow(move.event)))
    })
  }

  if (!cages.length)
    return (
      <Empty title="No cages yet">
        Add a cage and it gets a permanent number, C-001 upwards. Mice go in it, and the shelf below shows at a glance which cage holds which, how they are
        marked and what needs doing.
      </Empty>
    )

  return (
    <div className="mousehouse">
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      <div className="filterbar">
        <input className="input grow" placeholder="Search cage, mouse, strain" aria-label="Search the Mouse House" value={q} onChange={(e) => setQ(e.target.value)} />
        <select className="input" aria-label="Group cages" value={group} onChange={(e) => setGroup(e.target.value as CageGroup)}>
          <option value="none">Group: none</option>
          <option value="experiment">Group: Experiment</option>
          <option value="strain">Group: Strain</option>
          <option value="location">Group: Where</option>
        </select>
        <select className="input" aria-label="Sort cages" value={sort} onChange={(e) => setSort(e.target.value as CageSort)}>
          <option value="number">Sort: Cage number</option>
          <option value="full">Sort: Fullest first</option>
          <option value="location">Sort: Where</option>
        </select>
      </div>

      {groups.map((g) => (
        <section key={g.label || 'all'} className="shelf-group">
          {g.label && <h2 className="h3">{g.label}</h2>}
          <div className="shelf">
            {g.cages.map((c) => {
              const inside = miceIn(mice, c.id)
              return (
                <div key={c.id} className={`cage${c.id === picked ? ' on' : ''}${over === c.id ? ' over' : ''}`}>
                  <button
                    className="cage-btn"
                    aria-pressed={c.id === picked}
                    onClick={() => onPick(c.id === picked ? null : c.id)}
                    onDragOver={(e) => {
                      if (!canWrite) return
                      e.preventDefault()
                      setOver(c.id)
                    }}
                    onDragLeave={() => setOver((o) => (o === c.id ? null : o))}
                    onDrop={(e) => drop(c, e)}
                  >
                    <CageBox cage={c} mice={mice} selected={c.id === picked} alone={isAlone(mice, c.id, rules)} />
                  </button>
                  <span className="cage-label">
                    {inside.length} {inside.length === 1 ? 'mouse' : 'mice'}
                    {c.location ? ` · ${c.location}` : ''}
                  </span>
                </div>
              )
            })}
            {canWrite && (
              <button className="cage-add" onClick={onNewCage} disabled={busy} aria-label="Add a cage">
                +
              </button>
            )}
          </div>
          <div className="shelf-plank" aria-hidden="true" />
        </section>
      ))}

      {chosen && <CageFan cage={chosen} mice={mice} canWrite={canWrite} onClose={() => onPick(null)} onNewMouse={onNewMouse} />}

      <div className="row-between">
        <h2 className="h2">Active mice</h2>
        <span className="muted small">{canWrite ? 'Drag a row or a card onto a cage to move the mouse' : 'Read only on this device'}</span>
      </div>
      <MiceTable mice={mice.filter(isHere)} cages={cages} />
    </div>
  )
}

/** The cage that is open: its mice, side by side. */
function CageFan({ cage, mice, canWrite, onClose, onNewMouse }: { cage: Cage; mice: Mouse[]; canWrite: boolean; onClose: () => void; onNewMouse: () => void }) {
  const rules = useMouseRules()
  const inside = miceIn(mice, cage.id)
  return (
    <section className="cage-open" aria-label={`${showCage(cage.number)}, open`}>
      <div className="ov-head">
        <h2 className="h3">
          {showCage(cage.number)}
          {cage.name ? ` · ${cage.name}` : ''}
        </h2>
        <span className="muted small">
          {inside.length} of {rules.cageLimit}
          {cage.location ? ` · ${cage.location}` : ''}
        </span>
        <button className="iconbtn" aria-label="Close the cage" onClick={onClose}>
          ×
        </button>
      </div>
      <div className="fan">
        {inside.map((m) => (
          <MouseCard key={m.id} mouse={m} cage={cage} />
        ))}
        {canWrite && (
          <button className="fan-add" onClick={onNewMouse}>
            <span aria-hidden="true">+</span>
            <small>{inside.length >= rules.cageLimit ? `Over your limit of ${rules.cageLimit}: it will ask first` : 'Another mouse, new or one you already have'}</small>
          </button>
        )}
        {!inside.length && !canWrite && <p className="muted">This cage is empty.</p>}
      </div>
    </section>
  )
}

/** One mouse, as the cage shows it. */
export function MouseCard({ mouse, cage }: { mouse: Mouse; cage: Cage | undefined }) {
  const look = useLookups()
  const openTab = useOpenTab()
  const latest = look.experiment(mouse.experiment_ref)
  return (
    <article className="mouse-card">
      <Link className="mouse-card-bar" to={`/mice/${mouse.id}`} draggable data-drag-title={showMouse(mouse.number)}>
        {cage ? showCage(cage.number) : 'No cage'}
      </Link>
      <div className="mouse-card-body">
        <div className="mouse-card-head">
          <b>{showMouse(mouse.number)}</b>
          {mouse.lab_no && <span className="muted">Lab no. {mouse.lab_no}</span>}
          <span className="grow" />
          <span className="fur-name">
            <FurDot fur={mouse.fur} />
            {mouse.fur}
          </span>
        </div>
        <Marking scheme={mouse.marking_scheme} marking={mouse.marking} />
        <p className="mark-caption">{markingText(mouse)}</p>
        <dl className="facts tight">
          <dt>Strain</dt>
          <dd>{mouse.strain || '—'}</dd>
          <dt>Sex</dt>
          <dd>{sexLabel(mouse.sex)}</dd>
          <dt>Age</dt>
          <dd>{ageText(mouse.born_on, today())}</dd>
          <dt>Status</dt>
          <dd>{statusLabel(mouse.status)}</dd>
          {latest && (
            <>
              <dt>Latest</dt>
              <dd>{latest}</dd>
            </>
          )}
        </dl>
        <div className="actions tight">
          <Link className="btn sm" to={`/mice/${mouse.id}`}>
            More info
          </Link>
          <button className="btn sm" onClick={() => openTab(`/mice/${mouse.id}`, showMouse(mouse.number))}>
            New tab ↗
          </button>
        </div>
      </div>
    </article>
  )
}

// ------------------------------------------------------------------ table

const COLUMNS: { id: MouseSort; label: string }[] = [
  { id: 'number', label: 'Mouse' },
  { id: 'cage', label: 'Cage' },
  { id: 'fur', label: 'Fur' },
  { id: 'strain', label: 'Strain' },
  { id: 'sex', label: 'Sex' },
  { id: 'status', label: 'Status' },
  { id: 'needs', label: 'Needs' },
]

function MiceTable({ mice, cages }: { mice: Mouse[]; cages: Cage[] }) {
  const rules = useMouseRules()
  const [by, setBy] = useState<MouseSort>('number')
  const [up, setUp] = useState(true)
  const cageOf = (id: string | null) => cages.find((c) => c.id === id)
  const sorted = useMemo(
    () => sortMice(mice, by, up, (id) => cageOf(id)?.number ?? 9999, (m) => needsOf(m, mice, rules).length),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [mice, cages, by, up, rules],
  )
  if (!mice.length) return <p className="muted">No mice yet.</p>
  return (
    <div className="table-wrap">
      <table className="tbl rows">
        <thead>
          <tr>
            {COLUMNS.map((c) => (
              <th key={c.id} aria-sort={by === c.id ? (up ? 'ascending' : 'descending') : 'none'}>
                <button className="linkbtn" onClick={() => (by === c.id ? setUp(!up) : (setBy(c.id), setUp(true)))}>
                  {c.label}
                  {by === c.id ? (up ? ' ↑' : ' ↓') : ''}
                </button>
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {sorted.map((m) => {
            const needs = needsOf(m, mice, rules)
            const cage = cageOf(m.cage_id)
            return (
              <tr key={m.id}>
                <td>
                  <Link className="strong" to={`/mice/${m.id}`} draggable data-drag-title={showMouse(m.number)}>
                    {showMouse(m.number)}
                  </Link>
                </td>
                <td>{cage ? showCage(cage.number) : '—'}</td>
                <td>
                  <FurDot fur={m.fur} />
                  {m.fur}
                </td>
                <td>{m.strain || '—'}</td>
                <td>{m.sex === 'unknown' ? '—' : m.sex === 'female' ? 'F' : 'M'}</td>
                <td>
                  <span className={`tag ${m.status === 'left' ? 'idle' : 'ok'}`}>{statusLabel(m.status)}</span>
                </td>
                <td className={needs.length ? 'needs' : undefined}>{needs.join(' · ') || '—'}</td>
              </tr>
            )
          })}
        </tbody>
      </table>
    </div>
  )
}

// ------------------------------------------------------------------- forms

function CageForm({ onDone }: { onDone: () => void }) {
  const { storage } = useStorage()
  const { busy, error, run } = useAction()
  const [name, setName] = useState('')
  const [location, setLocation] = useState('')
  const [notes, setNotes] = useState('')
  const save = () =>
    void run(async () => {
      const list = await storage.list('mouse_cages')
      const c = newCage(nextNumber(list.map((r) => ({ number: Number(r.data.number) || 0 }))), {
        name: name.trim() || null,
        location: location.trim() || null,
        notes: notes.trim() || null,
      })
      await storage.save('mouse_cages', row(cageRow(c)))
      onDone()
    })
  return (
    <div className="stack">
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      <p className="hint">The number is given by Axolotl and never changes.</p>
      <div className="field">
        <label htmlFor="cage-name">Name (optional)</label>
        <input id="cage-name" className="input" value={name} onChange={(e) => setName(e.target.value)} placeholder="Breeding 3" />
      </div>
      <div className="field">
        <label htmlFor="cage-where">Where it stands</label>
        <input id="cage-where" className="input" value={location} onChange={(e) => setLocation(e.target.value)} placeholder="Rack 2, shelf 1" />
      </div>
      <div className="field">
        <label htmlFor="cage-notes">Notes</label>
        <textarea id="cage-notes" className="input" rows={3} value={notes} onChange={(e) => setNotes(e.target.value)} />
      </div>
      <div className="actions">
        <button className="btn primary" onClick={save} disabled={busy}>
          Save
        </button>
      </div>
    </div>
  )
}

export function MouseForm({
  mice,
  cages,
  into,
  rulesScheme,
  editing,
  onDone,
}: {
  mice: Mouse[]
  cages: Cage[]
  into?: string | null
  rulesScheme: Mouse['marking_scheme']
  editing?: Mouse
  onDone: (m?: Mouse) => void
}) {
  const { storage } = useStorage()
  const rules = useMouseRules()
  const look = useLookups()
  const { busy, error, run } = useAction()
  const [draft, setDraft] = useState<Mouse>(() => editing ?? newMouse(0, { cage_id: into ?? null, marking_scheme: rulesScheme, arrived_on: today() }))
  // Until the marking is chosen by hand it follows the cage: the first number
  // nobody in it carries, worked out again whenever the cage or the cage's
  // mice change.
  const [ownMarking, setOwnMarking] = useState(!!editing)
  const marking = ownMarking ? draft.marking : freeMarking(mice, draft.cage_id, draft.marking_scheme, draft.id)
  const set = (patch: Partial<Mouse>) => setDraft({ ...draft, ...patch })
  const cage = cages.find((c) => c.id === draft.cage_id)
  const warnings = cage ? moveWarnings({ ...draft, marking }, cage, mice, rules) : []
  const others = mice.filter((m) => m.id !== draft.id && isHere(m))

  const save = () =>
    void run(async () => {
      if (warnings.length && !confirm(`${warnings.join('\n')}\n\nSave anyway?`)) return
      const ready = { ...draft, marking }
      if (editing) {
        await storage.save('mice', row(mouseRow(ready)))
        const change = changeEvent(editing, ready)
        if (change) await storage.save('mouse_events', row(mouseEventRow(change)))
        if (editing.cage_id !== draft.cage_id) {
          const move = moveMouse(editing, cages.find((c) => c.id === draft.cage_id) ?? null, cages)
          if (move) await storage.save('mouse_events', row(mouseEventRow(move.event)))
        }
        onDone(ready)
        return
      }
      const list = await storage.list('mice')
      const m = { ...ready, number: nextNumber(list.map((r) => ({ number: Number(r.data.number) || 0 }))) }
      await storage.save('mice', row(mouseRow(m)))
      await storage.save(
        'mouse_events',
        row(mouseEventRow(newMouseEvent(m.id, 'added', cage ? `Added to ${showCage(cage.number)}` : 'Added, no cage yet', { to_cage: m.cage_id }))),
      )
      onDone(m)
    })

  const field = (id: string, label: string, value: string | null, onChange: (v: string) => void, type = 'text', placeholder = '') => (
    <div className="field">
      <label htmlFor={`m-${id}`}>{label}</label>
      <input id={`m-${id}`} className="input" type={type} value={value ?? ''} onChange={(e) => onChange(e.target.value)} placeholder={placeholder} />
    </div>
  )

  return (
    <div className="stack">
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      {!editing && <p className="hint">The M number is given by Axolotl and never changes. Your own lab number sits beside it.</p>}
      <div className="grid-two">
        {field('lab', 'Lab number', draft.lab_no, (v) => set({ lab_no: v.trim() || null }), 'text', '31')}
        {field('tag', 'Ear tag or RFID', draft.ear_tag, (v) => set({ ear_tag: v.trim() || null }))}
      </div>
      <div className="field">
        <label htmlFor="m-cage">Cage</label>
        <select id="m-cage" className="input" value={draft.cage_id ?? ''} onChange={(e) => set({ cage_id: e.target.value || null })}>
          <option value="">No cage yet</option>
          {cages.map((c) => (
            <option key={c.id} value={c.id}>
              {showCage(c.number)}
              {c.name ? ` · ${c.name}` : ''} ({miceIn(mice, c.id).filter((m) => m.id !== draft.id).length})
            </option>
          ))}
        </select>
      </div>
      <div className="grid-two">
        <div className="field">
          <label htmlFor="m-mark">Marking in the cage</label>
          <select
            id="m-mark"
            className="input"
            value={marking ?? ''}
            onChange={(e) => {
              setOwnMarking(true)
              set({ marking: e.target.value ? Number(e.target.value) : null })
            }}
          >
            <option value="">Not marked</option>
            {[1, 2, 3].map((n) => (
              <option key={n} value={n}>
                {n} {n === 1 ? 'stripe' : 'stripes'}
              </option>
            ))}
          </select>
          <p className="hint">Tail stripes. The scheme is set in Settings → Mouse House.</p>
        </div>
        <div className="field">
          <label htmlFor="m-fur">Fur</label>
          <select id="m-fur" className="input" value={draft.fur} onChange={(e) => set({ fur: e.target.value as Fur })}>
            {FURS.map((f) => (
              <option key={f.id} value={f.id}>
                {f.label}
              </option>
            ))}
          </select>
        </div>
      </div>
      <div className="grid-two">
        <div className="field">
          <label htmlFor="m-sex">Sex</label>
          <select id="m-sex" className="input" value={draft.sex} onChange={(e) => set({ sex: e.target.value as Sex })}>
            {SEXES.map((s) => (
              <option key={s.id} value={s.id}>
                {s.label}
              </option>
            ))}
          </select>
        </div>
        <div className="field">
          <label htmlFor="m-status">Status</label>
          <select id="m-status" className="input" value={draft.status} onChange={(e) => set({ status: e.target.value as MouseStatus })}>
            {STATUSES.map((s) => (
              <option key={s.id} value={s.id}>
                {s.label}
              </option>
            ))}
          </select>
        </div>
      </div>
      <div className="grid-two">
        {field('born', 'Born', draft.born_on, (v) => set({ born_on: v || null }), 'date')}
        {field('arrived', 'Arrived', draft.arrived_on, (v) => set({ arrived_on: v || null }), 'date')}
      </div>
      <div className="grid-two">
        {field('strain', 'Strain', draft.strain, (v) => set({ strain: v.trim() || null }), 'text', 'C57BL/6J')}
        {field('line', 'Line', draft.line, (v) => set({ line: v.trim() || null }))}
      </div>
      <div className="grid-two">
        {field('geno', 'Genotype', draft.genotype, (v) => set({ genotype: v.trim() || null }), 'text', 'WT, Het, Hom…')}
        {field('litter', 'Litter', draft.litter, (v) => set({ litter: v.trim() || null }), 'text', 'L-042')}
      </div>
      <div className="grid-two">
        <div className="field">
          <label htmlFor="m-mother">Mother</label>
          <select id="m-mother" className="input" value={draft.mother_id ?? ''} onChange={(e) => set({ mother_id: e.target.value || null })}>
            <option value="">Not known</option>
            {others.map((m) => (
              <option key={m.id} value={m.id}>
                {showMouse(m.number)}
              </option>
            ))}
          </select>
        </div>
        <div className="field">
          <label htmlFor="m-father">Father</label>
          <select id="m-father" className="input" value={draft.father_id ?? ''} onChange={(e) => set({ father_id: e.target.value || null })}>
            <option value="">Not known</option>
            {others.map((m) => (
              <option key={m.id} value={m.id}>
                {showMouse(m.number)}
              </option>
            ))}
          </select>
        </div>
      </div>
      <div className="field">
        <label htmlFor="m-exp">Experiment</label>
        <select id="m-exp" className="input" value={draft.experiment_ref ?? ''} onChange={(e) => set({ experiment_ref: e.target.value || null })}>
          <option value="">None</option>
          {look.experiments.map((x) => (
            <option key={x.id} value={x.id}>
              {x.label}
            </option>
          ))}
        </select>
      </div>
      <div className="grid-two">
        {field('group', 'Study group', draft.study_group, (v) => set({ study_group: v.trim() || null }), 'text', 'Treated, control…')}
        {field('inf', 'Infected on', draft.infected_on, (v) => set({ infected_on: v || null }), 'date')}
      </div>
      <div className="grid-two">
        {field('par', 'Infecting parasite', draft.infecting_parasite, (v) => set({ infecting_parasite: v.trim() || null }), 'text', 'P. berghei ANKA')}
        {field('cell', 'Cell line', draft.cell_line, (v) => set({ cell_line: v.trim() || null }))}
      </div>
      <label className="checkline">
        <input type="checkbox" checked={draft.transfected} onChange={(e) => set({ transfected: e.target.checked })} />
        <span>The line it was given came from a transfection</span>
      </label>
      <div className="grid-two">
        {field('end', `Endpoint %, its own (Settings says ${rules.endpointPercent})`, draft.endpoint_percent === null ? null : String(draft.endpoint_percent), (v) =>
          set({ endpoint_percent: v.trim() === '' ? null : Number(v) }), 'number')}
        {field('bleed', `Bleed every days, its own (Settings says ${rules.bleedEveryDays})`, draft.bleed_every_days === null ? null : String(draft.bleed_every_days), (v) =>
          set({ bleed_every_days: v.trim() === '' ? null : Math.round(Number(v)) }), 'number')}
      </div>
      <div className="grid-two">
        {field('resp', 'Responsible', draft.responsible, (v) => set({ responsible: v.trim() || null }))}
        {field('feat', 'Special features', draft.features, (v) => set({ features: v.trim() || null }))}
      </div>
      <div className="field">
        <label htmlFor="m-notes">Notes</label>
        <textarea id="m-notes" className="input" rows={3} value={draft.notes ?? ''} onChange={(e) => set({ notes: e.target.value.trim() || null })} />
      </div>
      {warnings.map((w) => (
        <p className="callout" key={w}>
          {w}
        </p>
      ))}
      <div className="actions">
        <button className="btn primary" onClick={save} disabled={busy}>
          Save
        </button>
        <button className="btn" onClick={() => onDone()} disabled={busy}>
          Cancel
        </button>
      </div>
    </div>
  )
}

// -------------------------------------------------------------- one mouse

export function MousePage() {
  const { id } = useParams()
  const navigate = useNavigate()
  const { storage } = useStorage()
  const { canWrite } = useCanWrite('mice')
  const { cages, mice } = useMouseHouse()
  const allCages = useAllCages()
  const events = useMouseEvents()
  const look = useLookups()
  const rules = useMouseRules()
  const { busy, error, run } = useAction()
  const [editing, setEditing] = useState(false)
  const [said, setSaid] = useState('')
  const mouse = mice.find((m) => m.id === id)

  if (!mouse)
    return (
      <>
        <PageHead crumb="Mouse House" title="Mouse not found" />
        <div className="page">
          <Link to="/mice" className="linkbtn">
            Back to the Mouse House
          </Link>
        </div>
      </>
    )

  const cage = allCages.find((c) => c.id === mouse.cage_id)
  const facts = mouseFacts(mouse, look)
  const history = historyOfMouse(events, mouse.id)
  const needs = needsOf(mouse, mice, rules)

  const saveCsv = () => {
    const text = miceCsv([mouse], look)
    const url = URL.createObjectURL(new Blob([text], { type: 'text/csv;charset=utf-8' }))
    const a = document.createElement('a')
    a.href = url
    a.download = `${showMouse(mouse.number)}.csv`
    a.click()
    setTimeout(() => URL.revokeObjectURL(url), 4000)
    setSaid('CSV saved.')
  }

  return (
    <>
      <PageHead
        crumb={`Mouse House${cage ? ` · ${showCage(cage.number)}` : ''}`}
        title={showMouse(mouse.number)}
        actions={
          <span className="actions tight" style={{ paddingTop: 0 }}>
            <button className="btn" onClick={() => void printCard(mouse, facts, look)}>
              Print card
            </button>
            <button className="btn" onClick={saveCsv}>
              CSV
            </button>
            {canWrite && (
              <button className="btn primary" onClick={() => setEditing(true)}>
                Edit
              </button>
            )}
          </span>
        }
      />
      <div className="page wide two-col">
        <div>
          {error && (
            <p className="error" role="alert">
              {error}
            </p>
          )}
          {needs.length > 0 && (
            <p className="callout">{needs.join(' · ')}</p>
          )}
          <section className="ov-region">
            <div className="ov-head">
              <h2 className="h3">Marking</h2>
            </div>
            <Marking scheme={mouse.marking_scheme} marking={mouse.marking} />
            <p className="mark-caption">{markingText(mouse)}</p>
          </section>
          <MouseCounts mouse={mouse} />
          <MouseBleeds mouse={mouse} />
          <section className="ov-region">
            <div className="ov-head">
              <h2 className="h3">History</h2>
              <span className="muted small">written by the app from what was recorded</span>
            </div>
            {!history.length ? (
              <p className="muted">Nothing recorded yet.</p>
            ) : (
              <ul className="hist">
                {history.map((e) => (
                  <li key={e.id}>
                    <span className="num">{new Date(e.at).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })}</span>
                    <span>{e.text}</span>
                  </li>
                ))}
              </ul>
            )}
            {canWrite && <AddNote mouseId={mouse.id} />}
          </section>
          {experimentsOfMouse(events, mouse.id).length > 0 && (
            <section className="ov-region">
              <div className="ov-head">
                <h2 className="h3">Experiments</h2>
              </div>
              <ul className="plain">
                {experimentsOfMouse(events, mouse.id).map((x) => (
                  <li key={x}>{look.experiment(x) || 'An experiment that is no longer here'}</li>
                ))}
              </ul>
            </section>
          )}
          <MouseDiscardLog mouse={mouse} />
        </div>
        <aside>
          <div className="panel-box">
            <dl className="facts">
              {facts
                .filter((f) => f.value)
                .map((f) => (
                  <Fragment key={f.label}>
                    <dt>{f.label}</dt>
                    <dd>
                      {f.label === 'Fur' ? (
                        <>
                          <FurDot fur={mouse.fur} />
                          {f.value}
                        </>
                      ) : f.label === 'Born' || f.label === 'Arrived' ? (
                        niceDay(f.value)
                      ) : (
                        f.value
                      )}
                    </dd>
                  </Fragment>
                ))}
            </dl>
          </div>
          <CodeBlock path={`/mice/${mouse.id}`} label={showMouse(mouse.number)} blurb="Works with the phone's own camera. A cage has one too, which opens the cage." />
          {cage && <CodeBlock path={`/mice?cage=${cage.id}`} label={showCage(cage.number)} blurb="Scanning the cage opens it in the Mouse House." />}
          <p className="muted small" role="status">
            {said}
          </p>
          {canWrite && (
            <div className="actions">
              <button
                className="linkbtn"
                disabled={busy}
                onClick={() =>
                  confirm(`Remove ${showMouse(mouse.number)} from the list? Its number and history are kept.`) &&
                  void run(async () => {
                    await storage.save('mice', row(mouseRow({ ...mouse, deleted_at: new Date().toISOString() })))
                    navigate('/mice')
                  })
                }
              >
                Remove from the list
              </button>
            </div>
          )}
        </aside>
      </div>
      {editing && (
        <SidePanel title={`Edit ${showMouse(mouse.number)}`} onClose={() => setEditing(false)}>
          <MouseForm mice={mice} cages={cages} rulesScheme={mouse.marking_scheme} editing={mouse} onDone={() => setEditing(false)} />
        </SidePanel>
      )}
    </>
  )
}

function AddNote({ mouseId }: { mouseId: string }) {
  const { storage } = useStorage()
  const { busy, run } = useAction()
  const [text, setText] = useState('')
  return (
    <div className="stack-s" style={{ marginTop: 10 }}>
      <label className="eyebrow" htmlFor="mouse-note">
        Add a note to the history
      </label>
      <div className="actions tight">
        <input id="mouse-note" className="input grow" value={text} onChange={(e) => setText(e.target.value)} placeholder="What happened" />
        <button
          className="btn"
          disabled={busy || !text.trim()}
          onClick={() =>
            void run(async () => {
              await storage.save('mouse_events', row(mouseEventRow(newMouseEvent(mouseId, 'note', text))))
              setText('')
            })
          }
        >
          Add
        </button>
      </div>
      <p className="hint">A line is never changed or removed. A correction is added under it.</p>
    </div>
  )
}
