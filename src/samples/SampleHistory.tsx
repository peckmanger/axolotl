import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { showCode } from '../domain/codes'
import type { Experiment } from '../domain/projects'
import { newSample, placeOf, sampleRow, showSampleNumber, type Sample, type SampleBox, type StorageUnit } from '../domain/samples'
import { eventRow, familyOf, historyOf, newEvent, toEvent, usedIn, type EventKind, type SampleEvent } from '../domain/sampleEvents'
import { useOptionalRecords } from '../storage/StorageProvider'

// A tube's story (V2.16.0): where it came from, what has happened to it, and
// what used it. Everything here is read off the events, which are only ever
// added to, so the page cannot show a history that did not happen.

export function useSampleEvents(): SampleEvent[] {
  const rows = useOptionalRecords('sample_events')
  return useMemo(() => rows.map((r) => toEvent(r.data)), [rows])
}

const when = (iso: string) => new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })

const EVENT_WORD: Record<EventKind, string> = {
  made: 'Made',
  moved: 'Moved',
  measured: 'Measured',
  split: 'Split',
  out: 'Taken out',
  back: 'Put back',
  used: 'Used',
  retired: 'Retired',
  note: 'Note',
}

export function Lineage({ sample, samples, boxes, units }: { sample: Sample; samples: Sample[]; boxes: SampleBox[]; units: StorageUnit[] }) {
  const family = familyOf(samples, sample)
  if (!family.parent && !family.children.length) return null
  const line = (s: Sample, role: string, now = false) => (
    <div className={`lin-row${now ? ' now' : ''}`} key={s.id}>
      <span className="lin-dot" aria-hidden="true" />
      <div>
        {now ? (
          <b>
            {showSampleNumber(s.number)} · {s.name}
          </b>
        ) : (
          <Link to={`/samples/${s.id}`}>
            <b>
              {showSampleNumber(s.number)} · {s.name}
            </b>
          </Link>
        )}{' '}
        <span className="muted small">{role}</span>
        <div className="muted small">{placeOf(s, boxes, units)}</div>
      </div>
    </div>
  )
  return (
    <section className="ov-region">
      <div className="ov-head">
        <h2 className="h3">Where it came from</h2>
      </div>
      <div className="lineage">
        {family.parent && line(family.parent, 'parent')}
        {line(sample, 'this tube', true)}
        {family.children.map((c) => line(c, 'made from it'))}
      </div>
    </section>
  )
}

export function History({ sample, events }: { sample: Sample; events: SampleEvent[] }) {
  const mine = historyOf(events, sample.id)
  if (!mine.length) return null
  return (
    <section className="ov-region">
      <div className="ov-head">
        <h2 className="h3">History</h2>
        <span className="muted small">newest first</span>
      </div>
      <ul className="hist">
        {mine.map((e) => (
          <li key={e.id}>
            <span className="num">{when(e.at)}</span>
            <span>
              <b>{EVENT_WORD[e.kind]}</b> · {e.text}
            </span>
          </li>
        ))}
      </ul>
    </section>
  )
}

export function UsedIn({ sample, events, experiments }: { sample: Sample; events: SampleEvent[]; experiments: Experiment[] }) {
  const used = usedIn(events, sample.id)
  if (!used.length) return null
  return (
    <section className="ov-region">
      <div className="ov-head">
        <h2 className="h3">Used in</h2>
      </div>
      <ul className="hist">
        {used.map((u) => {
          const x = experiments.find((e) => e.id === u.experiment_ref)
          return (
            <li key={u.experiment_ref}>
              <span className="num">{when(u.at)}</span>
              <span>{x ? <Link to={`/experiments/${x.id}`}>{`${showCode(x.code)} ${x.name}`}</Link> : 'An experiment that is no longer here'}</span>
            </li>
          )
        })}
      </ul>
    </section>
  )
}

/**
 * The things you do to a tube at the bench. Taking it out counts a thaw,
 * which is the number that decides whether it is still worth using.
 */
export function SampleTools({
  sample,
  samples,
  boxes,
  units,
  busy,
  onDo,
}: {
  sample: Sample
  samples: Sample[]
  boxes: SampleBox[]
  units: StorageUnit[]
  busy: boolean
  onDo: (patch: Partial<Sample>, event: SampleEvent, extra?: { rows: ReturnType<typeof sampleRow>[]; events: ReturnType<typeof eventRow>[] }) => void
}) {
  const [aliquots, setAliquots] = useState('2')
  const place = placeOf(sample, boxes, units)

  const takeOut = () =>
    onDo({ thaw_count: sample.thaw_count + 1 }, newEvent(sample, 'out', `Taken out of ${place} · thaw ${sample.thaw_count + 1}`))
  const putBack = () => onDo({}, newEvent(sample, 'back', `Put back in ${place}`))

  const split = () => {
    const n = Math.min(Math.max(Math.round(Number(aliquots) || 0), 1), 20)
    let next = samples.reduce((top, s) => Math.max(top, s.number), 0) + 1
    const made: Sample[] = []
    for (let i = 0; i < n; i++) {
      made.push(
        newSample(next++, `${sample.name} · aliquot ${i + 1}`, {
          kind: sample.kind,
          parent_id: sample.id,
          project_id: sample.project_id,
          experiment_ref: sample.experiment_ref,
          plasmid_id: sample.plasmid_id,
          conc_ng_ul: sample.conc_ng_ul,
          box_id: sample.box_id,
          position: null,
        }),
      )
    }
    onDo({}, newEvent(sample, 'split', `Split into ${made.map((m) => showSampleNumber(m.number)).join(', ')}`), {
      rows: made.map(sampleRow),
      events: made.map((m) => eventRow(newEvent(m, 'made', `Split off ${showSampleNumber(sample.number)} ${sample.name}`))),
    })
  }

  return (
    <section className="ov-region">
      <div className="ov-head">
        <h2 className="h3">At the bench</h2>
        <span className="muted small">thawed {sample.thaw_count} time{sample.thaw_count === 1 ? '' : 's'}</span>
      </div>
      <div className="actions">
        <button className="btn" onClick={takeOut} disabled={busy || !!sample.deleted_at}>
          Take it out
        </button>
        <button className="btn" onClick={putBack} disabled={busy || !!sample.deleted_at}>
          Put it back
        </button>
        <span className="split-field">
          <label className="sr-only" htmlFor="aliq">
            How many aliquots
          </label>
          <input id="aliq" className="input sm" inputMode="numeric" value={aliquots} onChange={(e) => setAliquots(e.target.value)} style={{ width: 62 }} />
          <button className="btn" onClick={split} disabled={busy || !!sample.deleted_at}>
            Split into aliquots
          </button>
        </span>
      </div>
    </section>
  )
}
