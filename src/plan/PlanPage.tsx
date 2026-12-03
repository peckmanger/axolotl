import { showCode } from '../domain/codes'
import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import {
  addDays,
  cancelOccurrence,
  DAY_LABELS,
  dateOf,
  describeRule,
  EVENT_KINDS,
  eventRow,
  eventsOn,
  formatRule,
  kindInfo,
  newEvent,
  parseRule,
  restoreOccurrence,
  today,
  weekOf,
  type CalendarEvent,
  type Freq,
} from '../domain/calendar'
import { newTask, sortTasks, taskRow, toggleTask, type Task } from '../domain/tasks'
import { useAction } from '../lib/useAction'
import { PageHead } from '../pages/Page'
import { Chip, useExperiments, useProjects } from '../projects/ProjectsPages'
import { SidePanel, Tabs } from '../shell/SidePanel'
import { useCanWrite, useStorage } from '../storage/StorageProvider'
import { useEvents, useTasks } from './usePlan'
import { CareWeek } from '../cultures/CareList'

// What is planned: the week ahead, the day in front of you, and the to-dos
// that go with them. Everything is one record per event, with recurrence as a
// rule, so "every Tuesday" is one thing to change.

const niceDay = (day: string) => dateOf(day).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' })
const niceLongDay = (day: string) => dateOf(day).toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' })

export function PlanPage() {
  const { storage } = useStorage()
  const { canWrite } = useCanWrite('calendar_events')
  const { busy, error, run } = useAction()
  // The phone is the device you run the day from, so it opens on the day.
  const [view, setView] = useState<'week' | 'day'>(() => (typeof window !== 'undefined' && window.innerWidth < 860 ? 'day' : 'week'))
  const [day, setDay] = useState(today())
  const [editing, setEditing] = useState<CalendarEvent | null>(null)
  const events = useEvents()
  const tasks = useTasks()
  const projects = useProjects().live
  const days = view === 'week' ? weekOf(day) : [day]

  const save = (e: CalendarEvent) =>
    run(async () => {
      await storage.save('calendar_events', eventRow(e))
      setEditing(null)
    })
  const remove = (e: CalendarEvent) =>
    run(async () => {
      await storage.save('calendar_events', eventRow({ ...e, deleted_at: new Date().toISOString() }))
      setEditing(null)
    })
  const skip = (e: CalendarEvent, d: string) => run(async () => storage.save('calendar_events', eventRow(cancelOccurrence(e, d))))

  const step = (n: number) => setDay(addDays(day, view === 'week' ? n * 7 : n))

  return (
    <>
      <PageHead
        crumb="Plan"
        title="Calendar & to-dos"
        actions={
          canWrite ? (
            <span className="actions tight" style={{ paddingTop: 0 }}>
              <button className="btn primary" onClick={() => setEditing(newEvent('', day))}>
                New entry
              </button>
            </span>
          ) : undefined
        }
      />
      <Tabs
        tabs={[
          { id: 'week', label: 'Week' },
          { id: 'day', label: 'Day' },
        ]}
        value={view}
        onChange={setView}
      />
      <div className="page wide">
        {error && <p className="error" role="alert">{error}</p>}
        <div className="cal-head">
          <button className="btn sm" onClick={() => step(-1)} aria-label={view === 'week' ? 'Previous week' : 'Previous day'}>
            ‹
          </button>
          <strong className="cal-range">{view === 'week' ? `${niceDay(days[0])} — ${niceDay(days[6])}` : niceLongDay(day)}</strong>
          <button className="btn sm" onClick={() => step(1)} aria-label={view === 'week' ? 'Next week' : 'Next day'}>
            ›
          </button>
          <button className="btn sm" onClick={() => setDay(today())}>
            Today
          </button>
        </div>

        <div className={view === 'week' ? 'cal-week' : 'cal-day'}>
          {days.map((d) => (
            <DayColumn
              key={d}
              day={d}
              events={eventsOn(events, d)}
              tasks={sortTasks(tasks.filter((t) => t.due === d))}
              projects={projects}
              canAuthor={canWrite}
              busy={busy}
              onOpen={setEditing}
              onSkip={skip}
              onAdd={() => setEditing(newEvent('', d))}
            />
          ))}
        </div>

        <TaskList tasks={tasks} projects={projects} />
        <CareWeek />
      </div>

      {editing && (
        <EventEditor
          e={editing}
          projects={projects}
          busy={busy}
          onSave={save}
          onDelete={remove}
          onRestore={(x, d) => void run(async () => storage.save('calendar_events', eventRow(restoreOccurrence(x, d))))}
          onClose={() => setEditing(null)}
        />
      )}
    </>
  )
}

function DayColumn({
  day,
  events,
  tasks,
  projects,
  canAuthor,
  busy,
  onOpen,
  onSkip,
  onAdd,
}: {
  day: string
  events: CalendarEvent[]
  tasks: Task[]
  projects: { id: string; colour: string; code: string }[]
  canAuthor: boolean
  busy: boolean
  onOpen: (e: CalendarEvent) => void
  onSkip: (e: CalendarEvent, day: string) => void
  onAdd: () => void
}) {
  const isToday = day === today()
  return (
    <section className={`cal-col${isToday ? ' on' : ''}`} aria-label={niceLongDay(day)}>
      <header>
        <span className="cal-dow">{DAY_LABELS[dateOf(day).getDay()]}</span>
        <span className="cal-dom num">{Number(day.slice(8, 10))}</span>
      </header>
      {events.map((e) => {
        const p = projects.find((x) => x.id === e.project_id)
        return (
          <div key={e.id} className="cal-item" style={{ ['--k' as string]: p?.colour ?? kindInfo(e.kind).colour }}>
            <button className="cal-open" onClick={() => onOpen(e)} disabled={!canAuthor}>
              <span className="cal-when">
                <span className="cal-time num">{e.time ?? 'All day'}</span>
                {e.rrule && (
                  <span className="cal-rep" title={describeRule(e.rrule)}>
                    ↻
                  </span>
                )}
              </span>
              <span className="cal-title">{e.title}</span>
            </button>
            {canAuthor && e.rrule && (
              <button className="iconbtn sm" aria-label={`Skip ${e.title} on ${day}`} disabled={busy} onClick={() => onSkip(e, day)}>
                ×
              </button>
            )}
          </div>
        )
      })}
      {tasks.map((t) => (
        <div key={t.id} className="cal-task">
          <span aria-hidden="true">{t.done ? '☑' : '☐'}</span> {t.title}
        </div>
      ))}
      {canAuthor && (
        <button className="cal-add" onClick={onAdd} aria-label={`Add an entry on ${niceLongDay(day)}`}>
          +
        </button>
      )}
    </section>
  )
}

function TaskList({ tasks, projects }: { tasks: Task[]; projects: { id: string; colour: string; code: string }[] }) {
  const { storage } = useStorage()
  const { canWrite: canAuthor } = useCanWrite('tasks')
  const { busy, run } = useAction()
  const experiments = useExperiments().live
  const [title, setTitle] = useState('')
  const [due, setDue] = useState('')
  const [project, setProject] = useState('')
  const [showDone, setShowDone] = useState(false)
  const shown = useMemo(() => sortTasks(tasks.filter((t) => showDone || !t.done)), [tasks, showDone])

  const add = () =>
    run(async () => {
      if (!title.trim()) return
      const t = newTask(title, project || null, due || null)
      setTitle('')
      setDue('')
      await storage.save('tasks', taskRow(t))
    })
  const toggle = (t: Task) => run(async () => storage.save('tasks', taskRow(toggleTask(t))))
  const remove = (t: Task) => run(async () => storage.save('tasks', taskRow({ ...t, deleted_at: new Date().toISOString() })))

  return (
    <section className="section" aria-labelledby="s-todo">
      <div className="row-between">
        <h2 className="h2" id="s-todo">
          To-do
        </h2>
        <label className="hint checkline">
          <input type="checkbox" checked={showDone} onChange={(e) => setShowDone(e.target.checked)} /> Show done
        </label>
      </div>
      {canAuthor && (
        <form
          className="todo-add"
          onSubmit={(e) => {
            e.preventDefault()
            void add()
          }}
        >
          <input className="input" aria-label="New to-do" placeholder="Order FBS" value={title} onChange={(e) => setTitle(e.target.value)} />
          <input className="input" aria-label="Due date" type="date" value={due} onChange={(e) => setDue(e.target.value)} />
          <select className="input" aria-label="Project" value={project} onChange={(e) => setProject(e.target.value)}>
            <option value="">No project</option>
            {projects.map((p) => (
              <option key={p.id} value={p.id}>
                {showCode(p.code)}
              </option>
            ))}
          </select>
          <button className="btn" disabled={busy || !title.trim()}>
            Add
          </button>
        </form>
      )}
      {shown.length === 0 ? (
        <div className="row muted">Nothing due.</div>
      ) : (
        shown.map((t) => {
          const p = projects.find((x) => x.id === t.project_id)
          const exp = experiments.find((x) => x.id === t.experiment_ref)
          return (
            <div className={`row${t.done ? ' done' : ''}`} key={t.id}>
              <input type="checkbox" checked={t.done} disabled={busy} aria-label={t.title} onChange={() => void toggle(t)} />
              {p && <Chip colour={p.colour} label={showCode(p.code)} />}
              <span className="grow">
                {t.title}
                {exp && (
                  <Link className="hint" to={`/experiments/${exp.id}`} style={{ marginLeft: 8 }}>
                    {showCode(exp.code)}
                  </Link>
                )}
              </span>
              {t.due && <span className={`end num${!t.done && t.due < today() ? ' late' : ''}`}>{t.due}</span>}
              {canAuthor && (
                <button className="iconbtn sm" aria-label={`Remove ${t.title}`} disabled={busy} onClick={() => void remove(t)}>
                  ×
                </button>
              )}
            </div>
          )
        })
      )}
    </section>
  )
}

function EventEditor({
  e,
  projects,
  busy,
  onSave,
  onDelete,
  onRestore,
  onClose,
}: {
  e: CalendarEvent
  projects: { id: string; colour: string; code: string; name: string }[]
  busy: boolean
  onSave: (e: CalendarEvent) => void
  onDelete: (e: CalendarEvent) => void
  onRestore: (e: CalendarEvent, day: string) => void
  onClose: () => void
}) {
  const [d, setD] = useState(e)
  const repeats = d.rrule !== null
  const rule = useMemo(() => ({ freq: 'WEEKLY' as Freq, interval: 1, byday: [] as number[], count: null as number | null, until: null as string | null }), [])
  const current = d.rrule ? { ...rule, ...(parseRule(d.rrule) ?? {}) } : rule
  const setRule = (patch: Partial<typeof rule>) => setD({ ...d, rrule: formatRule({ ...current, ...patch }) })

  return (
    <SidePanel title={e.title ? 'Edit entry' : 'New entry'} onClose={onClose}>
      <div className="stack ev-form">
        <div className="field">
          <label htmlFor="ev-title">What</label>
          <input id="ev-title" className="input ev-title" autoFocus value={d.title} placeholder="Split cultures" onChange={(x) => setD({ ...d, title: x.target.value })} />
        </div>
        <div className="field">
          <label id="ev-kind">Kind</label>
          <div className="choices ev-kinds" role="group" aria-labelledby="ev-kind">
            {EVENT_KINDS.map((k) => (
              <button key={k.id} type="button" aria-pressed={d.kind === k.id} style={{ ['--k' as string]: k.colour }} onClick={() => setD({ ...d, kind: k.id })}>
                <span className="ev-dot" aria-hidden="true" />
                {k.label}
              </button>
            ))}
          </div>
        </div>
        <fieldset className="ev-card">
          <legend>When</legend>
          <div className="ev-when">
            <div className="field">
              <label htmlFor="ev-day">Day</label>
              <input id="ev-day" className="input" type="date" value={d.day} onChange={(x) => setD({ ...d, day: x.target.value || d.day })} />
            </div>
            <div className="field">
              <label htmlFor="ev-time">Time</label>
              <input id="ev-time" className="input" type="time" value={d.time ?? ''} onChange={(x) => setD({ ...d, time: x.target.value || null })} />
            </div>
          </div>
          <label className="checkline">
            <input
              type="checkbox"
              checked={d.time === null}
              // Unticking offers 10:00, the day's usual start.
              onChange={(x) => setD({ ...d, time: x.target.checked ? null : (d.time ?? '10:00') })}
            />{' '}
            All day
          </label>
        </fieldset>
        <div className="field">
          <label htmlFor="ev-project">Project</label>
          <div className="ev-project">
            <span className="ev-dot" aria-hidden="true" style={{ ['--k' as string]: projects.find((p) => p.id === d.project_id)?.colour ?? kindInfo(d.kind).colour }} />
            <select id="ev-project" className="input" value={d.project_id ?? ''} onChange={(x) => setD({ ...d, project_id: x.target.value || null })}>
              <option value="">No project</option>
              {projects.map((p) => (
                <option key={p.id} value={p.id}>
                  {showCode(p.code)} · {p.name}
                </option>
              ))}
            </select>
          </div>
          <p className="hint">A project lends the entry its colour.</p>
        </div>

        <div className="field ev-card">
          <label className="checkline">
            <input type="checkbox" checked={repeats} onChange={(x) => setD({ ...d, rrule: x.target.checked ? 'FREQ=WEEKLY' : null })} /> Repeats
          </label>
          {repeats && (
            <>
              <div className="grid2">
                <div className="field">
                  <label htmlFor="ev-interval">Every</label>
                  <input
                    id="ev-interval"
                    className="input num"
                    inputMode="numeric"
                    value={String(current.interval)}
                    onChange={(x) => setRule({ interval: Math.max(1, Number(x.target.value) || 1) })}
                  />
                </div>
                <div className="field">
                  <label htmlFor="ev-freq">Unit</label>
                  <select id="ev-freq" className="input" value={current.freq} onChange={(x) => setRule({ freq: x.target.value as Freq })}>
                    <option value="DAILY">{current.interval === 1 ? 'Day' : 'Days'}</option>
                    <option value="WEEKLY">{current.interval === 1 ? 'Week' : 'Weeks'}</option>
                    <option value="MONTHLY">{current.interval === 1 ? 'Month' : 'Months'}</option>
                  </select>
                </div>
              </div>
              {current.freq === 'WEEKLY' && (
                <div className="field">
                  <label id="l-byday">On</label>
                  <div className="seg days" role="group" aria-labelledby="l-byday">
                    {DAY_LABELS.map((lbl, i) => (
                      <button
                        key={lbl}
                        type="button"
                        aria-pressed={current.byday.includes(i)}
                        onClick={() => setRule({ byday: current.byday.includes(i) ? current.byday.filter((x) => x !== i) : [...current.byday, i].sort() })}
                      >
                        {lbl}
                      </button>
                    ))}
                  </div>
                  <p className="hint">Nothing picked means the day above.</p>
                </div>
              )}
              <div className="field">
                <label htmlFor="ev-until">Until</label>
                <input id="ev-until" className="input" type="date" value={current.until ?? ''} onChange={(x) => setRule({ until: x.target.value || null, count: null })} />
                <p className="hint">{describeRule(d.rrule)}. Empty means it keeps going.</p>
              </div>
              {d.exdates.length > 0 && (
                <div className="field">
                  <label>Skipped</label>
                  {d.exdates.map((x) => (
                    <div className="row" key={x}>
                      <span className="grow num">{x}</span>
                      <button className="btn sm" onClick={() => onRestore(d, x)}>
                        Put back
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </>
          )}
        </div>

        <div className="field">
          <label htmlFor="ev-notes">Notes</label>
          <textarea id="ev-notes" className="input" rows={3} value={d.notes ?? ''} onChange={(x) => setD({ ...d, notes: x.target.value || null })} />
        </div>

        {d.experiment_ref && <p className="hint">Planned from an experiment. Re-planning that experiment replaces this entry.</p>}
        <div className="actions">
          <button className="btn primary" disabled={busy || !d.title.trim()} onClick={() => onSave(d)}>
            Save
          </button>
          {e.title && (
            <button className="btn danger" disabled={busy} onClick={() => onDelete(d)}>
              Delete
            </button>
          )}
          <button className="btn" onClick={onClose}>
            Cancel
          </button>
        </div>
      </div>
    </SidePanel>
  )
}
