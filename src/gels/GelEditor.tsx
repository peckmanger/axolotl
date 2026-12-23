import { useEffect, useState, type DragEvent } from 'react'
import { GEL_KINDS, ladderKindOf, LANE_COLUMNS, laneRows, loadLane, moveLane, newGel, newLane, setLaneCount, type GelData, type GelKind, type GelLane } from '../domain/gels'
import { allLadders, bandLabel, bandPosition, ladderById, parseBands, parseSizes, saveCustomLadders, customLadders, type Ladder } from '../domain/ladders'
import type { GelModule, Module } from '../domain/modules'
import { GelPlanBar } from './GelPlanBar'

// The gel and blot add-in: lanes, what is loaded in each, and the ladder,
// with a drawing of the gel that updates as you fill it in.
//
//   Drag a sample chip onto a lane (or tap the chip, then the lane).
//   Drag a lane by its number to reorder.
//   Expected sizes appear as dashed bands, read against the ladder.

const SAMPLE_TYPE = 'application/x-axolotl-sample'
const LANE_TYPE = 'application/x-axolotl-lane'

/** The ladder list, kept fresh when the ladder manager changes it. */
export function useLadders(): Ladder[] {
  const [list, setList] = useState(allLadders)
  useEffect(() => {
    const again = () => setList(allLadders())
    window.addEventListener('axolotl-ladders', again)
    window.addEventListener('storage', again)
    return () => {
      window.removeEventListener('axolotl-ladders', again)
      window.removeEventListener('storage', again)
    }
  }, [])
  return list
}

/** A drawing of the gel: lanes, the ladder's bands, and the bands you expect. */
/** The bands whose labels are at least 9 units apart, going down the gel. */
function labelled(bands: number[], y: (size: number) => number): number[] {
  const out: number[] = []
  let last = -Infinity
  for (const b of [...bands].sort((a, c) => c - a)) {
    const at = y(b)
    if (at - last < 9) continue
    last = at
    out.push(b)
  }
  return out
}

export function GelPicture({ gel }: { gel: GelData }) {
  const ladders = useLadders()
  const ladder = ladders.find((l) => l.id === gel.ladderId)
  const kind = ladderKindOf(gel.kind)
  const laneW = 34
  const left = 58
  const top = 30
  const h = 220
  const w = left + Math.max(1, gel.lanes.length) * laneW + 12
  const y = (size: number) => top + (ladder ? bandPosition(size, ladder) : 0.5) * h
  return (
    <svg className={`gel-pic gel-${gel.kind}`} viewBox={`0 0 ${w} ${top + h + 8}`} role="img" aria-label={`${gel.kind === 'western' ? 'Blot' : 'Gel'} with ${gel.lanes.length} lanes`}>
      <rect className="gel-bg" x={left - 6} y={top - 10} width={w - left} height={h + 14} />
      {ladder &&
        // Only the labels that have room: a 17-band ladder crowds its own
        // numbers into an unreadable block in the middle of the gel.
        labelled(ladder.bands, y).map((b) => (
          <text key={b} className="gel-size" x={left - 10} y={y(b) + 3} textAnchor="end">
            {bandLabel(b, kind).replace(' ', ' ')}
          </text>
        ))}
      {gel.lanes.map((l, i) => {
        const x = left + i * laneW
        const expected = l.ladder ? [] : parseSizes(l.expected, kind)
        return (
          <g key={l.id}>
            <text className="gel-lane-no" x={x + laneW / 2 - 3} y={top - 16} textAnchor="middle">
              {i + 1}
            </text>
            <rect className="gel-well" x={x + 3} y={top - 8} width={laneW - 12} height={4} />
            {l.ladder && ladder && ladder.bands.map((b) => <rect key={b} className={`gel-band${ladder.bold?.includes(b) ? ' bold' : ''}`} x={x + 3} y={y(b) - 1.5} width={laneW - 12} height={ladder.bold?.includes(b) ? 4 : 3} />)}
            {expected.map((e, n) => (
              <rect key={n} className="gel-expected" x={x + 3} y={y(e.size) - 2} width={laneW - 12} height={4}>
                <title>{e.text}</title>
              </rect>
            ))}
          </g>
        )
      })}
    </svg>
  )
}

/** Read-only: the drawing and the lane table. */
export function GelView({ gel, title }: { gel: GelData; title?: string }) {
  const ladders = useLadders()
  const ladder = ladders.find((l) => l.id === gel.ladderId)
  const kindLabel = GEL_KINDS.find((k) => k.id === gel.kind)?.label
  return (
    <div className="gel-view">
      <div className="gel-meta">
        <b>{title || gel.title || kindLabel}</b>
        {gel.percent && <span className="muted">{gel.percent}</span>}
        {ladder && <span className="muted">Ladder: {ladder.name}</span>}
        {gel.kind === 'western' && gel.primary && <span className="muted">Primary: {gel.primary}</span>}
        {gel.kind === 'western' && gel.secondary && <span className="muted">Secondary: {gel.secondary}</span>}
      </div>
      <div className="gel-body">
        <GelPicture gel={gel} />
        <div className="table-wrap">
          <table className="tbl">
            <thead>
              <tr>
                {LANE_COLUMNS.map((c) => (
                  <th key={c}>{c}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {laneRows(gel, ladder?.name).map((r, i) => (
                <tr key={i}>
                  {r.map((c, j) => (
                    <td key={j} className={j === 0 ? 'num' : undefined}>
                      {c}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
      {gel.note && <p className="muted">{gel.note}</p>}
    </div>
  )
}

/**
 * The editable add-in. `samples` are offered as chips to drag onto lanes
 * (the experiment's samples, say); `attachments` can be linked as the photo.
 */
export function GelEditor({
  gel,
  onChange,
  samples = [],
  attachments = [],
  idPrefix,
  module: gelModule,
  modules,
  onChangeModule,
}: {
  gel: GelData
  onChange: (g: GelData) => void
  samples?: string[]
  attachments?: { id: string; name: string }[]
  idPrefix: string
  /** In a protocol: the module itself, so the gel can say which step it analyses (V2.24.0). */
  module?: GelModule
  modules?: Module[]
  onChangeModule?: (m: GelModule) => void
}) {
  const ladders = useLadders()
  const lk = ladderKindOf(gel.kind)
  const [armed, setArmed] = useState<string | null>(null)
  const [over, setOver] = useState<string | null>(null)
  const [manage, setManage] = useState(false)
  const set = (patch: Partial<GelData>) => onChange({ ...gel, ...patch })
  const setLane = (id: string, patch: Partial<GelLane>) => set({ lanes: gel.lanes.map((l) => (l.id === id ? { ...l, ...patch } : l)) })
  const fid = (k: string) => `${idPrefix}-${k}`

  const switchKind = (kind: GelKind) => {
    if (kind === gel.kind) return
    const fresh = newGel(kind, gel.lanes.length)
    onChange({ ...gel, kind, ladderId: fresh.ladderId, percent: fresh.percent })
  }

  const dropOnLane = (e: DragEvent, lane: GelLane, index: number) => {
    e.preventDefault()
    setOver(null)
    const sample = e.dataTransfer.getData(SAMPLE_TYPE)
    if (sample) return onChange(loadLane(gel, lane.id, sample))
    const from = e.dataTransfer.getData(LANE_TYPE)
    if (from !== '') onChange(moveLane(gel, Number(from), index))
  }

  return (
    <div className="gel-editor">
      {gelModule && <GelPlanBar module={gelModule} modules={modules} gel={gel} onChange={onChange} onChangeModule={onChangeModule} />}
      <div className="gel-controls">
        <div className="seg seg2" role="radiogroup" aria-label="Gel or blot">
          {GEL_KINDS.map((k) => (
            <button key={k.id} type="button" role="radio" aria-checked={gel.kind === k.id} aria-pressed={gel.kind === k.id} onClick={() => switchKind(k.id)}>
              {k.label}
            </button>
          ))}
        </div>
        <div className="field">
          <label htmlFor={fid('pct')}>{gel.kind === 'western' ? 'Gel %' : 'Agarose %'}</label>
          <input id={fid('pct')} className="input sm" value={gel.percent ?? ''} onChange={(e) => set({ percent: e.target.value || undefined })} />
        </div>
        <div className="field">
          <label htmlFor={fid('ladder')}>Ladder</label>
          <select id={fid('ladder')} className="input sm" value={gel.ladderId ?? ''} onChange={(e) => set({ ladderId: e.target.value || undefined })}>
            <option value="">None</option>
            {ladders
              .filter((l) => l.kind === lk)
              .map((l) => (
                <option key={l.id} value={l.id}>
                  {l.name} · {l.supplier}
                </option>
              ))}
          </select>
        </div>
        <div className="field">
          <label htmlFor={fid('n')}>Lanes</label>
          <input id={fid('n')} className="input sm num" type="number" min={1} max={30} value={gel.lanes.length} onChange={(e) => onChange(setLaneCount(gel, Number(e.target.value) || 1))} />
        </div>
      </div>
      {gel.kind === 'western' && (
        <div className="gel-controls">
          <div className="field">
            <label htmlFor={fid('pri')}>Primary antibody</label>
            <input id={fid('pri')} className="input sm" value={gel.primary ?? ''} placeholder="e.g. anti-HA 1:1000" onChange={(e) => set({ primary: e.target.value || undefined })} />
          </div>
          <div className="field">
            <label htmlFor={fid('sec')}>Secondary antibody</label>
            <input id={fid('sec')} className="input sm" value={gel.secondary ?? ''} placeholder="e.g. anti-mouse HRP 1:5000" onChange={(e) => set({ secondary: e.target.value || undefined })} />
          </div>
        </div>
      )}

      {samples.length > 0 && (
        <div className="gel-tray" aria-label="Samples to load">
          <span className="eyebrow">Drag onto a lane · or tap, then tap the lane</span>
          {samples.map((s) => (
            <button
              key={s}
              type="button"
              className={`chip-btn${armed === s ? ' on' : ''}`}
              draggable
              aria-pressed={armed === s}
              onDragStart={(e) => {
                e.dataTransfer.setData(SAMPLE_TYPE, s)
                e.dataTransfer.setData('text/plain', s)
                e.dataTransfer.effectAllowed = 'copy'
              }}
              onClick={() => setArmed(armed === s ? null : s)}
            >
              {s}
            </button>
          ))}
        </div>
      )}

      <div className="gel-body">
        <GelPicture gel={gel} />
        <ol className="lanes" aria-label="Lanes">
          {gel.lanes.map((l, i) => (
            <li
              key={l.id}
              className={`lane${over === l.id ? ' over' : ''}${armed ? ' armed' : ''}`}
              onDragOver={(e) => {
                e.preventDefault()
                setOver(l.id)
              }}
              onDragLeave={() => setOver((o) => (o === l.id ? null : o))}
              onDrop={(e) => dropOnLane(e, l, i)}
              onClick={() => {
                if (!armed) return
                onChange(loadLane(gel, l.id, armed))
                setArmed(null)
              }}
            >
              <span
                className="lane-no num"
                draggable
                title="Drag to move this lane"
                onDragStart={(e) => {
                  e.dataTransfer.setData(LANE_TYPE, String(i))
                  e.dataTransfer.setData('text/plain', `Lane ${i + 1}`)
                  e.dataTransfer.effectAllowed = 'move'
                }}
              >
                {i + 1}
              </span>
              <label className="check lane-ladder" title="This lane is the ladder">
                <input type="checkbox" checked={!!l.ladder} onChange={(e) => setLane(l.id, { ladder: e.target.checked || undefined, sample: e.target.checked ? 'Ladder' : l.sample === 'Ladder' ? '' : l.sample })} />
                <span className="sr-only">Ladder in lane {i + 1}</span>
                L
              </label>
              <input className="input sm grow" aria-label={`Lane ${i + 1} sample`} placeholder={l.ladder ? 'Ladder' : 'Sample'} value={l.sample} onChange={(e) => setLane(l.id, { sample: e.target.value })} />
              <input className="input sm lane-amt" aria-label={`Lane ${i + 1} amount`} placeholder="Amount" value={l.amount ?? ''} onChange={(e) => setLane(l.id, { amount: e.target.value || undefined })} />
              <input className="input sm lane-exp" aria-label={`Lane ${i + 1} expected size`} placeholder={lk === 'protein' ? 'kDa' : 'Size'} value={l.expected ?? ''} onChange={(e) => setLane(l.id, { expected: e.target.value || undefined })} disabled={l.ladder} />
              <button type="button" className="iconbtn" aria-label={`Remove lane ${i + 1}`} onClick={(e) => (e.stopPropagation(), set({ lanes: gel.lanes.filter((x) => x.id !== l.id) }))}>
                ×
              </button>
            </li>
          ))}
        </ol>
      </div>
      <div className="actions tight">
        <button type="button" className="btn sm" onClick={() => set({ lanes: [...gel.lanes, newLane()] })}>
          Add lane
        </button>
        {attachments.length > 0 && (
          <select className="input sm" aria-label="Gel photo" value={gel.attachmentId ?? ''} onChange={(e) => set({ attachmentId: e.target.value || undefined })} style={{ width: 'auto' }}>
            <option value="">No photo linked</option>
            {attachments.map((a) => (
              <option key={a.id} value={a.id}>
                Photo: {a.name}
              </option>
            ))}
          </select>
        )}
        <button type="button" className="linkbtn" aria-expanded={manage} onClick={() => setManage((m) => !m)}>
          {manage ? 'Close ladders' : 'Ladders…'}
        </button>
      </div>
      <input className="input sm" aria-label="Note on this gel" placeholder="Note (running conditions, exposure…)" value={gel.note ?? ''} onChange={(e) => set({ note: e.target.value || undefined })} />
      {manage && <LadderManager kind={lk} onPick={(id) => set({ ladderId: id })} />}
    </div>
  )
}

/** The ladder database: look at the built-in ones, add and remove your own. */
export function LadderManager({ kind, onPick }: { kind?: 'dna' | 'protein'; onPick?: (id: string) => void }) {
  const ladders = useLadders()
  const [name, setName] = useState('')
  const [supplier, setSupplier] = useState('')
  const [k, setK] = useState<'dna' | 'protein'>(kind ?? 'dna')
  const [bands, setBands] = useState('')
  const shown = ladders.filter((l) => !kind || l.kind === kind)
  const add = () => {
    const parsed = parseBands(bands)
    if (!name.trim() || parsed.length < 2) return
    const l: Ladder = { id: `custom-${crypto.randomUUID()}`, name: name.trim(), supplier: supplier.trim() || 'My ladder', kind: k, bands: parsed }
    saveCustomLadders([...customLadders(), l])
    onPick?.(l.id)
    setName('')
    setSupplier('')
    setBands('')
  }
  return (
    <div className="ladders">
      <ul className="ladder-list">
        {shown.map((l) => (
          <li key={l.id}>
            <span className="grow">
              <b>{l.name}</b> <span className="muted">· {l.supplier}</span>
              <br />
              <small className="muted num">{l.bands.map((b) => bandLabel(b, l.kind)).join(' · ')}</small>
            </span>
            {onPick && (
              <button type="button" className="btn sm" onClick={() => onPick(l.id)}>
                Use
              </button>
            )}
            {!l.builtin && (
              <button type="button" className="iconbtn" aria-label={`Delete ${l.name}`} onClick={() => confirm(`Delete the ladder “${l.name}”?`) && saveCustomLadders(customLadders().filter((x) => x.id !== l.id))}>
                ×
              </button>
            )}
          </li>
        ))}
      </ul>
      <div className="eyebrow">Add your own ladder</div>
      <div className="gel-controls">
        <input className="input sm" aria-label="Ladder name" placeholder="Name" value={name} onChange={(e) => setName(e.target.value)} />
        <input className="input sm" aria-label="Supplier" placeholder="Supplier / cat. no." value={supplier} onChange={(e) => setSupplier(e.target.value)} />
        {!kind && (
          <select className="input sm" aria-label="Kind of ladder" value={k} onChange={(e) => setK(e.target.value as 'dna' | 'protein')}>
            <option value="dna">DNA (bp)</option>
            <option value="protein">Protein (kDa)</option>
          </select>
        )}
      </div>
      <input className="input sm" aria-label="Band sizes" placeholder={k === 'protein' ? 'Band sizes in kDa: 250, 150, 100, 75…' : 'Band sizes: 10k, 8k, 6k, 5000, 1500…'} value={bands} onChange={(e) => setBands(e.target.value)} />
      <div className="actions tight">
        <button type="button" className="btn sm primary" disabled={!name.trim() || parseBands(bands).length < 2} onClick={add}>
          Add ladder
        </button>
        <span className="hint">Built-in sizes are from the suppliers’ datasheets; check yours against the lot.</span>
      </div>
    </div>
  )
}

export { ladderById }
