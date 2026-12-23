import { useMemo, useRef, useState, type DragEvent } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import {
  BLOCK_GROUPS,
  BLOCK_INFO,
  blockInfo,
  blockSummary,
  blockVersion,
  blocksOf,
  insertBlock,
  moveBlock,
  newBlock,
  VERDICTS,
  VERDICT_WORD,
  withBlocks,
  type BlockType,
  type Verdict,
  type XBlock,
} from '../domain/experimentBuild'
import { stepGroups } from '../domain/modules'
import { armDescription } from '../domain/conditions'
import { experimentRow, type Experiment } from '../domain/projects'
import { isOpen } from '../domain/runs'
import { formatMinutes, stepCost } from '../domain/schedule'
import type { ProtocolVersion, Template } from '../domain/protocols'
import { useAction } from '../lib/useAction'
import { startRun } from '../runs/startRun'
import { useRuns } from '../runs/useRuns'
import { useOther, useStorage } from '../storage/StorageProvider'
import { ProtocolPicker } from './ProtocolPicker'
import { ProtocolReader } from '../protocols/ProtocolPages'

// The experiment editor (V2.18.0) and the results elements that live in it
// (V2.19.0). It is the protocol builder's shape — a palette on the left, the
// thing you are building in the middle, drag to reorder — with the blocks an
// experiment needs rather than the ones a protocol needs.
//
// Everything is saved the moment it changes, because an experiment is edited
// a line at a time between other work, not written in one sitting.

const DND = 'application/x-axolotl-xblock'
type Drag = { kind: 'new'; type: BlockType } | { kind: 'move'; index: number }

/** A field that saves when you leave it, not on every key press. */
function Blur({
  value,
  onCommit,
  multiline,
  ...rest
}: {
  value: string
  onCommit: (v: string) => void
  multiline?: boolean
  id?: string
  className?: string
  placeholder?: string
  'aria-label'?: string
  inputMode?: 'decimal' | 'numeric'
}) {
  const [draft, setDraft] = useState(value)
  const [focused, setFocused] = useState(false)
  const common = {
    className: 'input',
    ...rest,
    value: focused ? draft : value,
    onFocus: () => {
      setDraft(value)
      setFocused(true)
    },
    onBlur: () => {
      setFocused(false)
      if (draft !== value) onCommit(draft)
    },
  }
  return multiline ? (
    <textarea {...common} rows={4} onChange={(e) => setDraft(e.target.value)} />
  ) : (
    <input {...common} onChange={(e) => setDraft(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()} />
  )
}

export function ExperimentBuilder({ x, templates, canAuthor }: { x: Experiment; templates: Template[]; canAuthor: boolean }) {
  const { storage } = useStorage()
  const navigate = useNavigate()
  const { busy, error, run } = useAction()
  const runs = useRuns().filter((r) => r.run.experiment_ref === x.id)
  const blocks = useMemo(() => blocksOf(x), [x])
  const [open, setOpen] = useState<Set<string>>(new Set())
  const [picking, setPicking] = useState<{ replace: string | null } | null>(null)
  const [drag, setDrag] = useState<Drag | null>(null)
  const [dropAt, setDropAt] = useState<number | null>(null)

  // Two edits in quick succession — a field leaving focus as a block is
  // added — must not race. Saves run one after another, and each one builds
  // its list from what the one before it wrote, so nothing is overwritten.
  const latest = useRef(blocks)
  const chain = useRef<Promise<unknown>>(Promise.resolve())
  const pending = useRef(0)
  if (!pending.current) latest.current = blocks

  const save = (make: (cur: XBlock[]) => XBlock[]) => {
    pending.current += 1
    const next = chain.current.then(() =>
      run(async () => {
        const list = make(latest.current)
        latest.current = list
        await storage.save('experiments', experimentRow({ ...x, ...withBlocks(x, list) }))
      }).finally(() => {
        pending.current -= 1
      }),
    )
    chain.current = next.catch(() => {})
    return next
  }
  const edit = (id: string, patch: Partial<XBlock>) => void save((cur) => cur.map((b) => (b.id === id ? { ...b, ...patch } : b)))
  const drop = (id: string) => void save((cur) => cur.filter((b) => b.id !== id))
  const add = (type: BlockType, at?: number) => {
    const b = newBlock(type)
    void save((cur) => insertBlock(cur, b, at ?? cur.length)).then(() => {
      setOpen((s) => new Set(s).add(b.id))
      if (type === 'protocol') setPicking({ replace: b.id })
    })
  }
  const toggle = (id: string) =>
    setOpen((s) => {
      const next = new Set(s)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })

  const onDrop = (e: DragEvent, at: number) => {
    e.preventDefault()
    const d = drag
    setDrag(null)
    setDropAt(null)
    if (!d) return
    if (d.kind === 'new') add(d.type, at)
    else void save((cur) => moveBlock(cur, d.index, at > d.index ? at - 1 : at))
  }

  // The arms the protocols define, so a reading can be written per arm
  // (V2.19.0) instead of once for the whole experiment.
  const arms = useMemo(() => {
    const out: string[] = []
    for (const b of blocks.filter((b) => b.type === 'protocol' && b.templateId)) {
      const t = templates.find((x) => x.templateId === b.templateId)
      const v = t ? blockVersion(b, t.versions, t.runnable, t.latest) : undefined
      for (const m of v?.modules ?? []) if (m.type === 'conditions') for (const a of m.set.arms) out.push(a.name || armDescription(m.set, a))
    }
    return out.filter((a, i) => out.indexOf(a) === i)
  }, [blocks, templates])

  const nameOf = (id: string) => templates.find((t) => t.templateId === id)?.latest.name ?? 'A protocol that is no longer on this device'
  const taken = blocks.filter((b) => b.type === 'protocol' && b.templateId).map((b) => b.templateId!)
  // A run started from a protocol since taken off the list is still part of
  // what happened, so it stays on the page under the cards.
  const orphans = runs.filter((r) => !taken.some((id) => templates.find((t) => t.templateId === id)?.versions.some((v) => v.id === r.run.protocol_version_id)))

  return (
    <section className="section xb" aria-labelledby="s-build">
      <div className="row-between">
        <h2 className="h2" id="s-build">
          The experiment
        </h2>
        {taken.length > 1 && canAuthor ? (
          <div className="seg seg-inline" role="radiogroup" aria-label="How the protocols are run">
            {(['sequence', 'parallel'] as const).map((l) => (
              <button
                key={l}
                type="button"
                role="radio"
                aria-checked={(x.settings.layout ?? 'sequence') === l}
                aria-pressed={(x.settings.layout ?? 'sequence') === l}
                disabled={busy}
                onClick={() => void run(() => storage.save('experiments', experimentRow({ ...x, settings: { ...x.settings, layout: l } })))}
              >
                {l === 'sequence' ? 'One after another' : 'In parallel'}
              </button>
            ))}
          </div>
        ) : (
          canAuthor && <span className="muted small">Drag from the left, or drag a card to reorder.</span>
        )}
      </div>
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      <div className="xb-cols">
        {canAuthor && (
          <nav className="xb-palette" aria-label="Blocks you can add">
            {BLOCK_GROUPS.map((g) => (
              <div key={g.id}>
                <h3 className="h4">{g.label}</h3>
                {BLOCK_INFO.filter((b) => b.group === g.id).map((b) => (
                  <button
                    key={b.type}
                    className="xb-chip"
                    draggable
                    onDragStart={(e) => {
                      setDrag({ kind: 'new', type: b.type })
                      e.dataTransfer.setData(DND, b.type)
                      e.dataTransfer.effectAllowed = 'copy'
                    }}
                    onDragEnd={() => {
                      setDrag(null)
                      setDropAt(null)
                    }}
                    onClick={() => add(b.type)}
                  >
                    <b>{b.label}</b>
                    <span className="muted small">{b.hint}</span>
                  </button>
                ))}
              </div>
            ))}
          </nav>
        )}
        <div className="xb-canvas">
          {!blocks.length && <p className="muted">Nothing in the experiment yet. Start with an aim, or pick the protocol it runs.</p>}
          <ol className="xb-list">
            {blocks.map((b, i) => {
              const info = blockInfo(b.type)
              const shown = open.has(b.id)
              return (
                <li
                  key={b.id}
                  className={`xb-card ${b.type}${dropAt === i ? ' dropping' : ''}`}
                  onDragOver={(e) => {
                    if (!drag) return
                    e.preventDefault()
                    setDropAt(i)
                  }}
                  onDrop={(e) => onDrop(e, i)}
                >
                  <div className="xb-head">
                    {canAuthor && (
                      <span
                        className="xb-grip"
                        draggable
                        aria-hidden="true"
                        onDragStart={(e) => {
                          setDrag({ kind: 'move', index: i })
                          e.dataTransfer.setData(DND, 'move')
                          e.dataTransfer.effectAllowed = 'move'
                        }}
                        onDragEnd={() => {
                          setDrag(null)
                          setDropAt(null)
                        }}
                      >
                        ⠿
                      </span>
                    )}
                    <button className="xb-title" aria-expanded={shown} onClick={() => toggle(b.id)}>
                      <span className="xb-kind">{info.label}</span>
                      <span className="grow">{blockSummary(b, nameOf)}</span>
                    </button>
                    {canAuthor && (
                      <>
                        <button className="iconbtn sm" aria-label={`Move ${info.label} up`} disabled={busy || i === 0} onClick={() => void save((cur) => moveBlock(cur, i, i - 1))}>
                          ↑
                        </button>
                        <button className="iconbtn sm" aria-label={`Move ${info.label} down`} disabled={busy || i === blocks.length - 1} onClick={() => void save((cur) => moveBlock(cur, i, i + 1))}>
                          ↓
                        </button>
                        <button className="iconbtn sm" aria-label={`Remove ${info.label}`} disabled={busy} onClick={() => drop(b.id)}>
                          ×
                        </button>
                      </>
                    )}
                  </div>
                  {b.type === 'protocol' ? (
                    <ProtocolCard
                      block={b}
                      templates={templates}
                      runs={runs}
                      canAuthor={canAuthor}
                      busy={busy}
                      onChange={() => setPicking({ replace: b.id })}
                      onVersion={(versionId) => edit(b.id, { versionId })}
                      onStart={(_t, version) =>
                        void run(async () => {
                          const r = await startRun(storage, version, x, canAuthor)
                          navigate(`/runs/${r.id}`)
                        })
                      }
                    />
                  ) : (
                    shown && <BlockBody block={b} arms={arms} canAuthor={canAuthor} onChange={(patch) => edit(b.id, patch)} />
                  )}
                </li>
              )
            })}
          </ol>
          {canAuthor && (
            <div
              className={`xb-tail${dropAt === blocks.length ? ' dropping' : ''}`}
              onDragOver={(e) => {
                if (!drag) return
                e.preventDefault()
                setDropAt(blocks.length)
              }}
              onDrop={(e) => onDrop(e, blocks.length)}
            >
              <label className="sr-only" htmlFor="xb-add">
                Add to the experiment
              </label>
              <select
                id="xb-add"
                className="input sm"
                value=""
                onChange={(e) => {
                  if (e.target.value) add(e.target.value as BlockType)
                }}
              >
                <option value="">+ Add to the experiment…</option>
                {BLOCK_GROUPS.map((g) => (
                  <optgroup key={g.id} label={g.label}>
                    {BLOCK_INFO.filter((b) => b.group === g.id).map((b) => (
                      <option key={b.type} value={b.type}>
                        {b.label}
                      </option>
                    ))}
                  </optgroup>
                ))}
              </select>
            </div>
          )}
        </div>
      </div>
      {orphans.map(({ run: r, state }) => (
        <Link className="row link" key={r.id} to={`/runs/${r.id}`}>
          <span className="grow">
            Run {new Date(r.started_at).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })} · {String(r.protocol_snapshot.name ?? 'protocol')} v
            {String(r.protocol_snapshot.version_no)}
          </span>
          <span className="muted num">{state.done.size} done</span>
          <span className={`tag ${isOpen(r) ? 'live' : r.status === 'finished' ? 'ok' : 'warn'}`}>{r.status}</span>
        </Link>
      ))}
      {taken.length > 1 && (
        <p className="hint">
          {(x.settings.layout ?? 'sequence') === 'sequence'
            ? 'Each protocol starts when the one above it ends. Reorder with the arrows or by dragging a card.'
            : 'All protocols start together on the planned day.'}
        </p>
      )}
      {picking && (
        <ProtocolPicker
          templates={templates}
          taken={taken}
          onClose={() => setPicking(null)}
          onPick={(templateId) => {
            const id = picking.replace
            setPicking(null)
            if (id) edit(id, { templateId })
            else void save((cur) => [...cur, newBlock('protocol', { templateId })])
          }}
        />
      )}
    </section>
  )
}

function ProtocolCard({
  block,
  templates,
  runs,
  canAuthor,
  busy,
  onChange,
  onVersion,
  onStart,
}: {
  block: XBlock
  templates: Template[]
  runs: ReturnType<typeof useRuns>
  canAuthor: boolean
  busy: boolean
  onChange: () => void
  onVersion: (id: string | undefined) => void
  onStart: (t: Template, v: ProtocolVersion) => void
}) {
  const [showSteps, setShowSteps] = useState(false)
  const other = useOther()
  const t = templates.find((x) => x.templateId === block.templateId)
  if (!t)
    return (
      <div className="xb-body">
        {canAuthor ? (
          <button className="btn" onClick={onChange} disabled={busy}>
            {block.templateId ? 'Pick another protocol' : 'Pick a protocol'}
          </button>
        ) : (
          <p className="muted">No protocol picked.</p>
        )}
      </div>
    )
  // Which version this experiment runs: the one it was planned around, not
  // whatever is newest (V2.25.0).
  const v = blockVersion(block, t.versions, t.runnable, t.latest)
  const lockedVersions = t.versions.filter((ver) => ver.locked)
  const steps = stepGroups(v.modules).length
  const cost = stepCost(v.modules)
  const minutes = Math.round(cost.active + cost.timer + cost.wait)
  const mine = runs.filter((r) => t.versions.some((ver) => ver.id === r.run.protocol_version_id))
  return (
    <div className="xb-body">
      <div className="row">
        <span className="grow muted small">
          {steps} step{steps === 1 ? '' : 's'}
          {minutes ? ` · ${formatMinutes(minutes)}` : ''}
          {t.archived ? ' · archived' : ''}
        </span>
        {lockedVersions.length > 1 && canAuthor ? (
          <label className="field inline sm">
            <span className="muted small">Version</span>
            <select
              className="input sm"
              aria-label={`Which version of ${t.latest.name} to run`}
              value={v.id}
              onChange={(e) => onVersion(e.target.value === (t.runnable?.id ?? '') ? undefined : e.target.value)}
              disabled={busy}
            >
              {lockedVersions.map((ver) => (
                <option key={ver.id} value={ver.id}>
                  v{ver.version_no}
                  {ver.id === t.runnable?.id ? ' · newest' : ''}
                </option>
              ))}
            </select>
          </label>
        ) : (
          <span className="muted small">v{v.version_no}</span>
        )}
        <button className="linkbtn" onClick={() => setShowSteps((o) => !o)} aria-expanded={showSteps}>
          {showSteps ? 'Hide the steps' : 'Show the steps'}
        </button>
        <Link className="linkbtn" to={`/protocols/${t.templateId}`}>
          Open
        </Link>
        {canAuthor && (
          <button className="linkbtn" onClick={onChange} disabled={busy}>
            Change
          </button>
        )}
        {other ? null : v.locked ? (
          <button className="btn sm primary" disabled={busy} onClick={() => onStart(t, v)}>
            Start run
          </button>
        ) : (
          <span className="tag warn">Not locked yet</span>
        )}
      </div>
      {/* The protocol as it will be run, inside the experiment: the volumes,
          the cycling and the lane plan, not only a step count (V2.25.0). */}
      {showSteps && (
        <div className="xb-steps">
          <ProtocolReader v={v} ctx="plan" timeline={false} />
        </div>
      )}
      {mine.map(({ run: r, state }) => (
        <Link className="row link sub" key={r.id} to={`/runs/${r.id}`}>
          <span className="grow">
            Run {new Date(r.started_at).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })} · v{String(r.protocol_snapshot.version_no)}
          </span>
          <span className="muted num">{state.done.size} done</span>
          <span className={`tag ${isOpen(r) ? 'live' : r.status === 'finished' ? 'ok' : 'warn'}`}>{r.status}</span>
        </Link>
      ))}
    </div>
  )
}

/** The inside of a block. One small form each; results elements are V2.19.0. */
function BlockBody({ block: b, arms, canAuthor, onChange }: { block: XBlock; arms: string[]; canAuthor: boolean; onChange: (patch: Partial<XBlock>) => void }) {
  if (!canAuthor) return <div className="xb-body">{readOnly(b)}</div>
  switch (b.type) {
    case 'aim':
    case 'background':
    case 'deviation':
    case 'imaging':
      return (
        <div className="xb-body">
          <Blur
            multiline
            aria-label={blockInfo(b.type).label}
            value={b.text ?? ''}
            placeholder={b.type === 'imaging' ? 'Microscope, settings, and what you saw' : blockInfo(b.type).hint}
            onCommit={(text) => onChange({ text })}
          />
        </div>
      )
    case 'reading':
    case 'count':
      // With conditions, one row per arm; without them, one number.
      if (arms.length)
        return (
          <div className="xb-body">
            <div className="row-fields">
              <div className="field grow">
                <label htmlFor={`b-${b.id}-l`}>What was measured</label>
                <Blur id={`b-${b.id}-l`} value={b.label ?? ''} placeholder={b.type === 'count' ? 'Parasitaemia' : 'OD600'} onCommit={(label) => onChange({ label })} />
              </div>
              <div className="field">
                <label htmlFor={`b-${b.id}-u`}>Unit</label>
                <Blur id={`b-${b.id}-u`} value={b.unit ?? ''} placeholder={b.type === 'count' ? '%' : 'ng/µL'} onCommit={(unit) => onChange({ unit })} />
              </div>
            </div>
            <ul className="xb-arms">
              {arms.map((arm) => (
                <li key={arm}>
                  <span className="grow">{arm}</span>
                  <Blur
                    aria-label={`${arm} value`}
                    inputMode="decimal"
                    value={b.perArm?.[arm] ?? ''}
                    onCommit={(v) => onChange({ perArm: { ...(b.perArm ?? {}), [arm]: v } })}
                  />
                </li>
              ))}
            </ul>
          </div>
        )
      return (
        <div className="xb-body row-fields">
          <div className="field grow">
            <label htmlFor={`b-${b.id}-l`}>What was measured</label>
            <Blur id={`b-${b.id}-l`} value={b.label ?? ''} placeholder={b.type === 'count' ? 'Parasitaemia' : 'OD600'} onCommit={(label) => onChange({ label })} />
          </div>
          <div className="field">
            <label htmlFor={`b-${b.id}-v`}>Value</label>
            <Blur id={`b-${b.id}-v`} inputMode="decimal" value={b.value ?? ''} onCommit={(value) => onChange({ value })} />
          </div>
          <div className="field">
            <label htmlFor={`b-${b.id}-u`}>Unit</label>
            <Blur id={`b-${b.id}-u`} value={b.unit ?? ''} placeholder={b.type === 'count' ? '%' : 'ng/µL'} onCommit={(unit) => onChange({ unit })} />
          </div>
        </div>
      )
    case 'gel':
      return (
        <div className="xb-body">
          <ol className="xb-lanes">
            {(b.lanes ?? []).map((lane, i) => (
              <li key={i}>
                <span className="num">{i + 1}</span>
                <Blur
                  aria-label={`Lane ${i + 1}`}
                  value={lane}
                  placeholder={i === 0 ? 'Ladder' : 'What this lane shows'}
                  onCommit={(v) => onChange({ lanes: (b.lanes ?? []).map((l, j) => (j === i ? v : l)) })}
                />
                <button className="iconbtn sm" aria-label={`Remove lane ${i + 1}`} onClick={() => onChange({ lanes: (b.lanes ?? []).filter((_, j) => j !== i) })}>
                  ×
                </button>
              </li>
            ))}
          </ol>
          <button className="btn sm" onClick={() => onChange({ lanes: [...(b.lanes ?? []), ''] })}>
            Add a lane
          </button>
        </div>
      )
    case 'table':
      return <TableBody block={b} onChange={onChange} />
    case 'verdict':
      return (
        <div className="xb-body">
          <div className="seg seg-inline" role="radiogroup" aria-label="Verdict">
            {VERDICTS.map((v) => (
              <button key={v} type="button" role="radio" aria-checked={b.verdict === v} aria-pressed={b.verdict === v} onClick={() => onChange({ verdict: v as Verdict })}>
                {VERDICT_WORD[v]}
              </button>
            ))}
          </div>
          <Blur multiline aria-label="Why" value={b.text ?? ''} placeholder="Why, in one or two lines" onCommit={(text) => onChange({ text })} />
        </div>
      )
    default:
      return null
  }
}

function TableBody({ block: b, onChange }: { block: XBlock; onChange: (patch: Partial<XBlock>) => void }) {
  const columns = b.columns ?? []
  const rows = b.rows ?? []
  const setCell = (r: number, c: number, v: string) => onChange({ rows: rows.map((row, i) => (i === r ? row.map((cell, j) => (j === c ? v : cell)) : row)) })
  return (
    <div className="xb-body">
      <table className="table">
        <thead>
          <tr>
            {columns.map((col, c) => (
              <th key={c}>
                <Blur aria-label={`Column ${c + 1}`} className="input sm" value={col} placeholder={`Column ${c + 1}`} onCommit={(v) => onChange({ columns: columns.map((x, j) => (j === c ? v : x)) })} />
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row, r) => (
            <tr key={r}>
              {columns.map((_, c) => (
                <td key={c}>
                  <Blur aria-label={`Row ${r + 1} column ${c + 1}`} className="input sm" value={row[c] ?? ''} onCommit={(v) => setCell(r, c, v)} />
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
      <div className="actions">
        <button className="btn sm" onClick={() => onChange({ rows: [...rows, columns.map(() => '')] })}>
          Add a row
        </button>
        <button className="btn sm" onClick={() => onChange({ columns: [...columns, ''], rows: rows.map((r) => [...r, '']) })}>
          Add a column
        </button>
      </div>
    </div>
  )
}

function readOnly(b: XBlock) {
  if (b.type === 'table')
    return (
      <table className="table">
        <thead>
          <tr>{(b.columns ?? []).map((c, i) => <th key={i}>{c}</th>)}</tr>
        </thead>
        <tbody>
          {(b.rows ?? []).map((row, i) => (
            <tr key={i}>{row.map((cell, j) => <td key={j}>{cell}</td>)}</tr>
          ))}
        </tbody>
      </table>
    )
  if (b.type === 'gel')
    return (
      <ol className="xb-lanes read">
        {(b.lanes ?? []).map((l, i) => (
          <li key={i}>
            <span className="num">{i + 1}</span> {l}
          </li>
        ))}
      </ol>
    )
  return <p className="pre">{b.text || blockSummary(b)}</p>
}
