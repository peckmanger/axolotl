import { compareCodes, showCode } from '../domain/codes'
import { useMemo, useState } from 'react'
import { subtreeIds, toExperiment, toProject, type Project } from '../domain/projects'
import { useAction } from '../lib/useAction'
import { useRecords, useStorage } from '../storage/StorageProvider'

// Deleting a project retires it: the row stays, so other devices learn of it
// and its number is never handed out twice. Purging takes it away for good,
// which frees the number again. That is not something to do by accident, so
// it lives here, names everything that will go, refuses while any run still
// points at it, and asks for the project's code to be typed out.

export function PurgeProject() {
  const { storage } = useStorage()
  const { busy, error, run } = useAction()
  const projects = useRecords('projects', { includeDeleted: true }).map((r) => toProject(r.data))
  const experiments = useRecords('experiments', { includeDeleted: true }).map((r) => toExperiment(r.data))
  const runs = useRecords('runs', { includeDeleted: true })
  const [id, setId] = useState('')
  const [typed, setTyped] = useState('')
  const [done, setDone] = useState('')

  const chosen = projects.find((p) => p.id === id)
  const plan = useMemo(() => {
    if (!chosen) return null
    const ids = [...subtreeIds(projects, chosen.id)]
    const exps = experiments.filter((e) => ids.includes(e.project_id))
    const refs = new Set(exps.map((e) => e.id))
    const attached = runs.filter((r) => refs.has(String((r.data as { experiment_ref?: string }).experiment_ref ?? '')))
    return { ids, children: ids.length - 1, exps, attached }
  }, [chosen, projects, experiments, runs])

  const purge = () =>
    run(async () => {
      if (!chosen || !plan) return
      for (const e of plan.exps) await storage.purge('experiments', [e.id])
      // Children before parents, so a half-finished purge never orphans one.
      await storage.purge('projects', [...plan.ids].reverse())
      setDone(`${showCode(chosen.code)} ${chosen.name} is gone, along with everything under it. The number ${showCode(chosen.code)} is no longer taken.`)
      setId('')
      setTyped('')
    })

  return (
    <section className="section" aria-labelledby="s-purge">
      <h2 className="h2" id="s-purge">
        Purge a project
      </h2>
      <p className="hint">
        Deleting a project keeps its row, so the number stays taken and the other devices learn of the deletion. Purging removes it from the server, the folder and this device
        as though it had never existed, which gives its number back: the next project you create takes the highest number still in use, plus one. There is no undo, so export
        anything you want to keep first.
      </p>
      {done && <p className="notice" role="status">{done}</p>}
      {error && <p className="error" role="alert">{error}</p>}
      <div className="field">
        <label htmlFor="purge-project">Project</label>
        <select
          id="purge-project"
          className="input"
          value={id}
          onChange={(e) => {
            setId(e.target.value)
            setTyped('')
            setDone('')
          }}
        >
          <option value="">Choose a project…</option>
          {[...projects]
            .sort((a, b) => compareCodes(a.code, b.code))
            .map((p) => (
              <option key={p.id} value={p.id}>
                {showCode(p.code)} · {p.name}
                {p.deleted_at ? ' (deleted)' : ''}
              </option>
            ))}
        </select>
      </div>

      {chosen && plan && <Confirm chosen={chosen} plan={plan} typed={typed} setTyped={setTyped} busy={busy} onPurge={purge} />}
    </section>
  )
}

function Confirm({
  chosen,
  plan,
  typed,
  setTyped,
  busy,
  onPurge,
}: {
  chosen: Project
  plan: { children: number; exps: unknown[]; attached: unknown[] }
  typed: string
  setTyped: (s: string) => void
  busy: boolean
  onPurge: () => void
}) {
  const blocked = plan.attached.length > 0
  return (
    <>
      <dl className="kv">
        <dt>Will be removed</dt>
        <dd>
          {showCode(chosen.code)} {chosen.name}
          {plan.children > 0 && `, ${plan.children} sub-project${plan.children === 1 ? '' : 's'}`}
          {plan.exps.length > 0 && `, ${plan.exps.length} experiment${plan.exps.length === 1 ? '' : 's'}`}
        </dd>
        <dt>Runs attached</dt>
        <dd className="num">{plan.attached.length}</dd>
      </dl>
      {blocked ? (
        <p className="notice">
          {plan.attached.length} run{plan.attached.length === 1 ? '' : 's'} in the lab book point at this project&rsquo;s experiments. A run is the record of what you did, so
          it is never deleted from here. Purging is off until those runs are gone.
        </p>
      ) : (
        <>
          <div className="field">
            <label htmlFor="purge-confirm">
              Type <strong>{showCode(chosen.code)}</strong> to confirm
            </label>
            <input id="purge-confirm" className="input" autoComplete="off" value={typed} onChange={(e) => setTyped(e.target.value)} placeholder={showCode(chosen.code)} />
          </div>
          <div className="actions">
            <button className="btn danger" disabled={busy || typed.trim() !== showCode(chosen.code)} onClick={onPurge}>
              Purge {showCode(chosen.code)} for good
            </button>
          </div>
        </>
      )}
    </>
  )
}
