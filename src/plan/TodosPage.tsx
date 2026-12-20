import { useMemo, useState, type PointerEvent as ReactPointerEvent } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { subtreeIds } from '../domain/projects'
import { today } from '../domain/calendar'
import { compareCodes, showCode } from '../domain/codes'
import { matchTask, newTask, scheduleGroups, sortTasks, taskRow, toggleTask, type Task, type TaskGroup } from '../domain/tasks'
import { useAction } from '../lib/useAction'
import { PageHead } from '../pages/Page'
import { Chip, useExperiments, useProjects } from '../projects/ProjectsPages'
import { SidePanel } from '../shell/SidePanel'
import { useCanWrite, useStorage } from '../storage/StorageProvider'
import { useTasks } from './usePlan'
import { stillShowing, useTodoRules } from '../domain/todoRules'
import { useDayDrag } from './dayDrag'
import { CareRow, PlannedRow, useCareWeek } from '../cultures/CareList'

// To-dos, laid out like a diary: overdue, today, tomorrow, the days after,
// then by month. Every day has its own "+" so a to-do goes straight onto the
// day it belongs to. Search, a project filter and grouping by project or
// experiment sit above it. /todos?project=<id> opens with that project (and
// its sub-projects) picked: the project overview's "Open in To-dos" does that.

type GroupBy = 'date' | 'project' | 'experiment'

export function TodosPage() {
  const { storage } = useStorage()
  const { canWrite } = useCanWrite('tasks')
  const { busy, error, run } = useAction()
  const all = useTasks().filter((t) => !t.deleted_at)
  const projects = useProjects().live
  const experiments = useExperiments().live
  const [query, setQuery] = useState('')
  const [params, setParams] = useSearchParams()
  const project = params.get('project') ?? ''
  const setProject = (id: string) => {
    const next = new URLSearchParams(params)
    if (id) next.set('project', id)
    else next.delete('project')
    setParams(next, { replace: true })
  }
  // A project's to-dos include its sub-projects', as on its overview.
  const inProject = useMemo(() => (project ? subtreeIds(projects, project) : null), [projects, project])
  const [showDone, setShowDone] = useState(false)
  const [groupBy, setGroupBy] = useState<GroupBy>('date')
  const [editing, setEditing] = useState<Task | null>(null)
  const day = today()
  // Culture care is worked out from the lines, not stored as to-dos, so it is
  // laid into the day groups here and stops by itself when a line is frozen.
  const care = useCareWeek()

  const rules = useTodoRules()
  // A to-do ticked off in the last day stays, struck through (V2.10.0).
  const shown = all.filter((t) => (showDone || stillShowing(t, rules)) && (!inProject || (!!t.project_id && inProject.has(t.project_id))) && (!query.trim() || matchTask(t, query)))
  const filtering = !!query.trim() || !!project

  const groups: TaskGroup[] = useMemo(() => {
    if (groupBy === 'date') {
      const g = scheduleGroups(shown, day)
      // While searching, empty days are noise.
      return filtering ? g.filter((x) => x.tasks.length || careFor(x).length) : g
    }
    if (groupBy === 'project') {
      const out: TaskGroup[] = projects
        .map((p) => ({ id: p.id, title: `${showCode(p.code)} ${p.name}`, tasks: sortTasks(shown.filter((t) => t.project_id === p.id)), add: null as string | null | false }))
        .filter((g) => g.tasks.length)
      const none = sortTasks(shown.filter((t) => !t.project_id || !projects.some((p) => p.id === t.project_id)))
      if (none.length || !out.length) out.push({ id: '', title: 'No project', tasks: none, add: null })
      return out
    }
    const out: TaskGroup[] = experiments
      .slice()
      .sort((a, b) => compareCodes(a.code, b.code))
      .map((x) => ({ id: x.id, title: `${showCode(x.code)} ${x.name}`, tasks: sortTasks(shown.filter((t) => t.experiment_ref === x.id)), add: false as const }))
      .filter((g) => g.tasks.length)
    const none = sortTasks(shown.filter((t) => !t.experiment_ref || !experiments.some((x) => x.id === t.experiment_ref)))
    if (none.length || !out.length) out.push({ id: '', title: 'No experiment', tasks: none, add: null })
    return out
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [groupBy, care.items, shown.map((t) => `${t.id}${t.done}${t.due}${t.title}${t.project_id}`).join(), day, filtering, projects, experiments])

  function careFor(g: TaskGroup) {
    if (groupBy !== 'date' || project || typeof g.add !== 'string' || g.id !== g.add) return []
    return care.items.filter((i) => i.day === g.add && (!query.trim() || i.lineName.toLowerCase().includes(query.trim().toLowerCase())))
  }

  const add = (title: string, g: TaskGroup) =>
    run(async () => {
      const due = groupBy === 'date' && typeof g.add === 'string' ? g.add : null
      const proj = groupBy === 'project' ? g.id || null : project || null
      await storage.save('tasks', taskRow(newTask(title, proj, due)))
    })
  const toggle = (t: Task) => run(async () => storage.save('tasks', taskRow(toggleTask(t))))
  // Drag a to-do onto another day to move it there, with a finger or a mouse.
  const drag = useDayDrag(canWrite, (taskId, due) => {
    const t = all.find((x) => x.id === taskId)
    if (t && t.due !== due) void run(async () => storage.save('tasks', taskRow({ ...t, due })))
  })
  const remove = (t: Task) => run(async () => storage.save('tasks', taskRow({ ...t, deleted_at: new Date().toISOString() })))
  const save = (t: Task) =>
    run(async () => {
      await storage.save('tasks', taskRow({ ...t, title: t.title.trim() }))
      setEditing(null)
    })

  const open = all.filter((t) => !t.done)
  const late = open.filter((t) => t.due && t.due < day).length
  const dueToday = open.filter((t) => t.due === day).length

  return (
    <>
      <PageHead crumb="Plan" title="To-dos" />
      <div className="page">
        {error && <p className="error" role="alert">{error}</p>}
        <div className="todo-counts">
          <span>
            <b className="num">{dueToday}</b> today
          </span>
          <span className={late ? 'late' : ''}>
            <b className="num">{late}</b> overdue
          </span>
          <span>
            <b className="num">{open.length}</b> open
          </span>
        </div>
        <div className="todo-tools">
          <input className="input" type="search" aria-label="Search to-dos" placeholder="Search" value={query} onChange={(e) => setQuery(e.target.value)} />
          <select className="input" aria-label="Project" value={project} onChange={(e) => setProject(e.target.value)}>
            <option value="">All projects</option>
            {projects.map((p) => (
              <option key={p.id} value={p.id}>
                {showCode(p.code)} {p.name}
              </option>
            ))}
          </select>
          <select className="input" aria-label="Group by" value={groupBy} onChange={(e) => setGroupBy(e.target.value as GroupBy)}>
            <option value="date">By date</option>
            <option value="project">By project</option>
            <option value="experiment">By experiment</option>
          </select>
          <label className="checkline hint">
            <input type="checkbox" checked={showDone} onChange={(e) => setShowDone(e.target.checked)} /> Show done
          </label>
        </div>

        {groups.length === 0 && <div className="row muted">Nothing matches.</div>}
        {groups.map((g) => {
          const careHere = careFor(g)
          return (
          <section
            key={g.id || g.title}
            className={`todo-group${g.late ? ' late' : ''}${g.tasks.length || careHere.length ? '' : ' is-empty'}${drag.over === dropDay(g) && drag.id ? ' drop' : ''}`}
            aria-label={g.title}
            data-day={dropDay(g) ?? undefined}
          >
            <header className="todo-ghead">
              <h2 className="h3">{g.title}</h2>
              {g.sub && <span className="muted small">{g.sub}</span>}
              {g.tasks.length + careHere.length > 0 && <span className="num muted small todo-n">{g.tasks.length + careHere.length}</span>}
            </header>
            {careHere.map((i) => {
              const line = care.lines.find((l) => l.id === i.lineId)
              if (!line) return null
              return i.day === day ? <CareRow key={`${i.lineId}-${i.kind}`} item={i} line={line} /> : <PlannedRow key={`${i.lineId}-${i.kind}`} item={i} line={line} />
            })}
            {g.tasks.map((t) => (
              <TaskRow
                key={t.id}
                t={t}
                day={day}
                showDue={groupBy !== 'date' || g.id === 'overdue' || g.id === 'later' || g.id === 'earlier' || g.id === 'rest' || g.id.length === 7}
                projects={projects}
                experiments={experiments}
                canAuthor={canWrite}
                busy={busy}
                dragging={drag.id === t.id}
                onGrip={groupBy === 'date' ? drag.start : undefined}
                onToggle={toggle}
                onOpen={setEditing}
                onRemove={remove}
              />
            ))}
            {canWrite && g.add !== false && <AddRow onAdd={(title) => add(title, g)} label={g.title} busy={busy} />}
          </section>
          )
        })}
      </div>
      {editing && <TaskEditor t={editing} projects={projects} busy={busy} onSave={save} onDelete={(t) => void remove(t).then(() => setEditing(null))} onClose={() => setEditing(null)} />}
    </>
  )
}

/** The day a group stands for, when a to-do can be dropped on it. */
function dropDay(g: TaskGroup): string | null {
  return typeof g.add === 'string' ? g.add : null
}

function TaskRow({
  t,
  day,
  showDue,
  projects,
  experiments,
  canAuthor,
  busy,
  dragging,
  onGrip,
  onToggle,
  onOpen,
  onRemove,
}: {
  t: Task
  day: string
  showDue: boolean
  projects: { id: string; colour: string; code: string }[]
  experiments: { id: string; code: string }[]
  canAuthor: boolean
  busy: boolean
  dragging?: boolean
  onGrip?: (e: ReactPointerEvent, t: Task) => void
  onToggle: (t: Task) => void
  onOpen: (t: Task) => void
  onRemove: (t: Task) => void
}) {
  const p = projects.find((x) => x.id === t.project_id)
  const exp = experiments.find((x) => x.id === t.experiment_ref)
  return (
    <div className={`row todo-row${t.done ? ' done' : ''}${dragging ? ' dragging' : ''}`} data-task={t.id}>
      {onGrip && canAuthor && (
        <span
          className="todo-grip"
          role="button"
          tabIndex={-1}
          aria-label={`Move ${t.title} to another day`}
          title="Drag onto another day"
          onPointerDown={(e) => onGrip(e, t)}
        >
          ⠿
        </span>
      )}
      <input type="checkbox" className="todo-check" checked={t.done} disabled={busy || !canAuthor} aria-label={t.title} onChange={() => onToggle(t)} />
      <button className="grow todo-title" onClick={() => canAuthor && onOpen(t)} disabled={!canAuthor}>
        <span>{t.title}</span>
        {t.notes && <span className="muted small todo-notes">{t.notes.split('\n')[0]}</span>}
      </button>
      {exp && (
        <Link className="hint" to={`/experiments/${exp.id}`}>
          {showCode(exp.code)}
        </Link>
      )}
      {p && <Chip colour={p.colour} label={showCode(p.code)} />}
      {showDue && t.due && <span className={`num small${!t.done && t.due < day ? ' late' : ' muted'}`}>{t.due}</span>}
      {canAuthor && (
        <button className="iconbtn sm" aria-label={`Remove ${t.title}`} disabled={busy} onClick={() => onRemove(t)}>
          ×
        </button>
      )}
    </div>
  )
}

/** A quiet "+" row under each group that turns into a text field. Enter adds and keeps it open for the next one. */
function AddRow({ onAdd, label, busy }: { onAdd: (title: string) => Promise<unknown> | void; label: string; busy: boolean }) {
  const [open, setOpen] = useState(false)
  const [title, setTitle] = useState('')
  if (!open)
    return (
      <button className="todo-plus" onClick={() => setOpen(true)} aria-label={`Add a to-do to ${label}`}>
        +
      </button>
    )
  return (
    <form
      className="todo-new"
      onSubmit={(e) => {
        e.preventDefault()
        if (!title.trim()) return setOpen(false)
        void Promise.resolve(onAdd(title)).then(() => setTitle(''))
      }}
    >
      <span className="todo-check-ghost" aria-hidden="true" />
      <input
        className="input"
        autoFocus
        aria-label={`New to-do for ${label}`}
        placeholder="New to-do"
        value={title}
        onChange={(e) => setTitle(e.target.value)}
        onBlur={() => !title.trim() && setOpen(false)}
        onKeyDown={(e) => e.key === 'Escape' && (setTitle(''), setOpen(false))}
      />
      <button className="btn sm" disabled={busy || !title.trim()}>
        Add
      </button>
    </form>
  )
}

function TaskEditor({
  t,
  projects,
  busy,
  onSave,
  onDelete,
  onClose,
}: {
  t: Task
  projects: { id: string; code: string; name: string }[]
  busy: boolean
  onSave: (t: Task) => void
  onDelete: (t: Task) => void
  onClose: () => void
}) {
  const [d, setD] = useState(t)
  return (
    <SidePanel title="To-do" onClose={onClose}>
      <div className="ev-form">
        <input className="ev-title" aria-label="What" autoFocus value={d.title} onChange={(e) => setD({ ...d, title: e.target.value })} />
        <fieldset className="ev-group">
          <legend>When</legend>
          <div className="field">
            <label htmlFor="td-due">Due</label>
            <input id="td-due" className="input" type="date" value={d.due ?? ''} onChange={(e) => setD({ ...d, due: e.target.value || null })} />
          </div>
        </fieldset>
        <fieldset className="ev-group">
          <legend>Details</legend>
          <div className="field">
            <label htmlFor="td-project">Project</label>
            <select id="td-project" className="input" value={d.project_id ?? ''} onChange={(e) => setD({ ...d, project_id: e.target.value || null })}>
              <option value="">No project</option>
              {projects.map((p) => (
                <option key={p.id} value={p.id}>
                  {showCode(p.code)} · {p.name}
                </option>
              ))}
            </select>
          </div>
          <div className="field">
            <label htmlFor="td-notes">Notes</label>
            <textarea id="td-notes" className="input" rows={3} value={d.notes ?? ''} onChange={(e) => setD({ ...d, notes: e.target.value || null })} />
          </div>
        </fieldset>
        <div className="ev-actions">
          <button className="btn primary" disabled={busy || !d.title.trim()} onClick={() => onSave(d)}>
            Save
          </button>
          <button className="btn" onClick={onClose}>
            Cancel
          </button>
          <button className="btn danger" disabled={busy} onClick={() => onDelete(d)} style={{ marginLeft: 'auto' }}>
            Delete
          </button>
        </div>
      </div>
    </SidePanel>
  )
}
