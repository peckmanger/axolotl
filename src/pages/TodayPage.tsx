import { COMPUTER } from '../lib/platform'
import { showCode } from '../domain/codes'
import { Link, useSearchParams } from 'react-router-dom'
import { dateOf, eventsOn, kindInfo, today as todayDay, type CalendarEvent } from '../domain/calendar'
import { dueBy, sortTasks, taskRow, toggleTask, type Task } from '../domain/tasks'
import { useAction } from '../lib/useAction'
import { useEvents, useTasks } from '../plan/usePlan'
import { Chip, useExperiments, useProjects } from '../projects/ProjectsPages'
import { useCanWrite, useRecords, useStorage } from '../storage/StorageProvider'
import { Empty } from './Page'
import { ExpiringLots } from '../reagents/ReagentsPage'
import { useOpenTab, useTabTitle } from '../shell/tabs'
import { TodayCultures } from '../cultures/CareList'
import { PrepAhead } from '../plan/PrepAhead'
import { splitEventId } from '../domain/cultureCare'
import { useCultures } from '../cultures/useCultures'
import { daysOf, isPlanView, openingView, PLAN_VIEWS, usePlanSettings, viewInfo, type PlanView } from '../domain/planView'
import type { Experiment, Project } from '../domain/projects'

// The plan overview (V2.3.0). The first tab shows one of five views, picked
// from the bar at the top: Yesterday, Today, Tomorrow, This week, Next week.
// It still merges the two halves of planning: what is planned (experiments,
// calendar entries) and what is owed (to-dos). An overdue to-do belongs on
// today's list, not on the day it was meant for, or it disappears the moment
// it is late. What you finished stays in view, so the day keeps its account.

function usePlanData() {
  // A culture's split reminder is spelled out under Cultures, so it is not listed twice.
  const reminderIds = new Set(useCultures().lines.map((l) => splitEventId(l.id)))
  const events = useEvents().filter((e) => !reminderIds.has(e.id))
  const tasks = useTasks()
  const experiments = useExperiments().live
  const projects = useProjects().live
  const runs = useRecords('runs').map((r) => r.data as { id: string; status?: string; experiment_ref?: string | null; started_at?: string; finished_at?: string | null })
  const colourOf = (id: string | null) => projects.find((p) => p.id === id)?.colour
  return { events, tasks, experiments, projects, runs, colourOf }
}

export function TodayPage() {
  const settings = usePlanSettings()
  const [params, setParams] = useSearchParams()
  const asked = params.get('view')
  const view: PlanView = isPlanView(asked) ? asked : openingView(settings)
  // No page head here, so the tab is named by hand (it showed the last page's name).
  useTabTitle(viewInfo(view).label)
  const pick = (v: PlanView) => setParams(v === openingView(settings) ? {} : { view: v }, { replace: true })
  const days = daysOf(view)

  return (
    <div className="page">
      <nav className="plan-bar" aria-label="Plan views">
        {PLAN_VIEWS.map((v) => (
          <button key={v.id} type="button" aria-pressed={view === v.id} aria-label={v.label} onClick={() => pick(v.id)}>
            <span className="long">{v.label}</span>
            <span className="short" aria-hidden="true">
              {v.bar}
            </span>
          </button>
        ))}
      </nav>
      {days.length === 1 ? <DayPlan day={days[0]} /> : <WeekPlan days={days} />}
      {days.length > 1 && <PrepAhead days={days} />}
      <WorkingOn />
      {view === 'today' && <ExpiringLots />}
    </div>
  )
}

// ------------------------------------------------------------------ one day

function DayPlan({ day }: { day: string }) {
  const { storage } = useStorage()
  const { canWrite: canAuthor } = useCanWrite('tasks')
  const { busy, run } = useAction()
  const data = usePlanData()
  const now = todayDay()
  const isToday = day === now
  const past = day < now
  const date = dateOf(day)
  const events = eventsOn(data.events, day)
  // Today owes everything overdue as well; another day only what falls on it.
  const owed = isToday ? dueBy(data.tasks, day) : sortTasks(data.tasks.filter((t) => !t.done && t.due === day))
  const running = isToday ? data.runs.filter((r) => r.status === 'running') : []
  const planned = data.experiments.filter((x) => x.planned_date === day && x.status !== 'cancelled')
  // Something finished is still the day's work and stays on the list, but it is
  // no longer owed, so it drops out of the count at the top.
  const owedCount = events.length + planned.filter((x) => x.status !== 'done').length
  const done = doneOn(data, day)

  const toggle = (t: Task) => run(async () => storage.save('tasks', taskRow(toggleTask(t))))

  return (
    <>
      <div className="today-date">
        <div className="big num" aria-label={date.toDateString()}>
          {date.getDate()}
        </div>
        <div className="meta">
          {date.toLocaleDateString('en-GB', { month: 'short' })}
          <br />
          {date.toLocaleDateString('en-GB', { weekday: 'short' })}
          <em>{running.length ? `${running.length} running` : past ? `${done.count} done` : `${owedCount} planned`}</em>
        </div>
      </div>

      <div className="today-grid">
        <section className="section rule-top" aria-label={`Schedule for ${date.toDateString()}`}>
          {planned.map((x) => (
            <ExperimentRow key={x.id} x={x} colour={data.colourOf(x.project_id)} />
          ))}
          {events.map((e) => (
            <EventRow key={e.id} e={e} colour={data.colourOf(e.project_id)} />
          ))}
          {events.length === 0 && planned.length === 0 && (
            <div style={{ paddingTop: 14 }}>
              <Empty title={past ? 'Nothing was scheduled' : 'Nothing scheduled'}>
                {storage.role === 'master'
                  ? 'Experiments and calendar entries you plan for this day show up here.'
                  : `Experiments planned on the ${COMPUTER} show up here. You can add calendar entries and to-dos from here too.`}
              </Empty>
            </div>
          )}
          <div className="row">
            <Link className="hint" to="/calendar">
              Open the calendar →
            </Link>
          </div>
        </section>
        <div className="today-side">
          {isToday && <TodayCultures />}
          {!past && (
            <section className="section">
              <h2 className="h2">Due</h2>
              {owed.length === 0 ? (
                <div className="row muted">Nothing due.</div>
              ) : (
                owed.map((t) => (
                  <div className="row" key={t.id}>
                    <input type="checkbox" checked={t.done} disabled={busy || !canAuthor} aria-label={t.title} onChange={() => void toggle(t)} />
                    {data.colourOf(t.project_id) && <Chip colour={data.colourOf(t.project_id)!} />}
                    <span className="grow">{t.title}</span>
                    {t.due && <span className={`end num${t.due < day ? ' late' : ''}`}>{t.due}</span>}
                  </div>
                ))
              )}
            </section>
          )}
          {(isToday || past) && <DoneList done={done} when={isToday ? 'today' : 'that day'} onUndo={canAuthor && !busy ? toggle : undefined} colourOf={data.colourOf} />}
        </div>
      </div>
    </>
  )
}

type Done = ReturnType<typeof doneOn>

/** What was finished on a day: to-dos ticked, runs completed, experiments done. */
function doneOn(data: ReturnType<typeof usePlanData>, day: string) {
  const tasks = data.tasks.filter((t) => t.done && t.done_at && localDay(t.done_at) === day)
  const runs = data.runs.filter((r) => r.status === 'finished' && r.finished_at && localDay(r.finished_at) === day)
  const experiments = data.experiments.filter((x) => x.status === 'done' && x.planned_date === day)
  return { tasks, runs, experiments, count: tasks.length + runs.length + experiments.length }
}

const localDay = (iso: string) => todayDay(new Date(iso))

function DoneList({ done, when, onUndo, colourOf }: { done: Done; when: string; onUndo?: (t: Task) => void; colourOf: (id: string | null) => string | undefined }) {
  const parts = [
    done.experiments.length ? `${done.experiments.length} experiment${done.experiments.length === 1 ? '' : 's'}` : '',
    done.runs.length ? `${done.runs.length} run${done.runs.length === 1 ? '' : 's'}` : '',
    done.tasks.length ? `${done.tasks.length} to-do${done.tasks.length === 1 ? '' : 's'}` : '',
  ].filter(Boolean)
  return (
    <section className="section done-list" aria-label="Done">
      <h2 className="h2">
        Done {when}
        {done.count > 0 && <span className="done-count num">{done.count}</span>}
      </h2>
      {done.count === 0 ? (
        <div className="row muted">Nothing ticked off yet.</div>
      ) : (
        <>
          <p className="hint">{parts.join(' · ')}</p>
          {done.tasks.map((t) => (
            <div className="row done" key={t.id}>
              <input type="checkbox" checked disabled={!onUndo} aria-label={`${t.title}, done`} onChange={() => onUndo?.(t)} />
              {colourOf(t.project_id) && <Chip colour={colourOf(t.project_id)!} />}
              <span className="grow">{t.title}</span>
            </div>
          ))}
          {done.runs.map((r) => (
            <Link className="row link done" key={r.id} to={`/runs/${r.id}`}>
              <span className="tick" aria-hidden="true">
                ✓
              </span>
              <span className="grow">Protocol run finished</span>
            </Link>
          ))}
        </>
      )}
    </section>
  )
}

function ExperimentRow({ x, colour }: { x: Experiment; colour?: string }) {
  return (
    <Link className="row link" to={`/experiments/${x.id}`}>
      <Chip colour={colour ?? '#0b0b0b'} label={showCode(x.code)} />
      <span className="grow strong">{x.name}</span>
      <span className={`tag ${x.status === 'done' ? 'ok' : 'idle'}`}>{x.status}</span>
    </Link>
  )
}

function EventRow({ e, colour }: { e: CalendarEvent; colour?: string }) {
  return (
    <div className="row">
      <Chip colour={colour ?? kindInfo(e.kind).colour} />
      <b className="num">{e.time ?? 'All day'}</b>
      <span className="grow">{e.title}</span>
      <span className="end muted">{kindInfo(e.kind).label}</span>
    </div>
  )
}

// ------------------------------------------------------------------ a week

function WeekPlan({ days }: { days: string[] }) {
  const data = usePlanData()
  const now = todayDay()
  const perDay = days.map((day) => {
    const experiments = data.experiments.filter((x) => x.planned_date === day && x.status !== 'cancelled')
    const events = eventsOn(data.events, day)
    // Overdue to-dos sit on today, like the Today view.
    const tasks = sortTasks(data.tasks.filter((t) => !t.done && t.due && (t.due === day || (day === now && t.due < now))))
    return { day, experiments, events, tasks }
  })
  const totals = perDay.reduce((n, d) => ({ x: n.x + d.experiments.length, e: n.e + d.events.length, t: n.t + d.tasks.length }), { x: 0, e: 0, t: 0 })
  const doneCount = days.filter((d) => d <= now).reduce((n, d) => n + doneOn(data, d).count, 0)
  const first = dateOf(days[0])
  const last = dateOf(days[days.length - 1])
  return (
    <>
      <div className="today-date">
        <div className="week-range">
          {first.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })} – {last.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })}
        </div>
        <div className="meta">
          {totals.x} experiment{totals.x === 1 ? '' : 's'}
          <br />
          {totals.e} entr{totals.e === 1 ? 'y' : 'ies'} · {totals.t} due
          {doneCount > 0 && <em>{doneCount} done</em>}
        </div>
      </div>
      <div className="week-plan">
        {perDay.map(({ day, experiments, events, tasks }) => {
          const empty = !experiments.length && !events.length && !tasks.length
          const weekend = [0, 6].includes(dateOf(day).getDay())
          // An empty Saturday or Sunday is just a weekend.
          if (empty && weekend) return null
          const d = dateOf(day)
          return (
            <section key={day} className={`week-day${day === now ? ' now' : ''}${day < now ? ' past' : ''}`} aria-label={d.toDateString()}>
              <h2 className="week-day-head">
                <span className="num">{d.getDate()}</span> {d.toLocaleDateString('en-GB', { weekday: 'long' })}
                {day === now && <span className="tag ok">Today</span>}
              </h2>
              {empty && <div className="row muted">Nothing planned.</div>}
              {experiments.map((x) => (
                <ExperimentRow key={x.id} x={x} colour={data.colourOf(x.project_id)} />
              ))}
              {events.map((e) => (
                <EventRow key={e.id} e={e} colour={data.colourOf(e.project_id)} />
              ))}
              {tasks.map((t) => (
                <div className="row" key={t.id}>
                  <span className="tick muted" aria-hidden="true">
                    ○
                  </span>
                  {data.colourOf(t.project_id) && <Chip colour={data.colourOf(t.project_id)!} />}
                  <span className="grow">{t.title}</span>
                  <span className={`end num${(t.due ?? '') < now ? ' late' : ''}`}>{t.due === day ? 'due' : t.due}</span>
                </div>
              ))}
            </section>
          )
        })}
      </div>
    </>
  )
}

// ------------------------------------------------------------------ projects

/** How far either side of today an experiment counts as current work. */
const NEAR_DAYS = 14

/**
 * The projects you are working in now: active ones with an experiment planned
 * within two weeks either side of today, a run going, or a to-do open. If none
 * qualifies, every active project.
 */
export function currentProjects(
  projects: Project[],
  experiments: Experiment[],
  tasks: Task[],
  runningExperimentIds: Set<string>,
  day: string,
): { project: Project; planned: number; open: number }[] {
  const from = dateOf(day).getTime() - NEAR_DAYS * 864e5
  const to = dateOf(day).getTime() + NEAR_DAYS * 864e5
  const active = projects.filter((p) => p.status === 'active')
  const scored = active.map((p) => {
    const mine = experiments.filter((x) => x.project_id === p.id && x.status !== 'cancelled')
    const planned = mine.filter((x) => x.status !== 'done' && x.planned_date && dateOf(x.planned_date).getTime() >= from && dateOf(x.planned_date).getTime() <= to).length
    const running = mine.some((x) => x.status === 'running' || runningExperimentIds.has(x.id))
    const open = tasks.filter((t) => !t.done && t.project_id === p.id).length
    return { project: p, planned, open, current: planned > 0 || running || open > 0 }
  })
  const now = scored.filter((s) => s.current)
  return (now.length ? now : scored).map(({ project, planned, open }) => ({ project, planned, open }))
}

function WorkingOn() {
  const data = usePlanData()
  const openTab = useOpenTab()
  const running = new Set(data.runs.filter((r) => r.status === 'running' && r.experiment_ref).map((r) => String(r.experiment_ref)))
  const list = currentProjects(data.projects, data.experiments, data.tasks, running, todayDay())
  if (!list.length) return null
  return (
    <section className="section working-on" aria-labelledby="working-on">
      <h2 className="h2" id="working-on">
        Working on now
      </h2>
      <div className="working-grid">
        {list.map(({ project: p, planned, open }) => (
          <button key={p.id} type="button" className="working-card" onClick={() => openTab(`/projects/${p.id}`, p.name)} title="Opens in a new tab">
            <Chip colour={p.colour} label={showCode(p.code)} />
            <strong>{p.name}</strong>
            <small className="muted">
              {planned ? `${planned} coming up` : 'Nothing coming up'}
              {open ? ` · ${open} to-do${open === 1 ? '' : 's'}` : ''}
              {p.due_date ? ` · due ${p.due_date}` : ''}
            </small>
          </button>
        ))}
      </div>
    </section>
  )
}
