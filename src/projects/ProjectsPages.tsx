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
  projectTree,
  subtreeIds,
  toExperiment,
  toProject,
  type Experiment,
  type Project,
} from '../domain/projects'
import { groupTemplates, toVersion, type ProtocolVersion } from '../domain/protocols'
import { describeRule, eventRow, planExperiment, today } from '../domain/calendar'
import { useEvents } from '../plan/usePlan'
import { useAction } from '../lib/useAction'
import { Empty, PageHead } from '../pages/Page'
import { useCanAuthor, useRecords, useStorage } from '../storage/StorageProvider'
import { isOpen } from '../domain/runs'
import { useRuns } from '../runs/useRuns'
import { newTask, sortTasks, taskRow, toggleTask, toTask, type Task } from '../domain/tasks'
import { SidePanel, Tabs } from '../shell/SidePanel'
import { startRun } from '../runs/startRun'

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

/** The form for a new project or sub-project, used on the list and in the side panel. */
function NewProjectForm({ parent, onDone }: { parent: Project | null; onDone: (p: Project) => void }) {
  const { storage } = useStorage()
  const { all } = useProjects()
  const [name, setName] = useState('')
  const [colour, setColour] = useState(parent?.colour ?? SWATCHES[0])
  const [due, setDue] = useState('')
  const { busy, error, run } = useAction()
  const code = nextProjectCode(all, parent)
  const create = (e: FormEvent) => {
    e.preventDefault()
    if (!name.trim()) return
    void run(async () => {
      const p: Project = { id: crypto.randomUUID(), parent_id: parent?.id ?? null, code, name: name.trim(), colour, status: 'active', due_date: due || null, notes: null }
      await storage.save('projects', projectRow(p))
      onDone(p)
    })
  }
  return (
    <form className="stack" onSubmit={create} aria-label={parent ? 'New sub-project' : 'New project'}>
      {error && <p className="error" role="alert">{error}</p>}
      <div className="eyebrow">
        {parent ? `Sub-project of ${parent.code} ${parent.name}` : 'New project'} · code {code}
      </div>
      <div className="field">
        <label htmlFor="np-name">Name</label>
        <input id="np-name" className="input" value={name} onChange={(e) => setName(e.target.value)} autoFocus placeholder={parent ? 'e.g. Knock-out lines' : 'e.g. PfEMP1 knock-outs'} />
      </div>
      <div className="field">
        <label>Colour</label>
        <Swatches value={colour} onChange={setColour} />
      </div>
      <div className="field">
        <label htmlFor="np-due">Due date (optional)</label>
        <input id="np-due" className="input" type="date" value={due} onChange={(e) => setDue(e.target.value)} />
      </div>
      <div className="actions">
        <button className="btn primary" disabled={busy || !name.trim()}>
          {parent ? 'Create sub-project' : 'Create project'}
        </button>
      </div>
    </form>
  )
}

export function ProjectsPage() {
  const { storage } = useStorage()
  const { canAuthor, reason } = useCanAuthor()
  const { live } = useProjects()
  const experiments = useExperiments().live
  const [adding, setAdding] = useState(false)
  const navigate = useNavigate()
  const tree = projectTree(live)

  return (
    <>
      <PageHead
        crumb="Projects"
        title="Projects & experiments"
        actions={
          canAuthor ? (
            <button className="btn primary" onClick={() => setAdding(true)}>
              New project
            </button>
          ) : null
        }
      />
      <div className="page">
        {!canAuthor && reason && storage.role === 'master' && <p className="notice">{reason}</p>}
        {live.length === 0 ? (
          <Empty title="No projects yet">
            {storage.role === 'master'
              ? 'Create a project, then sub-projects and experiments inside it. Codes are handed out for you: project 1, sub-project 1.1, experiments 1.1-1, 1.1-2.'
              : 'Projects you create on the Mac appear here.'}
          </Empty>
        ) : (
          <section className="section rule-top" aria-label="Projects">
            {tree.map(({ project: p, depth }) => {
              const n = experiments.filter((e) => e.project_id === p.id).length
              return (
                <Link className={`row link${depth ? ' sub' : ''}`} style={{ paddingLeft: depth * 22 }} key={p.id} to={`/projects/${p.id}`}>
                  {depth > 0 && <span className="branch" aria-hidden="true">└</span>}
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
      {adding && (
        <SidePanel title="New project" onClose={() => setAdding(false)}>
          <NewProjectForm parent={null} onDone={(p) => (setAdding(false), navigate(`/projects/${p.id}`))} />
        </SidePanel>
      )}
    </>
  )
}

// ------------------------------------------------------------------ project

type ProjectTab = 'overview' | 'experiments'

export function ProjectPage() {
  const { id } = useParams()
  const { storage } = useStorage()
  const { canAuthor } = useCanAuthor()
  const { live } = useProjects()
  const experiments = useExperiments()
  const templates = useTemplates()
  const tasks = useRecords('tasks').map((r) => toTask(r.data))
  const runs = useRuns()
  const project = live.find((p) => p.id === id)
  const [tab, setTab] = useState<ProjectTab>('overview')
  const [panel, setPanel] = useState<'edit' | 'sub' | null>(null)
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

  const ancestors: Project[] = []
  for (let p = live.find((x) => x.id === project.parent_id); p; p = live.find((x) => x.id === p!.parent_id)) ancestors.unshift(p)
  const children = live.filter((p) => p.parent_id === project.id).sort((a, b) => compareCodes(a.code, b.code))
  const tree = subtreeIds(live, project.id)
  const own = experiments.live.filter((e) => e.project_id === project.id)
  const all = experiments.live.filter((e) => tree.has(e.project_id))
  const save = (patch: Partial<Project>) => run(() => storage.save('projects', projectRow({ ...project, ...patch })))
  const remove = () => {
    if (own.length || children.length) return
    if (!confirm(`Delete project ${project.code} “${project.name}”?`)) return
    void run(async () => {
      await storage.save('projects', projectRow({ ...project, deleted_at: new Date().toISOString() }))
      navigate(project.parent_id ? `/projects/${project.parent_id}` : '/projects')
    })
  }

  return (
    <>
      <PageHead
        crumb={['Projects', ...ancestors.map((a) => `${a.code} ${a.name}`)].join(' / ')}
        title={project.name}
        actions={
          <span className="actions tight" style={{ paddingTop: 0 }}>
            <Chip colour={project.colour} label={project.code} />
            {canAuthor && (
              <button className="btn" onClick={() => setPanel('edit')}>
                Edit project
              </button>
            )}
          </span>
        }
      />
      <Tabs<ProjectTab>
        tabs={[
          { id: 'overview', label: 'Overview' },
          { id: 'experiments', label: 'Experiments', count: all.length },
        ]}
        value={tab}
        onChange={setTab}
      />
      <div className="page wide">
        {error && <p className="error" role="alert">{error}</p>}
        {tab === 'overview' ? (
          <Overview project={project} children={children} experiments={all} templates={templates} tasks={tasks.filter((t) => t.project_id && tree.has(t.project_id))} runs={runs.filter((r) => all.some((e) => e.id === r.run.experiment_ref))} projects={live} onNewSub={() => setPanel('sub')} onSaveNotes={(notes) => save({ notes })} />
        ) : (
          <ExperimentsList project={project} projects={live} experiments={all} templates={templates} />
        )}
      </div>
      {panel === 'edit' && (
        <SidePanel title={`Edit ${project.code}`} onClose={() => setPanel(null)}>
          <div className="stack">
            <div className="field">
              <label htmlFor="p-name">Name</label>
              <BlurInput id="p-name" value={project.name} onCommit={(v) => v.trim() && save({ name: v.trim() })} />
            </div>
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
            <p className="hint">Changes are saved as you go.</p>
            <div className="actions">
              <button className="btn" onClick={remove} disabled={busy || own.length > 0 || children.length > 0} title={own.length || children.length ? 'Delete its experiments and sub-projects first' : undefined}>
                Delete project
              </button>
            </div>
            {(own.length > 0 || children.length > 0) && <p className="hint">A project can be deleted once it has no experiments or sub-projects.</p>}
          </div>
        </SidePanel>
      )}
      {panel === 'sub' && (
        <SidePanel title="New sub-project" onClose={() => setPanel(null)}>
          <NewProjectForm parent={project} onDone={(p) => (setPanel(null), navigate(`/projects/${p.id}`))} />
        </SidePanel>
      )}
    </>
  )
}

/** Bento overview: what's next, what's open, what's in it. */
function Overview({
  project,
  children,
  experiments,
  templates,
  tasks,
  runs,
  projects,
  onNewSub,
  onSaveNotes,
}: {
  project: Project
  children: Project[]
  experiments: Experiment[]
  templates: ReturnType<typeof useTemplates>
  tasks: Task[]
  runs: ReturnType<typeof useRuns>
  projects: Project[]
  onNewSub: () => void
  onSaveNotes: (notes: string | null) => unknown
}) {
  const { storage } = useStorage()
  const { canAuthor } = useCanAuthor()
  const { run } = useAction()
  const navigate = useNavigate()
  const [todo, setTodo] = useState('')
  const t0 = today()
  const upcoming = experiments.filter((e) => e.status === 'planned' || e.status === 'running').sort((a, b) => (a.planned_date ?? '9999').localeCompare(b.planned_date ?? '9999') || compareCodes(a.code, b.code))
  const next = upcoming.find((e) => e.status === 'running') ?? upcoming[0]
  const nextTemplate = next && templates.find((t) => t.templateId === next.protocol_template_id)
  const counts = { planned: 0, running: 0, done: 0, cancelled: 0 } as Record<string, number>
  for (const e of experiments) counts[e.status]++
  const daysLeft = project.due_date ? Math.round((Date.parse(`${project.due_date}T12:00:00`) - Date.parse(`${t0}T12:00:00`)) / 86400000) : null
  const used = [...new Set(experiments.map((e) => e.protocol_template_id).filter(Boolean))].map((id) => templates.find((t) => t.templateId === id)).filter((t): t is NonNullable<typeof t> => !!t)
  const codeOf = (e: Experiment) => projects.find((p) => p.id === e.project_id)

  const addTodo = (e: FormEvent) => {
    e.preventDefault()
    if (!todo.trim()) return
    const t = newTask(todo, project.id)
    setTodo('')
    void run(() => storage.save('tasks', taskRow(t)))
  }

  return (
    <div className="bento">
      <section className="tile t-next">
        <div className="eyebrow">Next up</div>
        {next ? (
          <>
            <div className="next-date num">{next.planned_date ? fmtDate(next.planned_date) : 'No date yet'}</div>
            <Link to={`/experiments/${next.id}`} className="next-name">
              <Chip colour={codeOf(next)?.colour ?? project.colour} label={next.code} /> {next.name}
            </Link>
            <div className="muted">{nextTemplate ? `${nextTemplate.latest.name}${nextTemplate.runnable ? ` · v${nextTemplate.runnable.version_no} ready` : ' · not locked yet'}` : 'No protocol chosen'}</div>
            {nextTemplate?.runnable && (
              <div className="actions">
                <button
                  className="btn primary"
                  onClick={() =>
                    void run(async () => {
                      const r = await startRun(storage, nextTemplate.runnable!, next, canAuthor)
                      navigate(`/runs/${r.id}`)
                    })
                  }
                >
                  Start run
                </button>
              </div>
            )}
          </>
        ) : (
          <p className="muted">Nothing planned. Add an experiment under Experiments.</p>
        )}
      </section>

      <section className="tile t-stats">
        <div className="eyebrow">Status</div>
        <div className="stats">
          {(['planned', 'running', 'done'] as const).map((k) => (
            <div key={k}>
              <span className="num big-num">{counts[k]}</span>
              <span className="eyebrow">{k}</span>
            </div>
          ))}
        </div>
        {daysLeft !== null && (
          <p className={daysLeft < 0 ? 'error' : 'strong'}>
            {daysLeft < 0 ? `${-daysLeft} days overdue` : daysLeft === 0 ? 'Due today' : `${daysLeft} days to the due date (${fmtDate(project.due_date)})`}
          </p>
        )}
      </section>

      <section className="tile t-exps">
        <div className="eyebrow">Experiments</div>
        {experiments.length === 0 && <p className="muted">None yet.</p>}
        {experiments.slice(0, 8).map((x) => (
          <Link className="row link" key={x.id} to={`/experiments/${x.id}`}>
            <b>{x.code}</b>
            <span className="grow ellipsis">{x.name}</span>
            <span className={`tag ${STATUS_TAG[x.status]}`}>{x.status}</span>
          </Link>
        ))}
        {experiments.length > 8 && <p className="hint">+ {experiments.length - 8} more under Experiments</p>}
      </section>

      <section className="tile t-todo">
        <div className="eyebrow">To-dos</div>
        {sortTasks(tasks)
          .filter((t) => !t.done || (t.done_at && Date.now() - Date.parse(t.done_at) < 86400000))
          .map((t) => (
            <label key={t.id} className={`check todo${t.done ? ' done' : ''}`}>
              <input type="checkbox" checked={t.done} onChange={() => void run(() => storage.save('tasks', taskRow(toggleTask(t))))} />
              <span className="grow">{t.title}</span>
              {t.due && <span className="muted num">{fmtDate(t.due)}</span>}
            </label>
          ))}
        <form onSubmit={addTodo} className="todo-add">
          <input className="input sm" placeholder="Add a to-do and press Enter" aria-label="New to-do" value={todo} onChange={(e) => setTodo(e.target.value)} />
        </form>
      </section>

      <section className="tile t-notes">
        <div className="eyebrow">Notes</div>
        {canAuthor ? (
          <BlurInput multiline className="input notes-input" aria-label="Project notes" placeholder="Aims, contacts, links, anything…" value={project.notes ?? ''} onCommit={(v) => onSaveNotes(v || null)} />
        ) : (
          <p className="pre">{project.notes || '—'}</p>
        )}
      </section>

      <section className="tile t-subs">
        <div className="eyebrow">Sub-projects</div>
        {children.length === 0 && <p className="muted">None.</p>}
        {children.map((c) => (
          <Link className="row link" key={c.id} to={`/projects/${c.id}`}>
            <Chip colour={c.colour} label={c.code} />
            <span className="grow ellipsis">{c.name}</span>
          </Link>
        ))}
        {canAuthor && (
          <div>
            <button className="linkbtn" onClick={onNewSub}>
              + New sub-project
            </button>
          </div>
        )}
      </section>

      <section className="tile t-protos">
        <div className="eyebrow">Protocols used</div>
        {used.length === 0 && <p className="muted">None yet.</p>}
        {used.map((t) => (
          <Link className="row link" key={t.templateId} to={`/protocols/${t.templateId}`}>
            <span className="grow ellipsis">{t.latest.name}</span>
            {t.runnable ? <span className="tag ok">v{t.runnable.version_no}</span> : <span className="tag idle">draft</span>}
          </Link>
        ))}
      </section>

      <section className="tile t-runs">
        <div className="eyebrow">Recent runs</div>
        {runs.length === 0 && <p className="muted">No runs yet.</p>}
        {runs.slice(0, 5).map(({ run: r, state }) => {
          const x = experiments.find((e) => e.id === r.experiment_ref)
          return (
            <Link className="row link" key={r.id} to={`/runs/${r.id}`}>
              <b>{x?.code}</b>
              <span className="grow ellipsis">{fmtDate(r.started_at.slice(0, 10))}</span>
              {state.notes.some((n) => n.kind === 'deviation') && <span className="tag warn">dev</span>}
              <span className={`tag ${isOpen(r) ? 'live' : r.status === 'finished' ? 'ok' : 'warn'}`}>{r.status}</span>
            </Link>
          )
        })}
      </section>
    </div>
  )
}

/** All experiments of a project and its sub-projects, with the add row. */
function ExperimentsList({ project, projects, experiments, templates }: { project: Project; projects: Project[]; experiments: Experiment[]; templates: ReturnType<typeof useTemplates> }) {
  const { storage } = useStorage()
  const { canAuthor } = useCanAuthor()
  const allExps = useExperiments().all
  const [expName, setExpName] = useState('')
  const [expDate, setExpDate] = useState('')
  const [expProtocol, setExpProtocol] = useState('')
  const [target, setTarget] = useState(project.id)
  const { busy, error, run } = useAction()
  const tree = projectTree(projects).filter(({ project: p }) => subtreeIds(projects, project.id).has(p.id))
  const targetProject = projects.find((p) => p.id === target) ?? project
  const nextCode = nextExperimentCode(targetProject.code, allExps.filter((x) => x.project_id === targetProject.id))

  const add = (e: FormEvent) => {
    e.preventDefault()
    if (!expName.trim()) return
    const x: Experiment = {
      id: crypto.randomUUID(),
      project_id: targetProject.id,
      code: nextCode,
      name: expName.trim(),
      status: 'planned',
      planned_date: expDate || null,
      protocol_template_id: expProtocol || null,
      notes: null,
    }
    setExpName('')
    void run(() => storage.save('experiments', experimentRow(x)))
  }

  return (
    <section className="section">
      {error && <p className="error" role="alert">{error}</p>}
      {tree.map(({ project: p }) => {
        const list = experiments.filter((e) => e.project_id === p.id)
        if (!list.length && p.id !== project.id) return null
        return (
          <div key={p.id} className="exp-group">
            {tree.length > 1 && (
              <div className="exp-group-head">
                <Chip colour={p.colour} label={p.code} /> <span className="strong">{p.name}</span>
              </div>
            )}
            {list.length === 0 && <div className="row muted">No experiments yet.</div>}
            {list.map((x) => {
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
          </div>
        )
      })}
      {canAuthor && (
        <form className="addrow" onSubmit={add} aria-label="New experiment">
          <span className="eyebrow">{nextCode}</span>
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
          {tree.length > 1 ? (
            <select className="input" aria-label="In project" value={target} onChange={(e) => setTarget(e.target.value)}>
              {tree.map(({ project: p }) => (
                <option key={p.id} value={p.id}>
                  {p.code} {p.name}
                </option>
              ))}
            </select>
          ) : (
            <span />
          )}
          <button className="btn primary" disabled={busy || !expName.trim()}>
            Add
          </button>
        </form>
      )}
    </section>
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
        <PlanDays experiment={x} version={template?.runnable ?? template?.latest ?? null} canAuthor={canAuthor} />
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

/**
 * Puts an experiment on the calendar: one entry for the planned day, plus one
 * for each day marker in the protocol, offset from it. Re-planning replaces
 * the entries it made before, so it can be pressed twice without piling up.
 */
function PlanDays({ experiment, version, canAuthor }: { experiment: Experiment; version: ProtocolVersion | null; canAuthor: boolean }) {
  const { storage } = useStorage()
  const { busy, error, run } = useAction()
  const events = useEvents()
  const mine = events.filter((e) => e.experiment_ref === experiment.id && !e.deleted_at)
  const labels = useMemo(() => (version?.modules ?? []).filter((m) => m.type === 'day').map((m) => (m as { label: string }).label || 'Day'), [version])

  const plan = () =>
    run(async () => {
      const { events: made, replaces } = planExperiment(experiment, labels, events)
      for (const old of replaces) await storage.save('calendar_events', eventRow({ ...old, deleted_at: new Date().toISOString() }))
      for (const e of made) await storage.save('calendar_events', eventRow(e))
    })

  return (
    <section className="section" aria-labelledby="s-plan">
      <div className="row-between">
        <h2 className="h2" id="s-plan">
          Calendar
        </h2>
        <Link className="hint" to="/plan">
          Open the calendar →
        </Link>
      </div>
      {error && <p className="error" role="alert">{error}</p>}
      {mine.length === 0 ? (
        <div className="row muted">Not on the calendar yet.</div>
      ) : (
        mine
          .slice()
          .sort((a, b) => a.day.localeCompare(b.day))
          .map((e) => (
            <div className="row" key={e.id}>
              <span className="num">{e.day}</span>
              <span className="grow">{e.title}</span>
              {e.rrule && <span className="muted">{describeRule(e.rrule)}</span>}
            </div>
          ))
      )}
      {canAuthor && (
        <div className="actions">
          <button className="btn" disabled={busy || !experiment.planned_date} onClick={() => void plan()}>
            {mine.length ? 'Re-plan these days' : 'Put on the calendar'}
          </button>
        </div>
      )}
      <p className="hint">
        {!experiment.planned_date
          ? 'Give the experiment a planned date first.'
          : labels.length
            ? `${labels.length} day marker${labels.length === 1 ? '' : 's'} in the protocol: ${labels.join(', ')}.`
            : 'The protocol has no day markers, so this plans the one day.'}
      </p>
    </section>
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
