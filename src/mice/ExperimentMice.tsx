import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { today } from '../domain/calendar'
import { isHere, showCage, showMouse, statusLabel, type Mouse } from '../domain/mice'
import { bleedDue, endpointState, projectedCount, readingsOf } from '../domain/miceWatch'
import type { Experiment } from '../domain/projects'
import { useMouseRules } from '../lib/mouseStore'
import { useAction } from '../lib/useAction'
import { useTemplates } from '../projects/ProjectsPages'
import { useStorage } from '../storage/StorageProvider'
import { linkMiceOf, miceModulesOf } from './linkMice'
import { useMouseDiscards, useMouseHouse, useMouseReadings } from './useMice'

// The mice an experiment is running on, on the experiment page (V2.M2.0).
//
// They are linked automatically when a run starts, so this section is usually
// just the picture: where each animal stands against its endpoint and when it
// is next to be bled. The button is for the case where the protocol's Mice
// element was changed after the run began, or no run has started yet.

const pc = (x: number) => `${x >= 10 ? x.toFixed(1) : x.toFixed(2)} %`

export function ExperimentMice({ experiment, canAuthor }: { experiment: Experiment; canAuthor: boolean }) {
  const { storage } = useStorage()
  const { cages, mice } = useMouseHouse()
  const readings = useMouseReadings()
  const discards = useMouseDiscards()
  const rules = useMouseRules()
  const templates = useTemplates()
  const { busy, error, run } = useAction()
  const [said, setSaid] = useState('')

  // The protocols this experiment runs, and the mice their Mice elements name.
  const versions = useMemo(() => {
    const ids = [...new Set([...(experiment.settings.protocols ?? []).map((p) => p.templateId), experiment.protocol_template_id].filter((x): x is string => !!x))]
    return ids.map((id) => templates.find((t) => t.templateId === id)).flatMap((t) => (t ? [t.runnable ?? t.latest] : []))
  }, [experiment.settings.protocols, experiment.protocol_template_id, templates])
  const named = useMemo(() => new Set(versions.flatMap((v) => miceModulesOf(v.modules).flatMap((m) => m.mouseIds))), [versions])
  const linked = mice.filter((m) => m.experiment_ref === experiment.id)
  const waiting = [...named].filter((id) => {
    const m = mice.find((x) => x.id === id)
    return m && isHere(m) && m.experiment_ref !== experiment.id
  })
  const day = today()

  if (!linked.length && !waiting.length) return null

  const link = () =>
    run(async () => {
      let n = 0
      for (const v of versions) n += await linkMiceOf(storage, v, { id: experiment.id, name: experiment.name })
      setSaid(n ? `${n} ${n === 1 ? 'mouse' : 'mice'} linked.` : 'Nothing to change.')
    })

  return (
    <section className="section" aria-labelledby="s-mice">
      <h2 className="h2" id="s-mice">
        Mice
      </h2>
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      {!linked.length && <div className="row muted">No mice linked yet.</div>}
      {linked.map((m) => {
        const mine = readingsOf(readings, m.id)
        const end = endpointState(m, mine, rules, new Date())
        const nowValue = projectedCount(mine, new Date())
        const due = bleedDue(m, readings, rules, day)
        const discarded = discards.some((d) => d.mouse_id === m.id)
        return (
          <div className="row" key={m.id}>
            <Link to={`/mice/${m.id}`} className="strong grow">
              {showMouse(m.number)}
              {m.lab_no ? <span className="muted"> · {m.lab_no}</span> : null}
              {m.study_group ? <span className="muted"> · {m.study_group}</span> : null}
              {m.cage_id && cages.find((c) => c.id === m.cage_id) ? <span className="muted"> · {showCage(cages.find((c) => c.id === m.cage_id)!.number)}</span> : null}
            </Link>
            {nowValue && <span className="num muted">{pc(nowValue.value)}</span>}
            {due && due.overdueDays > 0 && <span className="tag warn">bleed overdue</span>}
            {end.state === 'over' && <span className="tag warn">endpoint</span>}
            <span className={`tag ${discarded ? 'idle' : end.state === 'over' ? 'warn' : 'live'}`}>{discarded ? 'discarded' : statusLabel(m.status).toLowerCase()}</span>
          </div>
        )
      })}
      {canAuthor && waiting.length > 0 && (
        <div className="todo-add">
          <span className="muted grow">
            {waiting.length} {waiting.length === 1 ? 'mouse' : 'mice'} named by the protocol {waiting.length === 1 ? 'is' : 'are'} not linked yet.
          </span>
          <button className="btn" disabled={busy} onClick={() => void link()}>
            Link them
          </button>
        </div>
      )}
      <p className="muted small" role="status">
        {said}
      </p>
    </section>
  )
}

export type { Mouse }
