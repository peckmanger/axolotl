import { useEffect, useMemo, useState } from 'react'
import { newEntry, type Run } from '../domain/runs'
import { outputsOfExperiment, toDecision, undecided, type RunOutput } from '../domain/runOutputs'
import { SAMPLE_KINDS, newSample, nextSampleNumber, sampleRow, showSampleNumber, type Sample, type SampleKind } from '../domain/samples'
import { eventRow, newEvent } from '../domain/sampleEvents'
import { useAction } from '../lib/useAction'
import { useRecords, useStorage } from '../storage/StorageProvider'
import { useStorageUnits } from './useSamples'
import type { Row } from '../storage/kinds'
import { toEntry } from '../domain/runs'

const row = (x: object) => x as Row

/**
 * What came out of a run (V2.14.0). Every #Tube, #Fragment, #Sample and
 * #Plate the protocols wrote is offered once, numbered across the whole
 * experiment. Tick what is worth keeping and it becomes a sample with a
 * permanent number; leave it and it stays recorded inside the experiment as
 * the intermediate it was.
 *
 * The sheet comes up when a run finishes, and the experiment keeps a way
 * back to it until every line has been answered.
 */

interface Choice {
  keep: boolean
  name: string
  kind: SampleKind
  conc: string
}

export function useUndecidedOutputs(experimentId: string | null | undefined, runs: Run[]) {
  const entries = useRecords('run_entries')
  return useMemo(() => {
    if (!experimentId) return { groups: [], left: [] as RunOutput[] }
    const mine = runs.filter((r) => r.experiment_ref === experimentId)
    const groups = outputsOfExperiment(mine)
    const ids = new Set(mine.map((r) => r.id))
    const decisions = entries
      .map((e) => toEntry(e.data))
      .filter((e) => e.kind === 'outputs' && ids.has(e.run_id))
      .map((e) => toDecision(e.body))
    return { groups, left: undecided(groups, decisions) }
  }, [experimentId, runs, entries])
}

export function RunOutputsSheet({
  experimentId,
  projectId,
  runs,
  onClose,
}: {
  experimentId: string
  projectId: string | null
  runs: Run[]
  onClose: () => void
}) {
  const { storage } = useStorage()
  const { samples } = useStorageUnits()
  const { busy, error, run: act } = useAction()
  const { groups, left } = useUndecidedOutputs(experimentId, runs)
  const open = useMemo(() => new Set(left.map((o) => o.id)), [left])
  const [choices, setChoices] = useState<Record<string, Choice>>({})

  useEffect(() => {
    const key = (e: KeyboardEvent) => e.key === 'Escape' && onClose()
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  }, [onClose])

  const choiceFor = (o: RunOutput): Choice => choices[o.id] ?? { keep: false, name: '', kind: o.kind, conc: '' }
  const set = (o: RunOutput, patch: Partial<Choice>) => setChoices((c) => ({ ...c, [o.id]: { ...choiceFor(o), ...patch } }))
  const keeping = left.filter((o) => choiceFor(o).keep)

  const save = () =>
    act(async () => {
      let next = nextSampleNumber(samples)
      const byRun = new Map<string, { kept: { label: string; sample_id: string }[]; dropped: string[] }>()
      for (const o of left) {
        const d = byRun.get(o.run_id) ?? { kept: [], dropped: [] }
        const c = choiceFor(o)
        if (c.keep) {
          const conc = Number(c.conc)
          const sample: Sample = newSample(next++, c.name.trim() || o.label, {
            kind: c.kind,
            project_id: projectId,
            experiment_ref: experimentId,
            from_run: o.run_id,
            from_step: o.stepNo ? String(o.stepNo) : null,
            made_as: o.label,
            conc_ng_ul: c.conc.trim() && Number.isFinite(conc) ? conc : null,
            measured_on: c.conc.trim() && Number.isFinite(conc) ? new Date().toISOString().slice(0, 10) : null,
          })
          await storage.save('samples', sampleRow(sample))
          await storage.save(
            'sample_events',
            eventRow(newEvent(sample, 'made', `Made as ${o.label} in ${o.protocol}${o.stepNo ? `, step ${o.stepNo}` : ''}`, { run_ref: o.run_id, experiment_ref: experimentId })),
          )
          d.kept.push({ label: o.label, sample_id: sample.id })
        } else {
          d.dropped.push(o.label)
        }
        byRun.set(o.run_id, d)
      }
      for (const [runId, decision] of byRun) {
        const r = runs.find((x) => x.id === runId)
        if (r) await storage.save('run_entries', row(newEntry(r, 'outputs', null, decision as unknown as Record<string, unknown>)))
      }
      onClose()
    })

  return (
    <>
      <div className="modal-scrim" onClick={onClose} aria-hidden="true" />
      <div className="modal wide" role="dialog" aria-modal="true" aria-labelledby="outputs-title">
        <h2 className="h2" id="outputs-title">
          What came out of this run?
        </h2>
        <p className="hint">
          Every numbered thing the protocols made. Tick what is worth keeping and it becomes a sample with its own number; the rest stay recorded inside the experiment as
          intermediates.
        </p>
        {error && (
          <p className="error" role="alert">
            {error}
          </p>
        )}
        <div className="outputs-scroll">
          {groups.map(({ run, protocol, outputs }) => {
            const mine = outputs.filter((o) => open.has(o.id))
            if (!mine.length) return null
            return (
              <section className="ov-region" key={run.id}>
                <div className="ov-head">
                  <h3 className="h3">{protocol}</h3>
                  <span className="muted small">{new Date(run.started_at).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })}</span>
                </div>
                <table className="table outputs-table">
                  <thead>
                    <tr>
                      <th>Keep</th>
                      <th>From the run</th>
                      <th>Step</th>
                      <th>Name it</th>
                      <th>Kind</th>
                      <th>ng/µL</th>
                    </tr>
                  </thead>
                  <tbody>
                    {mine.map((o) => {
                      const c = choiceFor(o)
                      return (
                        <tr key={o.id}>
                          <td>
                            <input type="checkbox" aria-label={`Keep ${o.label}`} checked={c.keep} onChange={(e) => set(o, { keep: e.target.checked })} />
                          </td>
                          <td className="num">{o.label}</td>
                          <td className="muted small">{o.stepNo ? `${o.stepNo} · ${o.stepText ?? ''}` : '—'}</td>
                          <td>
                            <input
                              className="input sm"
                              aria-label={`Name for ${o.label}`}
                              placeholder={c.keep ? o.label : 'stays an intermediate'}
                              disabled={!c.keep}
                              value={c.name}
                              onChange={(e) => set(o, { name: e.target.value })}
                            />
                          </td>
                          <td>
                            <select className="input sm" aria-label={`Kind of ${o.label}`} disabled={!c.keep} value={c.kind} onChange={(e) => set(o, { kind: e.target.value as SampleKind })}>
                              {SAMPLE_KINDS.map((k) => (
                                <option key={k.id} value={k.id}>
                                  {k.label}
                                </option>
                              ))}
                            </select>
                          </td>
                          <td>
                            <input
                              className="input sm"
                              aria-label={`Concentration of ${o.label}`}
                              inputMode="decimal"
                              disabled={!c.keep}
                              value={c.conc}
                              onChange={(e) => set(o, { conc: e.target.value })}
                            />
                          </td>
                        </tr>
                      )
                    })}
                  </tbody>
                </table>
              </section>
            )
          })}
        </div>
        <div className="actions">
          <button className="btn dark" onClick={() => void save()} disabled={busy}>
            {keeping.length ? `Keep ${keeping.length} sample${keeping.length === 1 ? '' : 's'}` : 'Keep none'}
          </button>
          <button className="btn" onClick={onClose} disabled={busy}>
            Not now
          </button>
          <span className="muted small">
            They get numbers now and a place later — {showSampleNumber(nextSampleNumber(samples))} onwards. The alert area will remind you.
          </span>
        </div>
      </div>
    </>
  )
}
