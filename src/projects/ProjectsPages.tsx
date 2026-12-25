import { COMPUTER } from '../lib/platform'
import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react'
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { SWATCHES } from '../domain/modules'
import {
  compareCodes,
  EXPERIMENT_STATUSES,
  experimentRow,
  nextProjectCode,
  showCode,
  PROJECT_STATUSES,
  projectRow,
  projectTree,
  listProjects,
  PROJECT_SORTS,
  type ProjectFilter,
  type ProjectSort,
  subtreeIds,
  toExperiment,
  toProject,
  type Experiment,
  type Project,
} from '../domain/projects'
import { groupTemplates, toVersion } from '../domain/protocols'
import { today } from '../domain/calendar'
import { useAction } from '../lib/useAction'
import { useShown } from '../lib/useShown'
import { Empty, PageHead } from '../pages/Page'
import { useCanAuthor, useCanWrite, useOther, useRecords, useStorage } from '../storage/StorageProvider'
import { Shared, SharedStrip } from '../sharing/Shared'
import { ShareButton } from '../sharing/ShareDialog'
import { SharedProjects } from '../sharing/SharedPage'
import { isOpen } from '../domain/runs'
import { useRuns } from '../runs/useRuns'
import { newTask, sortTasks, taskRow, toggleTask, toTask, type Task } from '../domain/tasks'
import { SidePanel, Tabs } from '../shell/SidePanel'
import { PinButton } from '../shell/PinButton'
import { useOpenTab } from '../shell/tabs'
import { startRun } from '../runs/startRun'
import { experimentDoc } from '../export/document'
import { toPlainText } from '../export/render'
import { RichText } from '../notes/RichText'
import { ExportButton } from '../export/ExportPanel'
import { SheetButton } from '../export/SheetButton'
import { sheetDoc } from '../export/sheet'
import { Editor } from '../notes/Editor'
import { GelSourcesProvider } from '../notes/RichEditor'
import { offersOf, RunSettingsFields } from '../experiments/RunSettings'
import { Attachments, useAttachments } from '../experiments/Attachments'
import { useNotes } from '../notes/NotesPages'
import { newNote, noteRow, noteTitle } from '../domain/notes'
import { ExperimentCalcs } from '../experiments/ExperimentCalcs'
import { RunOutputsSheet, useUndecidedOutputs } from '../samples/RunOutputs'
import { ExperimentTimeline } from '../experiments/ExperimentPlan'
import { ExperimentBuilder } from '../experiments/ExperimentBuilder'
import { EverythingUsed } from '../experiments/EverythingUsed'
import { blocksOf, versionsOf } from '../domain/experimentBuild'
import { experimentProtocols } from '../domain/projects'
import { ExperimentCultures } from '../cultures/ExperimentCultures'
import { ExperimentMice } from '../mice/ExperimentMice'
import { SignatureSection } from '../experiments/Signature'
import { OFFLOAD_AFTER_DAYS, OFFLOADED_MESSAGE } from '../storage/offload'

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

const same = (code: string) => code

export function useProjects() {
  const number = useOther()?.number ?? same
  const all = useRecords('projects', { includeDeleted: true }).map((r) => toProject({ ...r.data, code: number(String(r.data.code ?? '')) }))
  return { all, live: all.filter((p) => !p.deleted_at).sort((a, b) => compareCodes(a.code, b.code)) }
}

export function useExperiments() {
  const number = useOther()?.number ?? same
  const all = useRecords('experiments', { includeDeleted: true }).map((r) => toExperiment({ ...r.data, code: number(String(r.data.code ?? '')) }))
  return { all, live: all.filter((e) => !e.deleted_at).sort((a, b) => compareCodes(a.code, b.code)) }
}

export function useTemplates() {
  const versions = useRecords('protocol_versions', { lab: true, shared: true })
  const owner = useOther()?.owner
  // On somebody else's page: theirs and the lab's. They cannot see your own.
  return useMemo(() => groupTemplates(versions.filter((r) => !owner || r.owner === owner || r.lab).map((r) => toVersion(r.data))), [versions, owner])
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
        {parent ? `Sub-project of ${showCode(parent.code)} ${parent.name}` : 'New project'} · code {showCode(code)}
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
  const [search, setSearch] = useState('')
  const [filter, setFilter] = useState<ProjectFilter>('all')
  const [sort, setSort] = useState<ProjectSort>('code')
  const tree = listProjects(live, experiments, { search, filter, sort }, today())

  return (
    <>
      <PageHead
        crumb="Projects"
        title="Projects"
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
              : `Projects you create on the ${COMPUTER} appear here.`}
          </Empty>
        ) : (
          <section className="section" aria-label="Projects">
            <div className="filters">
              <div className="filterbar">
                <input className="input sm grow" type="search" placeholder="Search name, number or notes" aria-label="Search projects" value={search} onChange={(e) => setSearch(e.target.value)} />
                <select className="input sm" aria-label="Show" value={filter} onChange={(e) => setFilter(e.target.value as ProjectFilter)}>
                  <option value="all">All projects</option>
                  <option value="open">Not done</option>
                  <option value="active">Active</option>
                  <option value="paused">Paused</option>
                  <option value="done">Done</option>
                </select>
                <select className="input sm" aria-label="Sort projects" value={sort} onChange={(e) => setSort(e.target.value as ProjectSort)}>
                  {PROJECT_SORTS.map((o) => (
                    <option key={o.id} value={o.id}>
                      Sort: {o.label}
                    </option>
                  ))}
                </select>
              </div>
            </div>
            <div className="rule-top">
            {tree.length === 0 && <div className="row muted">Nothing matches.</div>}
            {tree.map(({ project: p, depth }) => {
              const n = experiments.filter((e) => e.project_id === p.id).length
              return (
                <Link className={`row link${depth ? ' sub' : ''}`} style={{ paddingLeft: depth * 22 }} key={p.id} to={`/projects/${p.id}`}>
                  {depth > 0 && <span className="branch" aria-hidden="true">└</span>}
                  <Chip colour={p.colour} label={showCode(p.code)} />
                  <span className="grow strong">{p.name}</span>
                  {p.offloaded_at && (
                    <span className="tag idle" title={storage.role === 'viewer' ? OFFLOADED_MESSAGE : 'Out of the cloud: only on this computer until something in it changes'}>
                      {storage.role === 'viewer' ? 'Offloaded' : 'Desktop only'}
                    </span>
                  )}
                  <span className={`tag ${STATUS_TAG[p.status]}`}>{p.status}</span>
                  <span className="end muted num nowrap">
                    {p.offloaded_at && storage.role === 'viewer' ? '' : `${n} exp`}
                    {p.due_date ? ` · due ${fmtDate(p.due_date)}` : ''}
                  </span>
                </Link>
              )
            })}
            </div>
          </section>
        )}
        <SharedProjects />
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
  return (
    <Shared kind="projects" id={id}>
      <ProjectView id={id} />
    </Shared>
  )
}

function ProjectView({ id }: { id: string | undefined }) {
  const other = useOther()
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
    if (!confirm(`Delete project ${showCode(project.code)} “${project.name}”?`)) return
    void run(async () => {
      await storage.save('projects', projectRow({ ...project, deleted_at: new Date().toISOString() }))
      navigate(project.parent_id ? `/projects/${project.parent_id}` : '/projects')
    })
  }

  return (
    <>
      <PageHead
        crumb={['Projects', ...ancestors.map((a) => `${showCode(a.code)} ${a.name}`)].join(' / ')}
        title={project.name}
        actions={
          <span className="actions tight" style={{ paddingTop: 0 }}>
            {project.handed_from && <span className="tag outline">From {project.handed_from}</span>}
            <Chip colour={project.colour} label={showCode(project.code)} />
            {!other && <PinButton kind="project" id={project.id} />}
            <ShareButton kind="project" id={project.id} title={project.name} />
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
        <SharedStrip kind="project" id={project.id} />
        {project.offloaded_at && !other && <OffloadedNotice project={project} />}
        {tab === 'overview' ? (
          <Overview project={project} children={children} experiments={all} templates={templates} tasks={tasks.filter((t) => t.project_id && tree.has(t.project_id))} runs={runs.filter((r) => all.some((e) => e.id === r.run.experiment_ref))} projects={live} onNewSub={() => setPanel('sub')} onSaveNotes={(notes) => save({ notes })} />
        ) : (
          <ExperimentsList project={project} projects={live} experiments={all} templates={templates} />
        )}
      </div>
      {panel === 'edit' && (
        <SidePanel title={`Edit ${showCode(project.code)}`} onClose={() => setPanel(null)}>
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
            {!other && <div className="actions">
              <button className="btn" onClick={remove} disabled={busy || own.length > 0 || children.length > 0} title={own.length || children.length ? 'Delete its experiments and sub-projects first' : undefined}>
                Delete project
              </button>
            </div>}
            {!other && (own.length > 0 || children.length > 0) && <p className="hint">A project can be deleted once it has no experiments or sub-projects.</p>}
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
  const other = useOther()
  const { run } = useAction()
  const navigate = useNavigate()
  const openTab = useOpenTab()
  const [todo, setTodo] = useState('')
  const [todoDue, setTodoDue] = useState('')
  const t0 = today()
  const upcoming = experiments.filter((e) => e.status === 'planned' || e.status === 'running').sort((a, b) => (a.planned_date ?? '9999').localeCompare(b.planned_date ?? '9999') || compareCodes(a.code, b.code))
  const next = upcoming.find((e) => e.status === 'running') ?? upcoming[0]
  const nextTemplate = next && templates.find((t) => t.templateId === next.protocol_template_id)
  const counts = { planned: 0, running: 0, done: 0, cancelled: 0 } as Record<string, number>
  for (const e of experiments) counts[e.status]++
  const daysLeft = project.due_date ? Math.round((Date.parse(`${project.due_date}T12:00:00`) - Date.parse(`${t0}T12:00:00`)) / 86400000) : null
  // The status bar: three widths that add up to the whole, or an empty rail.
  const pct = (n: number) => (experiments.length ? (n * 100) / experiments.length : 0)
  const used = [...new Set(experiments.map((e) => e.protocol_template_id).filter(Boolean))].map((id) => templates.find((t) => t.templateId === id)).filter((t): t is NonNullable<typeof t> => !!t)
  const codeOf = (e: Experiment) => projects.find((p) => p.id === e.project_id)

  const addTodo = (e: FormEvent) => {
    e.preventDefault()
    if (!todo.trim()) return
    const t = newTask(todo, project.id, todoDue || null)
    setTodo('')
    setTodoDue('')
    void run(() => storage.save('tasks', taskRow(t)))
  }
  // The same to-dos the To-do page shows for this project (sub-projects
  // included): open ones, plus anything ticked off in the last day so a
  // mis-tick can be undone.
  const TODO_ROWS = 8
  const todoList = sortTasks(tasks).filter((t) => !t.done || (t.done_at && Date.now() - Date.parse(t.done_at) < 86400000))
  const openTodos = tasks.filter((t) => !t.done)
  const lateTodos = openTodos.filter((t) => t.due && t.due < t0).length
  const subOf = (t: Task) => (t.project_id && t.project_id !== project.id ? projects.find((p) => p.id === t.project_id) : undefined)

  return (
    <div className="ov">
      {/* V2.12.0: status reads as a bar across the top, not a box in the
          corner: how many experiments are where, how far along the project
          is, and how long is left. */}
      <div className="ov-status">
        <div className="ov-figs">
          {(['planned', 'running', 'done'] as const).map((k) => (
            <div key={k} className="ov-fig">
              <span className="num big-num">{counts[k]}</span>
              <span className="eyebrow">{k}</span>
            </div>
          ))}
          <div className="ov-fig">
            <span className="num big-num">{children.length}</span>
            <span className="eyebrow">sub-projects</span>
          </div>
        </div>
        <div className="ov-bar-wrap">
          <div className="ov-bar" role="img" aria-label={`${counts.done} of ${experiments.length} experiments done`}>
            <i className="done" style={{ width: `${pct(counts.done)}%` }} />
            <i className="running" style={{ width: `${pct(counts.running)}%` }} />
            <i className="planned" style={{ width: `${pct(counts.planned)}%` }} />
          </div>
          <div className="ov-due">
            <span className={`tag ${project.status === 'active' ? 'live' : project.status === 'done' ? 'ok' : 'idle'}`}>{project.status}</span>
            {daysLeft !== null ? (
              <span className={daysLeft < 0 ? 'late strong' : 'muted'}>
                {daysLeft < 0 ? `${-daysLeft} days overdue` : daysLeft === 0 ? 'Due today' : `${daysLeft} days left`} · {fmtDate(project.due_date)}
              </span>
            ) : (
              <span className="muted">No due date</span>
            )}
          </div>
        </div>
      </div>

      <div className="ov-cols">
        <div className="ov-main">
          {/* The one box that really is separate: what you would start now. */}
          <section className="tile t-next">
            <div className="eyebrow">Next up</div>
            {next ? (
              <>
                <div className="next-date num">{next.planned_date ? fmtDate(next.planned_date) : 'No date yet'}</div>
                <Link to={`/experiments/${next.id}`} className="next-name">
                  <Chip colour={codeOf(next)?.colour ?? project.colour} label={showCode(next.code)} /> {next.name}
                </Link>
                <div className="muted">{nextTemplate ? `${nextTemplate.latest.name}${nextTemplate.runnable ? ` · v${nextTemplate.runnable.version_no} ready` : ' · not locked yet'}` : 'No protocol chosen'}</div>
                {nextTemplate?.runnable && !other && (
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

          <section className="ov-region" aria-label="To-dos">
            <div className="ov-head">
              <h2 className="h3">To-dos</h2>
              <span className="muted small num">
                {openTodos.length} open{lateTodos ? <b className="late"> · {lateTodos} overdue</b> : null}
              </span>
              {!other && (
                <button className="btn sm" onClick={() => openTab(`/todos?project=${encodeURIComponent(project.id)}`, 'To-dos')} title="Opens the To-do page in a new tab, filtered to this project">
                  Open in To-dos ↗
                </button>
              )}
            </div>
            {todoList.length === 0 && <p className="muted">Nothing to do yet.</p>}
            <div className="t-todo-list">
              {todoList.slice(0, TODO_ROWS).map((t) => {
                const sub = subOf(t)
                return (
                  <label key={t.id} className={`check todo${t.done ? ' done' : ''}`}>
                    <input type="checkbox" checked={t.done} disabled={!!other} onChange={() => void run(() => storage.save('tasks', taskRow(toggleTask(t))))} />
                    <span className="grow">
                      {t.title}
                      {sub && <span className="muted small"> · {showCode(sub.code)}</span>}
                    </span>
                    {t.due && <span className={`num small ${!t.done && t.due < t0 ? 'late' : 'muted'}`}>{fmtDate(t.due)}</span>}
                  </label>
                )
              })}
            </div>
            {todoList.length > TODO_ROWS && !other && (
              <button className="linkbtn" onClick={() => openTab(`/todos?project=${encodeURIComponent(project.id)}`, 'To-dos')}>
                + {todoList.length - TODO_ROWS} more in To-dos
              </button>
            )}
            {!other && (
              <form onSubmit={addTodo} className="t-todo-add">
                <input className="input sm" placeholder="Add a to-do and press Enter" aria-label="New to-do" value={todo} onChange={(e) => setTodo(e.target.value)} />
                <input className="input sm num" type="date" aria-label="Due date" title="Due date (optional)" value={todoDue} onChange={(e) => setTodoDue(e.target.value)} />
                <button className="btn sm" disabled={!todo.trim()}>
                  Add
                </button>
              </form>
            )}
          </section>

          <ProjectNotes project={project} experiments={experiments} onSaveNotes={onSaveNotes} />
        </div>

        <div className="ov-side">
          {/* What is in the project: the experiments, and the sub-projects
              they are filed under, read as one thing rather than two boxes. */}
          <section className="ov-region">
            <div className="ov-head">
              <h2 className="h3">In this project</h2>
              <span className="muted small num">{experiments.length} exp</span>
            </div>
            {experiments.length === 0 && <p className="muted">No experiments yet.</p>}
            {experiments.slice(0, 8).map((x) => (
              <Link className="row link" key={x.id} to={`/experiments/${x.id}`}>
                <b>{showCode(x.code)}</b>
                <span className="grow ellipsis">{x.name}</span>
                <span className={`tag ${STATUS_TAG[x.status]}`}>{x.status}</span>
              </Link>
            ))}
            {experiments.length > 8 && <p className="hint">+ {experiments.length - 8} more under Experiments</p>}
            <div className="ov-sub">
              <div className="eyebrow">Sub-projects</div>
              {children.length === 0 && <p className="muted">None.</p>}
              {children.map((c) => (
                <Link className="row link" key={c.id} to={`/projects/${c.id}`}>
                  <Chip colour={c.colour} label={showCode(c.code)} />
                  <span className="grow ellipsis">{c.name}</span>
                </Link>
              ))}
              {canAuthor && !other && (
                <button className="linkbtn" onClick={onNewSub}>
                  + New sub-project
                </button>
              )}
            </div>
          </section>

          {/* Recent activity: the runs that have happened and the protocols
              they ran, together, because one explains the other. */}
          <section className="ov-region">
            <div className="ov-head">
              <h2 className="h3">Recent activity</h2>
            </div>
            {runs.length === 0 && <p className="muted">No runs yet.</p>}
            {runs.slice(0, 5).map(({ run: r, state }) => {
              const x = experiments.find((e) => e.id === r.experiment_ref)
              return (
                <Link className="row link" key={r.id} to={`/runs/${r.id}`}>
                  <b>{x ? showCode(x.code) : ''}</b>
                  <span className="grow ellipsis">{fmtDate(r.started_at.slice(0, 10))}</span>
                  {state.notes.some((n) => n.kind === 'deviation') && <span className="tag warn">dev</span>}
                  <span className={`tag ${isOpen(r) ? 'live' : r.status === 'finished' ? 'ok' : 'warn'}`}>{r.status}</span>
                </Link>
              )
            })}
            <div className="ov-sub">
              <div className="eyebrow">Protocols used</div>
              {used.length === 0 && <p className="muted">None yet.</p>}
              {used.map((t) => (
                <Link className="row link" key={t.templateId} to={`/protocols/${t.templateId}`}>
                  <span className="grow ellipsis">{t.latest.name}</span>
                  {t.runnable ? <span className="tag ok">v{t.runnable.version_no}</span> : <span className="tag idle">draft</span>}
                </Link>
              ))}
            </div>
          </section>
        </div>
      </div>
    </div>
  )
}

/**
 * Notes filed under this project, its sub-projects or any of their
 * experiments, newest first. The free-text box the tile used to hold, from
 * before notes had a tab of their own, is still shown while it has text, with
 * a button that turns it into a proper note.
 */
function ProjectNotes({ project, experiments, onSaveNotes }: { project: Project; experiments: Experiment[]; onSaveNotes: (notes: string | null) => unknown }) {
  const { storage } = useStorage()
  const { canWrite } = useCanWrite('notes')
  const { canAuthor } = useCanAuthor()
  const other = useOther()
  const { run } = useAction()
  const navigate = useNavigate()
  const projects = useProjects().live
  const tree = subtreeIds(projects, project.id)
  const exps = new Set(experiments.map((e) => e.id))
  const notes = useNotes()
    .filter((n) => !n.deleted_at && ((n.project_id && tree.has(n.project_id)) || (n.experiment_ref && exps.has(n.experiment_ref))))
    .sort((a, b) => Number(b.pinned) - Number(a.pinned) || b.edited_at.localeCompare(a.edited_at))
  const older = project.notes?.trim() ?? ''

  const create = (body = '', title = '') =>
    run(async () => {
      const n = newNote({ project_id: project.id, body, title })
      await storage.save('notes', noteRow(n))
      if (body) await onSaveNotes(null)
      navigate(`/notes/${n.id}`)
    })

  return (
    <section className="ov-region t-notes">
      <div className="ov-head">
        <h2 className="h3">Notes</h2>
        {!other && (
          <Link className="hint" to={`/notes?project=${project.id}`}>
            All in Notes →
          </Link>
        )}
      </div>
      {notes.length === 0 && !older && <p className="muted">No notes filed under this project yet.</p>}
      {notes.slice(0, 8).map((n) => {
        const x = n.experiment_ref ? experiments.find((e) => e.id === n.experiment_ref) : undefined
        return (
          <Link className="row link" key={n.id} to={`/notes/${n.id}`}>
            {n.pinned && <span aria-label="Pinned">★</span>}
            <span className="grow ellipsis">{noteTitle(n)}</span>
            {x && <b className="num small">{showCode(x.code)}</b>}
            <span className="muted small nowrap">{new Date(n.edited_at).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })}</span>
          </Link>
        )
      })}
      {notes.length > 8 && <p className="hint">+ {notes.length - 8} more in Notes</p>}
      {canWrite && (
        <div>
          <button className="linkbtn" onClick={() => void create()}>
            + New note
          </button>
        </div>
      )}
      {older && (
        <div className="older-notes">
          <div className="eyebrow">Written here before notes had their own tab</div>
          {canAuthor ? (
            <BlurInput multiline className="input notes-input" aria-label="Project notes" value={project.notes ?? ''} onCommit={(v) => onSaveNotes(v || null)} />
          ) : (
            <p className="pre">{older}</p>
          )}
          {canAuthor && canWrite && (
            <button className="linkbtn" onClick={() => void create(older, `${project.name} · notes`)}>
              Turn this into a note
            </button>
          )}
        </div>
      )}
    </section>
  )
}

/** All experiments of a project and its sub-projects. */
function ExperimentsList({ project, projects, experiments, templates }: { project: Project; projects: Project[]; experiments: Experiment[]; templates: ReturnType<typeof useTemplates> }) {
  const { canAuthor } = useCanAuthor()
  const { storage } = useStorage()
  const openTab = useOpenTab()
  const tree = projectTree(projects).filter(({ project: p }) => subtreeIds(projects, project.id).has(p.id))

  return (
    <section className="section">
      {tree.map(({ project: p }) => {
        const list = experiments.filter((e) => e.project_id === p.id)
        if (!list.length && p.id !== project.id) return null
        return (
          <div key={p.id} className="exp-group">
            {tree.length > 1 && (
              <div className="exp-group-head">
                <Chip colour={p.colour} label={showCode(p.code)} /> <span className="strong">{p.name}</span>
              </div>
            )}
            {list.length === 0 && <div className="row muted">{p.offloaded_at && storage.role === 'viewer' ? OFFLOADED_MESSAGE : 'No experiments yet.'}</div>}
            {list.map((x) => {
              const t = templates.find((t) => t.templateId === x.protocol_template_id)
              return (
                <Link className="row link" key={x.id} to={`/experiments/${x.id}`}>
                  <b>{showCode(x.code)}</b>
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
        <div className="actions">
          {/* Everything an experiment needs at the start goes on a page of its
              own, so you are not left filling the rest in afterwards. */}
          <button className="btn primary" onClick={() => openTab(`/experiments/new?project=${project.id}`, 'New experiment')}>
            New experiment
          </button>
          <Link className="btn" to="/experiments">
            All experiments
          </Link>
        </div>
      )}
    </section>
  )
}

/**
 * A project the Mac took out of the cloud (see storage/offload.ts). The phone
 * says where its experiments went; the Mac says why, and can bring it back.
 */
function OffloadedNotice({ project }: { project: Project }) {
  const { storage } = useStorage()
  const { busy, error, run } = useAction()
  if (storage.role === 'viewer') return <p className="notice" role="status">{OFFLOADED_MESSAGE}.</p>
  const since = project.offloaded_at ? fmtDate(project.offloaded_at.slice(0, 10)) : ''
  return (
    <div className="notice" role="status">
      <p style={{ margin: 0 }}>
        Out of the cloud since {since}: nothing in this project changed for {OFFLOAD_AFTER_DAYS} days, so its experiments, runs, notes and to-dos are kept only in your
        lab book folder, and the phone shows it as offloaded. Editing anything in it brings it all back.
      </p>
      {error && <p className="error" role="alert">{error}</p>}
      <div className="actions">
        <button className="btn sm" onClick={() => void run(() => storage.bringBack(project.id))} disabled={busy || !storage.folder.ready}>
          Bring back to phone
        </button>
      </div>
    </div>
  )
}

// ------------------------------------------------------------------ experiment

export function ExperimentPage() {
  const { id } = useParams()
  return (
    <Shared kind="experiments" id={id}>
      <ExperimentView id={id} />
    </Shared>
  )
}

function ExperimentView({ id }: { id: string | undefined }) {
  const other = useOther()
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
  const attachments = useAttachments(id ?? '')
  const [params, setParams] = useSearchParams()
  // What the runs made and nobody has sorted out yet (V2.14.0). The sheet
  // opens by itself the moment a run finishes (?outputs=1) and stays
  // reachable from the section below until every line has been answered.
  const { left: toSort } = useUndecidedOutputs(id, runs.map((r) => r.run))
  const sheetOpen = params.get('outputs') === '1' && toSort.length > 0
  const closeSheet = () => {
    const next = new URLSearchParams(params)
    next.delete('outputs')
    setParams(next, { replace: true })
  }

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
  // Signed: nothing on the page edits the record any more; corrections are added in the signature section.
  const signed = !!x.signed_at
  const edit = canAuthor && !signed
  const save = (patch: Partial<Experiment>) => run(() => storage.save('experiments', experimentRow({ ...x, ...patch })))
  const remove = () => {
    if (!confirm(`Delete experiment ${showCode(x.code)} “${x.name}”? Its code is not reused.`)) return
    void run(async () => {
      await storage.save('experiments', experimentRow({ ...x, deleted_at: new Date().toISOString() }))
      navigate(project ? `/projects/${project.id}` : '/projects')
    })
  }

  return (
    <>
      <PageHead
        crumb={project ? `${showCode(project.code)} ${project.name} · ${showCode(x.code)}` : showCode(x.code)}
        title={x.name}
        actions={
          <span className="actions tight" style={{ paddingTop: 0 }}>
            {project && <Chip colour={project.colour} label={showCode(x.code)} />}
            {signed && <span className="tag ok">Signed</span>}
            {!other && <PinButton kind="experiment" id={x.id} />}
            <ShareButton kind="experiment" id={x.id} title={x.name} />
          </span>
        }
      />
      <div className="page">
        {error && <p className="error" role="alert">{error}</p>}
        <SharedStrip kind="experiment" id={x.id} />
        <ExperimentBuilder x={x} templates={templates} canAuthor={edit} />
        <ExperimentTimeline x={x} canAuthor={edit} />
        <section className="section">
          <h2 className="h2">Details</h2>
          {edit ? (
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
                {!other && (
                  <button className="btn" onClick={remove} disabled={busy}>
                    Delete experiment
                  </button>
                )}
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
        <section className="section">
            <h2 className="h2">Setting it up</h2>
            {edit ? (
              <RunSettingsFields
                settings={x.settings}
                offers={offersOf(template ? (template.runnable ?? template.latest).modules : [])}
                hasDate={!!x.planned_date}
                onChange={(settings) => void save({ settings })}
                idPrefix="xs"
              />
            ) : (
              <dl className="kv">
                <dt>Replicates</dt>
                <dd>{x.settings.replicates ?? 1}</dd>
                <dt>Samples</dt>
                <dd>{x.settings.samples?.join(', ') || '—'}</dd>
              </dl>
            )}
        </section>
        {!!toSort.length && !other && (
          <section className="section">
            <h2 className="h2">What came out</h2>
            <p className="hint">
              {toSort.length} numbered thing{toSort.length === 1 ? '' : 's'} the runs made — tubes, fragments and plates — that you have not said yes or no to yet. Keeping one
              turns it into a sample with its own number.
            </p>
            <div className="actions">
              <button className="btn dark" onClick={() => setParams({ outputs: '1' })}>
                Sort them out
              </button>
            </div>
          </section>
        )}
        {sheetOpen && !other && <RunOutputsSheet experimentId={x.id} projectId={x.project_id} runs={runs.map((r) => r.run)} onClose={closeSheet} />}
        <ExperimentCalcs experiment={x} modules={template ? (template.runnable ?? template.latest).modules : []} canAuthor={edit} />
        {!other && <ExperimentCultures experiment={x} canAuthor={edit} />}
        {!other && <ExperimentMice experiment={x} canAuthor={edit} />}
        <GelSourcesProvider value={{ samples: x.settings.samples ?? [], attachments: attachments.filter((a) => a.kind === 'gel' || a.kind === 'blot' || a.kind === 'image').map((a) => ({ id: a.id, name: a.caption || a.original_name || a.file_name })) }}>
          <Results key={x.id} experiment={x} canAuthor={edit} />
        </GelSourcesProvider>
        <SignatureSection x={x} canAuthor={canAuthor && !other} openRuns={runs.filter((r) => isOpen(r.run)).length} />
        <Attachments experiment={x} />
        <ExperimentNotes experiment={x} />
        <EverythingUsed
          experimentId={x.id}
          versions={versionsOf(templates, experimentProtocols(x), blocksOf(x)).map((v) => ({ name: v.name, modules: v.modules }))}
          runs={runs.map(({ run: r, entries }) => ({ run: r, entries }))}
        />
        <section className="section">
          <h2 className="h2">Take it with you</h2>
          <p className="hint">
            The whole experiment: why you did it, how it was set up, the protocol it followed, what the runs recorded, and the results. The bench sheet is just the protocol on A4, with room beside each step to write on.
          </p>
          <div className="actions">
            <ExportButton
              label="Export as PDF or text"
              make={() =>
                experimentDoc({
                  experiment: x,
                  project,
                  protocol: template ? (template.runnable ?? template.latest) : null,
                  runs: runs.slice().reverse().map(({ run, entries }) => ({ run, entries })),
                  attachments: attachments.map((a) => ({ name: a.file_name, caption: a.caption, kind: a.kind })),
                })
              }
            />
            {template && (
              <SheetButton make={() => sheetDoc(template.runnable ?? template.latest, { experiment: x, project })} />
            )}
            <CopyPlainText
              make={() =>
                experimentDoc({
                  experiment: x,
                  project,
                  protocol: template ? (template.runnable ?? template.latest) : null,
                  runs: runs.slice().reverse().map(({ run, entries }) => ({ run, entries })),
                  attachments: attachments.map((a) => ({ name: a.file_name, caption: a.caption, kind: a.kind })),
                })
              }
            />
          </div>
        </section>
      </div>
    </>
  )
}

/** The write-up. Saved as you type, like the protocol builder. */
function Results({ experiment, canAuthor }: { experiment: Experiment; canAuthor: boolean }) {
  const { storage } = useStorage()
  const [draft, setDraft] = useState<string | null>(null)
  const [state, setState] = useState<'saved' | 'pending' | 'error'>('saved')
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined)
  const latest = useRef(experiment.results)
  // Always the experiment as it is now, so a save never puts back an older
  // one, and so a save coming back is no reason to save again.
  const current = useRef(experiment)
  current.current = experiment
  const shown = useShown()
  const text = draft ?? experiment.results

  const flush = useCallback(async () => {
    clearTimeout(timer.current)
    timer.current = undefined
    try {
      await storage.save('experiments', experimentRow({ ...current.current, results: latest.current }))
      if (shown.current) setState('saved')
    } catch {
      if (shown.current) setState('error')
    }
  }, [storage, shown])

  useEffect(
    () => () => {
      if (timer.current) void flush()
    },
    [flush],
  )

  const change = (next: string) => {
    latest.current = next
    setDraft(next)
    setState('pending')
    clearTimeout(timer.current)
    timer.current = setTimeout(() => void flush(), 600)
  }

  return (
    <section className="section" aria-labelledby="s-results">
      <div className="row-between">
        <h2 className="h2" id="s-results">
          Results
        </h2>
        {canAuthor && (
          <span className={`tag ${state === 'error' ? 'warn' : state === 'saved' ? 'ok' : 'live'}`} role="status">
            {state === 'saved' ? 'Saved' : state === 'error' ? 'Not saved' : 'Saving…'}
          </span>
        )}
      </div>
      {canAuthor ? (
        <Editor
          id="x-results"
          label="Results"
          value={text}
          onChange={change}
          gels
          placeholder="What happened, what it means, and what you would do differently. Type ## for a heading, - for a list, [ ] for a checkbox; Gel and Blot add a lane layout."
        />
      ) : text.trim() ? (
        <RichText text={text} />
      ) : (
        <p className="muted">Nothing written yet.</p>
      )}
    </section>
  )
}

/** Notes filed against this experiment, so the write-up and the loose pages stay together. */
function ExperimentNotes({ experiment }: { experiment: Experiment }) {
  const { storage } = useStorage()
  const { canWrite } = useCanWrite('notes')
  const { run, error } = useAction()
  const openTab = useOpenTab()
  const notes = useNotes().filter((n) => !n.deleted_at && n.experiment_ref === experiment.id)
  const create = () =>
    run(async () => {
      const n = newNote({ experiment_ref: experiment.id, project_id: experiment.project_id, title: '' })
      await storage.save('notes', noteRow(n))
      openTab(`/notes/${n.id}`, 'New note')
    })
  if (!notes.length && !canWrite) return null
  return (
    <section className="section" aria-labelledby="s-xnotes">
      <div className="row-between">
        <h2 className="h2" id="s-xnotes">
          Notes
        </h2>
        {canWrite && (
          <button className="btn sm" onClick={() => void create()}>
            + New note
          </button>
        )}
      </div>
      {error && <p className="error" role="alert">{error}</p>}
      {notes.length === 0 && <div className="row muted">No notes for this experiment yet. A new one is filed here and under the project.</div>}
      {notes.map((n) => (
        <Link className="row link" key={n.id} to={`/notes/${n.id}`}>
          <span className="grow">{noteTitle(n)}</span>
          <span className="muted small">{n.tags.map((t) => `#${t}`).join(' ')}</span>
        </Link>
      ))}
    </section>
  )
}

/** Straight to the clipboard, for pasting into eLabFTW. */
function CopyPlainText({ make }: { make: () => ReturnType<typeof experimentDoc> }) {
  const [said, setSaid] = useState('')
  const copy = () => {
    const text = toPlainText(make())
    void navigator.clipboard
      ?.writeText(text)
      .then(() => setSaid('Copied'))
      .catch(() => setSaid('Could not copy'))
    setTimeout(() => setSaid(''), 2500)
  }
  return (
    <>
      <button className="btn" onClick={copy}>
        Copy as plain text
      </button>
      {said && (
        <span className="hint" role="status">
          {said}
        </span>
      )}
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
