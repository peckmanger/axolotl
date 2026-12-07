import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import {
  addDays,
  addMonths,
  cancelOccurrence,
  DAY_LABELS,
  dateOf,
  describeRule,
  eventRow,
  eventsOn,
  kindInfo,
  layoutDay,
  monthGrid,
  newEvent,
  restoreOccurrence,
  today,
  weekOf,
  type CalendarEvent,
} from '../domain/calendar'
import { showCode } from '../domain/codes'
import { clock } from '../domain/schedule'
import { sortTasks, taskRow, toggleTask, type Task } from '../domain/tasks'
import { useAction } from '../lib/useAction'
import { PageHead } from '../pages/Page'
import { useProjects } from '../projects/ProjectsPages'
import { Tabs } from '../shell/SidePanel'
import { useCanWrite, useStorage } from '../storage/StorageProvider'
import { EventEditor } from './EventEditor'
import { useEvents, useTasks } from './usePlan'
import { useWorkingHours } from '../lib/workingHoursStore'
import { endMinutes, isWorkDay, startMinutes } from '../domain/workTime'
import type { WorkingHours } from '../domain/workingHours'

// The calendar: a month to see what is coming, and a week or a day as an hour
// grid, where an entry sits at its time and is as tall as it is long. To-dos
// are off unless you switch them on (per device); then the open ones due that
// day sit in the strip above the hours, with the all-day entries. Ticked-off
// to-dos are never shown here. Outside your working hours the grid is shaded.

const TODOS_KEY = 'axolotl:calendar-todos'
const readShowTodos = () => {
  try {
    return localStorage.getItem(TODOS_KEY) === '1'
  } catch {
    return false
  }
}

type View = 'month' | 'week' | 'day'
const VIEWS: { id: View; label: string }[] = [
  { id: 'month', label: 'Month' },
  { id: 'week', label: 'Week' },
  { id: 'day', label: 'Day' },
]

/** Pixels per hour in the week and day grids. */
const HOUR = 48

const niceDay = (day: string) => dateOf(day).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' })
const niceLongDay = (day: string) => dateOf(day).toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' })
const monthName = (day: string) => dateOf(day).toLocaleDateString('en-GB', { month: 'long', year: 'numeric' })
const isPhone = () => typeof window !== 'undefined' && window.innerWidth < 860

type ProjectLite = { id: string; colour: string; code: string; name: string }

export function CalendarPage() {
  const { storage } = useStorage()
  const { canWrite } = useCanWrite('calendar_events')
  const { busy, error, run } = useAction()
  const [params, setParams] = useSearchParams()
  // The phone is the device you run the day from, so it opens on the day.
  const view: View = (VIEWS.some((v) => v.id === params.get('view')) ? params.get('view') : isPhone() ? 'day' : 'week') as View
  const day = /^\d{4}-\d{2}-\d{2}$/.test(params.get('day') ?? '') ? params.get('day')! : today()
  const go = (patch: { view?: View; day?: string }) => {
    const next = new URLSearchParams(params)
    if (patch.view) next.set('view', patch.view)
    if (patch.day) next.set('day', patch.day)
    setParams(next, { replace: true })
  }
  const [editing, setEditing] = useState<CalendarEvent | null>(null)
  const events = useEvents().filter((e) => !e.deleted_at)
  const [showTodos, setShowTodosState] = useState(readShowTodos)
  const setShowTodos = (on: boolean) => {
    setShowTodosState(on)
    try {
      localStorage.setItem(TODOS_KEY, on ? '1' : '0')
    } catch {
      // private window: for this visit only
    }
  }
  const allTasks = useTasks()
  const tasks = showTodos ? allTasks.filter((t) => !t.deleted_at && !t.done) : []
  const projects = useProjects().live
  const hours = useWorkingHours()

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
  const toggle = (t: Task) => run(async () => storage.save('tasks', taskRow(toggleTask(t))))
  const open = (e: CalendarEvent) => canWrite && setEditing(e)
  const create = (d: string, time: string | null = null) => canWrite && setEditing(newEvent('', d, time ? { time, minutes: 60 } : {}))

  const step = (n: number) => go({ day: view === 'month' ? addMonths(day, n) : addDays(day, view === 'week' ? n * 7 : n) })
  const days = view === 'week' ? weekOf(day) : [day]
  const label = view === 'month' ? monthName(day) : view === 'week' ? `${niceDay(days[0])} – ${niceDay(days[6])}` : niceLongDay(day)

  return (
    <>
      <PageHead
        crumb="Plan"
        title="Calendar"
        actions={
          canWrite ? (
            <span className="actions tight" style={{ paddingTop: 0 }}>
              <button className="btn primary" onClick={() => create(day, view === 'month' ? null : hours.start)}>
                New entry
              </button>
            </span>
          ) : undefined
        }
      />
      <Tabs tabs={VIEWS} value={view} onChange={(v) => go({ view: v })} />
      <div className="page wide">
        {error && <p className="error" role="alert">{error}</p>}
        <div className="cal-head">
          <button className="btn sm" onClick={() => step(-1)} aria-label={`Previous ${view}`}>
            ‹
          </button>
          <strong className="cal-range">{label}</strong>
          <button className="btn sm" onClick={() => step(1)} aria-label={`Next ${view}`}>
            ›
          </button>
          <button className="btn sm" onClick={() => go({ day: today() })}>
            Today
          </button>
          <label className="checkline cal-todos">
            <input type="checkbox" checked={showTodos} onChange={(e) => setShowTodos(e.target.checked)} /> To-dos
          </label>
        </div>

        {view === 'month' ? (
          <MonthView day={day} events={events} tasks={tasks} projects={projects} onPick={(d) => go({ view: 'day', day: d })} onOpen={open} />
        ) : (
          <HourGrid
            days={days}
            events={events}
            tasks={tasks}
            projects={projects}
            hours={hours}
            canAuthor={canWrite}
            busy={busy}
            onOpen={open}
            onSkip={skip}
            onCreate={create}
            onToggle={toggle}
            onPickDay={(d) => go({ view: 'day', day: d })}
          />
        )}
        <p className="hint" style={{ paddingTop: 12 }}>
          To-dos live under <Link to="/todos">To-dos</Link>. Tick “To-dos” above to see the open ones on the days they are due.
        </p>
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

const colourOf = (e: CalendarEvent, projects: ProjectLite[]) => projects.find((x) => x.id === e.project_id)?.colour ?? kindInfo(e.kind).colour

// ------------------------------------------------------------------ month

function MonthView({
  day,
  events,
  tasks,
  projects,
  onPick,
  onOpen,
}: {
  day: string
  events: CalendarEvent[]
  tasks: Task[]
  projects: ProjectLite[]
  onPick: (day: string) => void
  onOpen: (e: CalendarEvent) => void
}) {
  const grid = monthGrid(day)
  const month = day.slice(0, 7)
  const now = today()
  const SHOW = 3
  return (
    <div className="cal-month" role="grid" aria-label={monthName(day)}>
      <div className="cal-mhead" role="row">
        {[1, 2, 3, 4, 5, 6, 0].map((i) => (
          <span key={i} role="columnheader" className="cal-dow">
            {DAY_LABELS[i]}
          </span>
        ))}
      </div>
      {Array.from({ length: 6 }, (_, w) => (
        <div className="cal-mrow" role="row" key={w}>
          {grid.slice(w * 7, w * 7 + 7).map((d) => {
            const list = eventsOn(events, d)
            const due = tasks.filter((t) => !t.done && t.due === d).length
            return (
              <div key={d} role="gridcell" className={`cal-mcell${d.slice(0, 7) === month ? '' : ' out'}${d === now ? ' on' : ''}`}>
                <button className="cal-mday num" onClick={() => onPick(d)} aria-label={niceLongDay(d)}>
                  {Number(d.slice(8, 10))}
                </button>
                {list.slice(0, SHOW).map((e) => (
                  <button key={e.id} className="cal-mitem" style={{ ['--k' as string]: colourOf(e, projects) }} onClick={() => onOpen(e)} title={e.title}>
                    {e.time && <span className="num">{e.time}</span>} {e.title}
                  </button>
                ))}
                {list.length > SHOW && (
                  <button className="cal-mmore" onClick={() => onPick(d)}>
                    +{list.length - SHOW} more
                  </button>
                )}
                {due > 0 && (
                  <span className="cal-mdue" title={`${due} to-do${due === 1 ? '' : 's'} due`}>
                    ☐ {due}
                  </span>
                )}
              </div>
            )
          })}
        </div>
      ))}
    </div>
  )
}

// ------------------------------------------------------------------ week and day

function HourGrid({
  days,
  events,
  tasks,
  projects,
  hours,
  canAuthor,
  busy,
  onOpen,
  onSkip,
  onCreate,
  onToggle,
  onPickDay,
}: {
  days: string[]
  events: CalendarEvent[]
  tasks: Task[]
  projects: ProjectLite[]
  hours: WorkingHours
  canAuthor: boolean
  busy: boolean
  onOpen: (e: CalendarEvent) => void
  onSkip: (e: CalendarEvent, day: string) => void
  onCreate: (day: string, time: string | null) => void
  onToggle: (t: Task) => void
  onPickDay: (day: string) => void
}) {
  const scroller = useRef<HTMLDivElement>(null)
  const now = today()
  const perDay = days.map((d) => ({ day: d, list: eventsOn(events, d) }))
  const earliest = Math.min(Math.max(0, startMinutes(hours) - 60), ...perDay.flatMap((x) => layoutDay(x.list).map((p) => p.start)))
  const key = days.join()

  // Open an hour before your working day starts (or at the first entry, if that is earlier), not at midnight.
  useLayoutEffect(() => {
    // On a phone the week grid scrolls as a whole (see .hg in app.css), so set both.
    const top = Math.max(0, (Math.floor(earliest / 60) - 0.25) * HOUR)
    if (scroller.current) scroller.current.scrollTop = top
    if (scroller.current?.parentElement) scroller.current.parentElement.scrollTop = top
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key])

  const [minute, setMinute] = useState(() => new Date().getHours() * 60 + new Date().getMinutes())
  useEffect(() => {
    const id = setInterval(() => setMinute(new Date().getHours() * 60 + new Date().getMinutes()), 60_000)
    return () => clearInterval(id)
  }, [])

  const cols = { ['--cols' as string]: days.length }
  return (
    <div className={`hg${days.length === 1 ? ' one' : ''}`} style={cols}>
      <div className="hg-head">
        <span className="hg-gutter" />
        {perDay.map(({ day, list }) => {
          const allDay = list.filter((e) => !e.time)
          const due = sortTasks(tasks.filter((t) => t.due === day))
          return (
            <div key={day} className={`hg-top${day === now ? ' on' : ''}`}>
              {days.length > 1 && (
                <button className="hg-date" onClick={() => onPickDay(day)} aria-label={niceLongDay(day)}>
                  <span className="cal-dow">{DAY_LABELS[dateOf(day).getDay()]}</span>
                  <span className="cal-dom num">{Number(day.slice(8, 10))}</span>
                </button>
              )}
              {allDay.map((e) => (
                <button key={e.id} className="hg-allday" style={{ ['--k' as string]: colourOf(e, projects) }} onClick={() => onOpen(e)}>
                  {e.rrule && <span className="cal-rep" title={describeRule(e.rrule)}>↻ </span>}
                  {e.title}
                </button>
              ))}
              {due.map((t) => (
                <label key={t.id} className={`hg-task${t.done ? ' done' : ''}`}>
                  <input type="checkbox" checked={t.done} disabled={busy || !canAuthor} onChange={() => onToggle(t)} />
                  <span>{t.title}</span>
                </label>
              ))}
            </div>
          )
        })}
      </div>
      <div className="hg-scroll" ref={scroller}>
        <div className="hg-body" style={{ height: 24 * HOUR }}>
          <div className="hg-gutter">
            {Array.from({ length: 24 }, (_, h) => (
              <span key={h} className="hg-hour num" style={{ top: h * HOUR }}>
                {h ? `${String(h).padStart(2, '0')}:00` : ''}
              </span>
            ))}
          </div>
          {perDay.map(({ day, list }) => (
            <div
              key={day}
              className={`hg-col${day === now ? ' on' : ''}`}
              aria-label={niceLongDay(day)}
              onClick={(ev) => {
                if (!canAuthor || ev.target !== ev.currentTarget) return
                const y = ev.clientY - ev.currentTarget.getBoundingClientRect().top
                const m = Math.max(0, Math.min(23 * 60 + 30, Math.floor(y / HOUR / 0.5) * 30))
                onCreate(day, clock(m))
              }}
            >
              {/* Outside working hours, shaded; a day off is shaded all day. Clicks go through. */}
              {isWorkDay(day, hours) ? (
                <>
                  <div className="hg-off" style={{ top: 0, height: (startMinutes(hours) / 60) * HOUR }} aria-hidden="true" />
                  <div className="hg-off" style={{ top: (endMinutes(hours) / 60) * HOUR, bottom: 0 }} aria-hidden="true" />
                </>
              ) : (
                <div className="hg-off" style={{ top: 0, bottom: 0 }} aria-hidden="true" />
              )}
              {layoutDay(list).map((p) => (
                <div
                  key={p.event.id}
                  className={`hg-ev${p.end - p.start <= 40 ? ' short' : ''}`}
                  style={{
                    ['--k' as string]: colourOf(p.event, projects),
                    top: (p.start / 60) * HOUR,
                    height: Math.max(18, ((p.end - p.start) / 60) * HOUR - 2),
                    left: `calc(${(p.lane / p.lanes) * 100}% + 2px)`,
                    width: `calc(${100 / p.lanes}% - 4px)`,
                  }}
                >
                  <button className="hg-open" onClick={() => onOpen(p.event)} disabled={!canAuthor} title={`${p.event.title} · ${clock(p.start)}–${clock(p.end)}`}>
                    <span className="hg-time num">
                      {clock(p.start)}–{clock(p.end)}
                      {p.event.rrule && <span className="cal-rep"> ↻</span>}
                    </span>
                    <span className="hg-title">{p.event.title}</span>
                    {p.event.experiment_ref && (
                      <span className="hg-sub">{projects.find((x) => x.id === p.event.project_id) ? showCode(projects.find((x) => x.id === p.event.project_id)!.code) : 'Experiment'}</span>
                    )}
                  </button>
                  {canAuthor && p.event.rrule && (
                    <button className="hg-skip" aria-label={`Skip ${p.event.title} on ${day}`} disabled={busy} onClick={() => onSkip(p.event, day)}>
                      ×
                    </button>
                  )}
                </div>
              ))}
              {day === now && <div className="hg-now" style={{ top: (minute / 60) * HOUR }} aria-hidden="true" />}
            </div>
          ))}
        </div>
      </div>
      {canAuthor && <p className="hint hg-hint">Click an empty slot to add an entry there.</p>}
    </div>
  )
}
