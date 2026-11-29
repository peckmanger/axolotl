import { useMemo, useState, type FormEvent } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { SWATCHES } from '../domain/modules'
import {
  compareCodes,
  EXPERIMENT_STATUSES,
  experimentRow,
  nextExperimentCode,
  nextProjectCode,
  PROJECT_STATUSES,
  projectRow,
  toExperiment,
  toProject,
  type Experiment,
  type Project,
} from '../domain/projects'
import { groupTemplates, toVersion } from '../domain/protocols'
import { useAction } from '../lib/useAction'
import { Empty, PageHead } from '../pages/Page'
import { useCanAuthor, useRecords, useStorage } from '../storage/StorageProvider'
import { isOpen } from '../domain/runs'
import { useRuns } from '../runs/useRuns'
import { startRun } from '../runs/startRun'

const today = () => new Date().toISOString().slice(0, 10)
const fmtDate = (d: string | null) => (d ? new Date(`${d}T12:00:00`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) : '')

const STATUS_TAG: Record<string, string> = { active: 'live', running: 'live', planned: 'idle', paused: 'idle', done: 'ok', cancelled: 'warn' }

export function Chip({ colour, label }: { colour: string; label?: string }) {
  return (
    <span className="chip" style={{ ['--k' as string]: colour }}>
      {label}
    </span>
  )
}

function Swatches({ value, onChange }: { value: string; onChange: (c: string) => void }) {
  return (
    <div className="swatches" role="radiogroup" aria-label="Colour">
      {SWATCHES.map((c) => (
        <button key={c} type="button" role="radio" aria-checked={value === c} aria-label={c} style={{ background: c }} onClick={() => onChange(c)} />
      ))}
    </div>
  )
}

export function useProjects() {
  const all = useRecords('projects', { includeDeleted: true }).map((r) => toProject(r.data))
  return { all, live: all.filter((p) => !p.deleted_at).sort((a, b) => compareCodes(a.code, b.code)) }
}

export function useExperiments() {
  const all = useRecords('experiments', { includeDeleted: true }).map((r) => toExperiment(r.data))
  return { all, live: all.filter((e) => !e.deleted_at).sort((a, b) => compareCodes(a.code, b.code)) }
}

export function useTemplates() {
  const versions = useRecords('protocol_versions')
  return useMemo(() => groupTemplates(versions.map((r) => toVersion(r.data))), [versions])
}

// ------------------------------------------------------------------ list

export function ProjectsPage() {
  const { storage } = useStorage()
  const { canAuthor, reason } = useCanAuthor()
  const { all, live } = useProjects()
  const experiments = useExperiments().live
  const [adding, setAdding] = useState(false)
  const [name, setName] = useState('')
  const [colour, setColour] = useState(SWATCHES[0])
  const [due, setDue] = useState('')
  const { busy, error, run } = useAction()
  const navigate = useNavigate()

  const create = (e: FormEvent) => {
    e.preventDefault()
    if (!name.trim()) return
    void run(async () => {
      const p: Project = { id: crypto.randomUUID(), code: nextProjectCode(all), name: name.trim(), colour, status: 'active', due_date: due || null, notes: null }
      await storage.save('projects', projectRow(p))
      setName('')
      setDue('')
      setAdding(false)
      navigate(`/projects/${p.id}`)
    })
  }

  return (
    <>
      <PageHead
        crumb="Projects"
        title="Projects & experiments"
        actions={
          canAuthor && !adding ? (
            <button className="btn primary" onClick={() => setAdding(true)}>
              New project
            </button>
          ) : null
        }
      />
      <div className="page">
        {error && <p className="error" role="alert">{error}</p>}
        {!canAuthor && reason && storage.role === 'master' && <p className="notice">{reason}</p>}
        {adding && (
          <form className="panel stack" onSubmit={create} aria-label="New project">
            <div className="eyebrow">New project · code {nextProjectCode(all)}</div>
            <div className="field">
              <label htmlFor="np-name">Name</label>
              <input id="np-name" className="input" value={name} onChange={(e) => setName(e.target.value)} autoFocus placeholder="e.g. PfEMP1 knock-outs" />
            </div>
            <div className="grid2">
              <div className="field">
                <label>Colour</label>
                <Swatches value={colour} onChange={setColour} />
              </div>
              <div className="field">
                <label htmlFor="np-due">Due date (optional)</label>
                <input id="np-due" className="input" type="date" value={due} onChange={(e) => setDue(e.target.value)} />
              </div>
            </div>
            <div className="actions">
              <button className="btn primary" disabled={busy || !name.trim()}>
                Create project
              </button>
              <button type="button" className="btn" onClick={() => setAdding(false)}>
                Cancel
              </button>
            </div>
          </form>
        )}
        {live.length === 0 ? (
          !adding && (
            <Empty title="No projects yet">
              {storage.role === 'master' ? 'Create a project, then add experiments to it. Codes are given out for you: project 1, experiments 1-1, 1-2 and so on.' : 'Projects you create on the Mac appear here.'}
            </Empty>
          )
        ) : (
          <section className="section rule-top" aria-label="Projects">
            {live.map((p) => {
              const n = experiments.filter((e) => e.project_id === p.id).length
              return (
                <Link className="row link" key={p.id} to={`/projects/${p.id}`}>
                  <Chip colour={p.colour} label={p.code} />
                  <span className="grow strong">{p.name}</span>
                  <span className={`tag ${STATUS_TAG[p.status]}`}>{p.status}</span>
                  <span className="end muted num nowrap">
                    {n} exp{p.due_date ? ` · due ${fmtDate(p.due_date)}` : ''}
                  </span>
                </Link>
              )
            })}
          </section>
        )}
      </div>
    </>
  )
}

// ------------------------------------------------------------------ project

export function ProjectPage() {
  const { id } = useParams()
  const { storage } = useStorage()
  const { canAuthor } = useCanAuthor()
  const { live } = useProjects()
  const experiments = useExperiments()
  const templates = useTemplates()
  const project = live.find((p) => p.id === id)
  const [expName, setExpName] = useState('')
  const [expDate, setExpDate] = useState('')
  const [expProtocol, setExpProtocol] = useState('')
  const { busy, error, run } = useAction()
  const navigate = useNavigate()

  if (!project)
    return (
      <>
        <PageHead crumb="Projects" title="Project not found" />
        <div className="page">
          <Link to="/projects" className="linkbtn">Back to projects</Link>
        </div>
      </>
    )

  const own = experiments.live.filter((e) => e.project_id === project.id)
  const save = (patch: Partial<Project>) => run(() => storage.save('projects', projectRow({ ...project, ...patch })))

  const addExperiment = (e: FormEvent) => {
    e.preventDefault()
    if (!expName.trim()) return
    void run(async () => {
      const x: Experiment = {
        id: crypto.randomUUID(),
        project_id: project.id,
        code: nextExperimentCode(project.code, experiments.all.filter((x) => x.project_id === project.id)),
        name: expName.trim(),
        status: 'planned',
        planned_date: expDate || null,
        protocol_template_id: expProtocol || null,
        notes: null,
      }
      setExpName('')
      await storage.save('experiments', experimentRow(x))
    })
  }

  const remove = () => {
    if (own.length) return
    if (!confirm(`Delete project ${project.code} “${project.name}”?`)) return
    void run(async () => {
      await storage.save('projects', projectRow({ ...project, deleted_at: new Date().toISOString() }))
      navigate('/projects')
    })
  }

  return (
    <>
      <PageHead crumb={`Projects · ${project.code}`} title={project.name} actions={<Chip colour={project.colour} label={project.code} />} />
      <div className="page">
        {error && <p className="error" role="alert">{error}</p>}
        <section className="section" aria-labelledby="p-exp">
          <h2 className="h2" id="p-exp">Experiments</h2>
          {own.length === 0 && <div className="row muted">No experiments yet.</div>}
          {own.map((x) => {
            const t = templates.find((t) => t.templateId === x.protocol_template_id)
            return (
              <Link className="row link" key={x.id} to={`/experiments/${x.id}`}>
                <b>{x.code}</b>
                <span className="grow strong">{x.name}</span>
                {t && <span className="muted ellipsis">{t.latest.name}</span>}
                <span className={`tag ${STATUS_TAG[x.status]}`}>{x.status}</span>
                <span className="end muted num nowrap">{fmtDate(x.planned_date)}</span>
              </Link>
            )
          })}
          {canAuthor && (
            <form className="addrow" onSubmit={addExperiment} aria-label="New experiment">
              <span className="eyebrow">{nextExperimentCode(project.code, experiments.all.filter((x) => x.project_id === project.id))}</span>
              <input className="input" aria-label="Experiment name" placeholder="New experiment name" value={expName} onChange={(e) => setExpName(e.target.value)} />
              <input className="input" aria-label="Planned date" type="date" value={expDate} onChange={(e) => setExpDate(e.target.value)} />
              <select className="input" aria-label="Protocol" value={expProtocol} onChange={(e) => setExpProtocol(e.target.value)}>
                <option value="">No protocol yet</option>
                {templates.map((t) => (
                  <option key={t.templateId} value={t.templateId}>
                    {t.latest.name}
                  </option>
                ))}
              </select>
              <button className="btn primary" disabled={busy || !expName.trim()}>
                Add
              </button>
            </form>
          )}
        </section>

        <section className="section" aria-labelledby="p-details">
          <h2 className="h2" id="p-details">Details</h2>
          {canAuthor ? (
            <div className="stack" style={{ paddingTop: 14 }}>
              <div className="field">
                <label htmlFor="p-name">Name</label>
                <BlurInput id="p-name" value={project.name} onCommit={(v) => v.trim() && save({ name: v.trim() })} />
              </div>
              <div className="grid3">
                <div className="field">
                  <label>Colour</label>
                  <Swatches value={project.colour} onChange={(c) => void save({ colour: c })} />
                </div>
                <div className="field">
                  <label htmlFor="p-status">Status</label>
                  <select id="p-status" className="input" value={project.status} onChange={(e) => void save({ status: e.target.value as Project['status'] })}>
                    {PROJECT_STATUSES.map((s) => (
                      <option key={s}>{s}</option>
                    ))}
                  </select>
                </div>
                <div className="field">
                  <label htmlFor="p-due">Due date</label>
                  <input id="p-due" className="input" type="date" value={project.due_date ?? ''} onChange={(e) => void save({ due_date: e.target.value || null })} />
                </div>
              </div>
              <div className="field">
                <label htmlFor="p-notes">Notes</label>
                <BlurInput id="p-notes" multiline value={project.notes ?? ''} onCommit={(v) => save({ notes: v || null })} />
              </div>
              <div className="actions">
                <button className="btn" onClick={remove} disabled={busy || own.length > 0} title={own.length ? 'Delete its experiments first' : undefined}>
                  Delete project
                </button>
              </div>
            </div>
          ) : (
            <dl className="kv">
              <dt>Status</dt>
              <dd>{project.status}</dd>
              <dt>Due</dt>
              <dd>{fmtDate(project.due_date) || '—'}</dd>
              <dt>Notes</dt>
              <dd className="pre">{project.notes || '—'}</dd>
            </dl>
          )}
        </section>
      </div>
    </>
  )
}

// ------------------------------------------------------------------ experiment

export function ExperimentPage() {
  const { id } = useParams()
  const { storage } = useStorage()
  const { canAuthor } = useCanAuthor()
  const experiments = useExperiments().live
  const projects = useProjects().live
  const templates = useTemplates()
  const { busy, error, run } = useAction()
  const navigate = useNavigate()
  const x = experiments.find((e) => e.id === id)
  const project = x && projects.find((p) => p.id === x.project_id)
  const runs = useRuns().filter((r) => r.run.experiment_ref === id)

  if (!x)
    return (
      <>
        <PageHead crumb="Experiments" title="Experiment not found" />
        <div className="page">
          <Link to="/projects" className="linkbtn">Back to projects</Link>
        </div>
      </>
    )
  const template = templates.find((t) => t.templateId === x.protocol_template_id)
  const save = (patch: Partial<Experiment>) => run(() => storage.save('experiments', experimentRow({ ...x, ...patch })))
  const remove = () => {
    if (!confirm(`Delete experiment ${x.code} “${x.name}”? Its code is not reused.`)) return
    void run(async () => {
      await storage.save('experiments', experimentRow({ ...x, deleted_at: new Date().toISOString() }))
      navigate(project ? `/projects/${project.id}` : '/projects')
    })
  }

  return (
    <>
      <PageHead
        crumb={project ? `${project.code} ${project.name} · ${x.code}` : x.code}
        title={x.name}
        actions={project ? <Chip colour={project.colour} label={x.code} /> : undefined}
      />
      <div className="page">
        {error && <p className="error" role="alert">{error}</p>}
        <section className="section">
          <h2 className="h2">Protocol</h2>
          {template ? (
            <div className="row">
              <span className="grow">
                <Link to={`/protocols/${template.templateId}`} className="strong">
                  {template.latest.name}
                </Link>
              </span>
              {template.runnable ? <span className="tag ok">v{template.runnable.version_no} ready to run</span> : <span className="tag warn">Not locked yet</span>}
            </div>
          ) : (
            <div className="row muted">No protocol chosen.</div>
          )}
          {runs.map(({ run, state }) => (
            <Link className="row link" key={run.id} to={`/runs/${run.id}`}>
              <span className="grow">
                Run {new Date(run.started_at).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })} · v{String(run.protocol_snapshot.version_no)}
              </span>
              <span className="muted num">{state.done.size} done</span>
              <span className={`tag ${isOpen(run) ? 'live' : run.status === 'finished' ? 'ok' : 'warn'}`}>{run.status}</span>
            </Link>
          ))}
          {template?.runnable && (
            <div className="actions">
              <button
                className="btn primary"
                disabled={busy}
                onClick={() =>
                  void run(async () => {
                    const r = await startRun(storage, template.runnable!, x, canAuthor)
                    navigate(`/runs/${r.id}`)
                  })
                }
              >
                Start run · v{template.runnable.version_no}
              </button>
            </div>
          )}
        </section>
        <section className="section">
          <h2 className="h2">Details</h2>
          {canAuthor ? (
            <div className="stack" style={{ paddingTop: 14 }}>
              <div className="field">
                <label htmlFor="x-name">Name</label>
                <BlurInput id="x-name" value={x.name} onCommit={(v) => v.trim() && save({ name: v.trim() })} />
              </div>
              <div className="grid3">
                <div className="field">
                  <label htmlFor="x-status">Status</label>
                  <select id="x-status" className="input" value={x.status} onChange={(e) => void save({ status: e.target.value as Experiment['status'] })}>
                    {EXPERIMENT_STATUSES.map((s) => (
                      <option key={s}>{s}</option>
                    ))}
                  </select>
                </div>
                <div className="field">
                  <label htmlFor="x-date">Planned date</label>
                  <input id="x-date" className="input" type="date" value={x.planned_date ?? ''} onChange={(e) => void save({ planned_date: e.target.value || null })} />
                </div>
                <div className="field">
                  <label htmlFor="x-proto">Protocol</label>
                  <select id="x-proto" className="input" value={x.protocol_template_id ?? ''} onChange={(e) => void save({ protocol_template_id: e.target.value || null })}>
                    <option value="">None</option>
                    {templates.map((t) => (
                      <option key={t.templateId} value={t.templateId}>
                        {t.latest.name}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
              <div className="field">
                <label htmlFor="x-notes">Notes</label>
                <BlurInput id="x-notes" multiline value={x.notes ?? ''} onCommit={(v) => save({ notes: v || null })} />
              </div>
              <div className="actions">
                {!x.planned_date && (
                  <button className="btn" onClick={() => void save({ planned_date: today() })} disabled={busy}>
                    Plan for today
                  </button>
                )}
                <button className="btn" onClick={remove} disabled={busy}>
                  Delete experiment
                </button>
              </div>
            </div>
          ) : (
            <dl className="kv">
              <dt>Status</dt>
              <dd>{x.status}</dd>
              <dt>Planned</dt>
              <dd>{fmtDate(x.planned_date) || '—'}</dd>
              <dt>Notes</dt>
              <dd className="pre">{x.notes || '—'}</dd>
            </dl>
          )}
        </section>
      </div>
    </>
  )
}

// ------------------------------------------------------------------ inputs

/** A text field that saves when you leave it (or press Enter on one line), not on every key. */
export function BlurInput({ value, onCommit, multiline, id, className = 'input', ...rest }: { value: string; onCommit: (v: string) => unknown; multiline?: boolean; id?: string; className?: string; placeholder?: string; 'aria-label'?: string }) {
  const [draft, setDraft] = useState(value)
  const [focused, setFocused] = useState(false)
  const shown = focused ? draft : value
  const commit = () => {
    setFocused(false)
    if (draft !== value) void onCommit(draft)
  }
  const common = {
    id,
    className,
    value: shown,
    onFocus: () => {
      setDraft(value)
      setFocused(true)
    },
    onBlur: commit,
    ...rest,
  }
  return multiline ? (
    <textarea {...common} rows={4} onChange={(e) => setDraft(e.target.value)} />
  ) : (
    <input {...common} onChange={(e) => setDraft(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && (e.currentTarget as HTMLInputElement).blur()} />
  )
}
