import { useMemo, useState } from 'react'
import { today } from '../domain/calendar'
import { mouseEventRow, mouseRow, newMouseEvent, showMouse, type Mouse } from '../domain/mice'
import {
  bleedDue,
  bleedEveryOf,
  countTrack,
  counts,
  discardCsv,
  discardRow,
  discardsOf,
  endpointState,
  newDiscard,
  newReading,
  projectedCount,
  readingRow,
  readingsCsv,
  readingsOf,
  reuseState,
  type MouseDiscard,
  type MouseReading,
} from '../domain/miceWatch'
import { GrowthChart } from '../cultures/GrowthChart'
import { useMouseRules } from '../lib/mouseStore'
import { useAction } from '../lib/useAction'
import { useCanWrite, useStorage } from '../storage/StorageProvider'
import type { Row } from '../storage/kinds'
import { useMouseDiscards, useMouseReadings } from './useMice'

// What a mouse on a study needs (V2.M2.0): its counts and the chart, the next
// tail bleed, how it stands against the endpoint, and the discard log.
//
// Nothing here can be edited once written. A count that was wrong is
// corrected by adding the right one, and a discard line by adding a line that
// says which one it corrects, because this is the record the facility may be
// asked for.

const row = (x: object) => x as Row
const pc = (x: number) => `${x >= 10 ? x.toFixed(1) : x.toFixed(2)} %`
const stamp = (at: string) => new Date(at).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })
const niceDay = (d: string) => new Date(`${d}T12:00:00`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })

function download(text: string, name: string) {
  const url = URL.createObjectURL(new Blob([text], { type: 'text/csv;charset=utf-8' }))
  const a = document.createElement('a')
  a.href = url
  a.download = name
  a.click()
  setTimeout(() => URL.revokeObjectURL(url), 4000)
}

/** The parasitaemia panel: the chart, where it is now, the endpoint, and a way to add a count. */
export function MouseCounts({ mouse }: { mouse: Mouse }) {
  const readings = useMouseReadings()
  const rules = useMouseRules()
  const mine = useMemo(() => readingsOf(readings, mouse.id), [readings, mouse.id])
  const { canWrite } = useCanWrite('mouse_readings')
  const now = new Date()
  const end = endpointState(mouse, mine, rules, now)
  const projection = projectedCount(mine, now)
  const track = countTrack(mine, now, end.endpoint)
  const list = counts(mine)

  return (
    <section className="ov-region">
      <div className="ov-head">
        <h2 className="h3">Parasitaemia</h2>
        {list.length > 0 && (
          <button className="linkbtn" onClick={() => download(readingsCsv(mine), `${showMouse(mouse.number)}-readings.csv`)}>
            CSV
          </button>
        )}
      </div>
      {end.state === 'over' && (
        <p className="callout warn" role="alert">
          {showMouse(mouse.number)} is at {pc(end.value ?? 0)}
          {end.estimated ? ' by the estimate' : ''}, at or above the endpoint of {end.endpoint} %. It should come off the study soon.
        </p>
      )}
      {end.state === 'near' && end.reachesAt && (
        <p className="callout">
          At this rate it reaches the endpoint of {end.endpoint} % around {stamp(end.reachesAt)}.
        </p>
      )}
      {!list.length ? (
        <p className="muted">No counts yet.</p>
      ) : (
        <>
          {projection && (
            <p className="big-line">
              <span className="num big-num">{pc(projection.value)}</span>{' '}
              <span className="muted">
                {projection.estimated ? `estimated now, from ${pc(list[list.length - 1].parasitaemia!)} ${Math.round(projection.hours)} h ago` : `counted ${stamp(projection.from)}`}
              </span>
            </p>
          )}
          {track.length > 1 && <GrowthChart track={track} max={end.endpoint} maxLabel="Endpoint" now={now} />}
          <ul className="hist">
            {[...list].reverse().map((r) => (
              <li key={r.id}>
                <span className="num">{stamp(r.at)}</span>
                <span>
                  {pc(r.parasitaemia!)}
                  {r.stage ? ` · ${r.stage}` : ''}
                  {r.volume_ul !== null ? ` · ${r.volume_ul} µL taken` : ''}
                  {r.note ? ` · ${r.note}` : ''}
                </span>
              </li>
            ))}
          </ul>
        </>
      )}
      {canWrite && <AddCount mouse={mouse} />}
    </section>
  )
}

function AddCount({ mouse }: { mouse: Mouse }) {
  const { storage } = useStorage()
  const { busy, error, run } = useAction()
  const [value, setValue] = useState('')
  const [stage, setStage] = useState('')
  const [volume, setVolume] = useState('')
  const [note, setNote] = useState('')
  const num = Number(value)
  const ok = value !== '' && Number.isFinite(num) && num >= 0 && num <= 100
  return (
    <div className="stack-s" style={{ marginTop: 10 }}>
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      <div className="actions tight wrap">
        <label className="field tight">
          <span className="eyebrow">Count %</span>
          <input className="input sm num" id="count-pc" type="number" min={0} max={100} step="any" value={value} onChange={(e) => setValue(e.target.value)} />
        </label>
        <label className="field tight">
          <span className="eyebrow">Stage</span>
          <input className="input sm" id="count-stage" value={stage} onChange={(e) => setStage(e.target.value)} placeholder="rings" />
        </label>
        <label className="field tight">
          <span className="eyebrow">
            Blood for the smear <span className="unit">µL</span>
          </span>
          <input className="input sm num" id="count-ul" type="number" min={0} max={1000} step="any" value={volume} onChange={(e) => setVolume(e.target.value)} />
        </label>
        <label className="field tight grow">
          <span className="eyebrow">Note</span>
          <input className="input sm" id="count-note" value={note} onChange={(e) => setNote(e.target.value)} />
        </label>
        <button
          className="btn primary"
          disabled={busy || !ok}
          onClick={() =>
            void run(async () => {
              await storage.save(
                'mouse_readings',
                row(
                  readingRow(
                    newReading(mouse.id, 'parasitaemia', {
                      parasitaemia: num,
                      stage: stage.trim() || null,
                      volume_ul: volume === '' ? null : Number(volume),
                      note: note.trim() || null,
                      experiment_ref: mouse.experiment_ref,
                    }),
                  ),
                ),
              )
              setValue('')
              setStage('')
              setVolume('')
              setNote('')
            })
          }
        >
          Add count
        </button>
      </div>
      <p className="hint">A count is never changed. One that was wrong is put right by adding the right one.</p>
    </div>
  )
}

/** The tail bleeds: when the next one is due, and a button to record one. */
export function MouseBleeds({ mouse }: { mouse: Mouse }) {
  const readings = useMouseReadings()
  const rules = useMouseRules()
  const { storage } = useStorage()
  const { canWrite } = useCanWrite('mouse_readings')
  const { busy, error, run } = useAction()
  const [volume, setVolume] = useState('')
  const mine = useMemo(() => readingsOf(readings, mouse.id), [readings, mouse.id])
  const due = bleedDue(mouse, readings, rules, today())
  const reuse = reuseState(mouse, readings, rules, today())
  const taken = mine.filter((r) => r.kind === 'bleed')
  if (!due && !taken.length && reuse.state === 'not-waiting') return null
  return (
    <section className="ov-region">
      <div className="ov-head">
        <h2 className="h3">Tail bleeds</h2>
        <span className="muted small">every {bleedEveryOf(mouse, rules)} days</span>
      </div>
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      {due && (
        <p className={due.overdueDays > 0 ? 'callout warn' : 'callout'}>
          {due.overdueDays > 0
            ? `Next bleed was due ${niceDay(due.day)}, ${due.overdueDays} day${due.overdueDays === 1 ? '' : 's'} ago.`
            : `Next bleed due ${niceDay(due.day)}${due.from === 'infection' ? ', counted from the day it was infected' : ''}.`}
        </p>
      )}
      {reuse.state === 'waiting' && reuse.readyOn && (
        <p className="muted">
          No positive count since it was infected. It can be used again from {niceDay(reuse.readyOn)}, {rules.reuseWeeks} weeks on.
        </p>
      )}
      {reuse.state === 'reusable' && <p className="callout">Not positive for {rules.reuseWeeks} weeks since it was infected, so it can be used again.</p>}
      {reuse.state === 'positive' && reuse.lastPositive && <p className="muted">Positive on {niceDay(reuse.lastPositive)}, so it stays on the study.</p>}
      {taken.length > 0 && (
        <ul className="hist">
          {[...taken].reverse().map((r) => (
            <li key={r.id}>
              <span className="num">{stamp(r.at)}</span>
              <span>
                {r.volume_ul !== null ? `${r.volume_ul} µL` : 'bled'}
                {r.note ? ` · ${r.note}` : ''}
              </span>
            </li>
          ))}
        </ul>
      )}
      {canWrite && (
        <div className="actions tight" style={{ marginTop: 10 }}>
          <label className="field tight">
            <span className="eyebrow">
              Blood taken <span className="unit">µL</span>
            </span>
            <input className="input sm num" id="bleed-ul" type="number" min={0} max={1000} step="any" value={volume} onChange={(e) => setVolume(e.target.value)} />
          </label>
          <button
            className="btn"
            disabled={busy}
            onClick={() =>
              void run(async () => {
                await storage.save(
                  'mouse_readings',
                  row(readingRow(newReading(mouse.id, 'bleed', { volume_ul: volume === '' ? null : Number(volume), experiment_ref: mouse.experiment_ref }))),
                )
                setVolume('')
              })
            }
          >
            Record a bleed
          </button>
        </div>
      )}
    </section>
  )
}

/**
 * The discard log. Writing a line also takes the mouse off the list, because
 * an animal that has been discarded is no longer in the colony.
 */
export function MouseDiscardLog({ mouse }: { mouse: Mouse }) {
  const discards = useMouseDiscards()
  const { canWrite } = useCanWrite('mouse_discards')
  const [adding, setAdding] = useState(false)
  const [corrects, setCorrects] = useState<MouseDiscard | null>(null)
  const mine = useMemo(() => discardsOf(discards, mouse.id), [discards, mouse.id])

  return (
    <section className="ov-region">
      <div className="ov-head">
        <h2 className="h3">Discard log</h2>
        {mine.length > 0 && (
          <button className="linkbtn" onClick={() => download(discardCsv(mine, () => mouse.number), `${showMouse(mouse.number)}-discard-log.csv`)}>
            CSV
          </button>
        )}
      </div>
      {!mine.length ? (
        <p className="muted">Nothing recorded. This mouse is still in the colony.</p>
      ) : (
        <ul className="plain stack-s">
          {mine.map((d) => {
            const fixes = mine.find((x) => x.id === d.corrects)
            const fixedBy = mine.find((x) => x.corrects === d.id)
            return (
              <li className={`discard-line${fixedBy ? ' corrected' : ''}`} key={d.id}>
                <div className="row">
                  <span className="num">{niceDay(d.happened_on)}</span>
                  <span className="strong grow">{d.reason}</span>
                  {fixes && <span className="tag">correction</span>}
                  {fixedBy && <span className="tag warn">corrected below</span>}
                </div>
                <div className="muted small">
                  {[
                    `Method: ${d.method}`,
                    d.carried_out_by ? `By ${d.carried_out_by}` : '',
                    d.approval_ref ? `Approval ${d.approval_ref}` : '',
                    d.witness ? `Witness ${d.witness}` : '',
                    d.carcass ? `Carcass: ${d.carcass}` : '',
                    `Written ${stamp(d.at)}`,
                  ]
                    .filter(Boolean)
                    .join(' · ')}
                </div>
                {d.notes && <div className="muted small">{d.notes}</div>}
                {canWrite && !fixedBy && (
                  <button
                    className="linkbtn"
                    onClick={() => {
                      setCorrects(d)
                      setAdding(true)
                    }}
                  >
                    Add a correction
                  </button>
                )}
              </li>
            )
          })}
        </ul>
      )}
      {canWrite && !adding && (
        <button
          className="btn"
          style={{ marginTop: 10 }}
          onClick={() => {
            setCorrects(null)
            setAdding(true)
          }}
        >
          {mine.length ? 'Add a line' : 'Record the discard'}
        </button>
      )}
      {adding && (
        <DiscardForm
          mouse={mouse}
          corrects={corrects}
          onDone={() => {
            setAdding(false)
            setCorrects(null)
          }}
        />
      )}
    </section>
  )
}

function DiscardForm({ mouse, corrects, onDone }: { mouse: Mouse; corrects: MouseDiscard | null; onDone: () => void }) {
  const { storage } = useStorage()
  const { busy, error, run } = useAction()
  const [d, setD] = useState<MouseDiscard>(() =>
    newDiscard(mouse.id, {
      corrects: corrects?.id ?? null,
      happened_on: corrects?.happened_on ?? today(),
      reason: corrects?.reason ?? '',
      method: corrects?.method ?? '',
      carried_out_by: corrects?.carried_out_by ?? null,
      approval_ref: corrects?.approval_ref ?? null,
      witness: corrects?.witness ?? null,
      carcass: corrects?.carcass ?? null,
    }),
  )
  const set = (patch: Partial<MouseDiscard>) => setD((x) => ({ ...x, ...patch }))
  const ok = d.reason.trim() && d.method.trim()
  // Reason and method are the two the record cannot do without, so they stay
  // text even when the field is cleared; the rest fall back to nothing.
  const text = (label: string, key: 'reason' | 'method' | 'carried_out_by' | 'approval_ref' | 'witness' | 'carcass' | 'notes', hint?: string) => (
    <div className="field">
      <label htmlFor={`dis-${key}`}>{label}</label>
      <input
        id={`dis-${key}`}
        className="input sm"
        value={d[key] ?? ''}
        onChange={(e) => set({ [key]: key === 'reason' || key === 'method' ? e.target.value : e.target.value || null } as Partial<MouseDiscard>)}
      />
      {hint && <p className="hint">{hint}</p>}
    </div>
  )
  return (
    <div className="panel-box stack-s" style={{ marginTop: 10 }}>
      <h3 className="h4">{corrects ? 'Correction' : 'Discard'}</h3>
      {corrects && <p className="hint">The line of {niceDay(corrects.happened_on)} stays as it is. This one is added under it and says what is right.</p>}
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      <div className="field">
        <label htmlFor="dis-day">Day it happened</label>
        <input id="dis-day" className="input sm" type="date" value={d.happened_on} onChange={(e) => set({ happened_on: e.target.value || today() })} />
      </div>
      {text('Reason', 'reason', 'Why the animal was taken off the study: the endpoint, the study ending, ill health.')}
      {text('Method', 'method')}
      {text('Carried out by', 'carried_out_by')}
      {text('Approval or licence number', 'approval_ref')}
      {text('Witness', 'witness')}
      {text('Where the carcass went', 'carcass')}
      {text('Notes', 'notes')}
      <div className="actions">
        <button
          className="btn primary"
          disabled={busy || !ok}
          onClick={() =>
            void run(async () => {
              await storage.save('mouse_discards', row(discardRow({ ...d, reason: d.reason.trim(), method: d.method.trim() })))
              if (!corrects) {
                await storage.save('mice', row(mouseRow({ ...mouse, status: 'left', cage_id: null })))
                await storage.save(
                  'mouse_events',
                  row(mouseEventRow(newMouseEvent(mouse.id, 'left', `Discarded on ${d.happened_on}: ${d.reason.trim()} (${d.method.trim()})`, { from_cage: mouse.cage_id }))),
                )
              } else {
                await storage.save('mouse_events', row(mouseEventRow(newMouseEvent(mouse.id, 'correction', `The discard log was corrected: ${d.reason.trim()}`))))
              }
              onDone()
            })
          }
        >
          {corrects ? 'Add the correction' : 'Record it'}
        </button>
        <button className="btn" disabled={busy} onClick={onDone}>
          Cancel
        </button>
      </div>
      {!corrects && <p className="hint">{showMouse(mouse.number)} comes off the list and out of its cage. Its number, history and counts are kept.</p>}
    </div>
  )
}

export type { MouseReading }
