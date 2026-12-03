import { COMPUTER } from '../lib/platform'
import { showCode } from '../domain/codes'
import { Link } from 'react-router-dom'
import { eventsOn, kindInfo, today as todayDay } from '../domain/calendar'
import { dueBy, taskRow, toggleTask, type Task } from '../domain/tasks'
import { useAction } from '../lib/useAction'
import { useEvents, useTasks } from '../plan/usePlan'
import { Chip, useExperiments, useProjects } from '../projects/ProjectsPages'
import { useCanWrite, useRecords, useStorage } from '../storage/StorageProvider'
import { Empty } from './Page'
import { ExpiringLots } from '../reagents/ReagentsPage'
import { useTabTitle } from '../shell/tabs'
import { TodayCultures } from '../cultures/CareList'
import { splitEventId } from '../domain/cultureCare'
import { useCultures } from '../cultures/useCultures'

// Today is the only page that merges the two halves of planning: what is
// planned (experiments, calendar entries) and what is owed (to-dos due today
// or earlier). An overdue to-do belongs on today's list, not on the day it
// was meant for, or it disappears the moment it is late.

export function TodayPage() {
  const now = new Date()
  const day = todayDay(now)
  // No page head here, so the tab is named by hand (it showed the last page's name).
  useTabTitle('Today')
  const { storage } = useStorage()
  const { canWrite: canAuthor } = useCanWrite('tasks')
  const { busy, run } = useAction()
  // A culture's split reminder is spelled out under Cultures, so it is not listed twice.
  const reminderIds = new Set(useCultures().lines.map((l) => splitEventId(l.id)))
  const events = eventsOn(useEvents(), day).filter((e) => !reminderIds.has(e.id))
  const owed = dueBy(useTasks(), day)
  const runs = useRecords('runs').filter((r) => r.data.status === 'running')
  const projects = useProjects().live
  const planned = useExperiments().live.filter((x) => x.planned_date === day && x.status !== 'cancelled')
  // Something finished is still today's work and stays on the list, but it is
  // no longer owed, so it drops out of the count at the top.
  const owedToday = events.length + planned.filter((x) => x.status !== 'done').length
  const colourOf = (id: string | null) => projects.find((p) => p.id === id)?.colour

  const toggle = (t: Task) => run(async () => storage.save('tasks', taskRow(toggleTask(t))))

  return (
    <div className="page">
      <div className="today-date">
        <div className="big num" aria-label={now.toDateString()}>
          {now.getDate()}
        </div>
        <div className="meta">
          {now.toLocaleDateString('en-GB', { month: 'short' })}
          <br />
          {now.toLocaleDateString('en-GB', { weekday: 'short' })}
          <em>{runs.length ? `${runs.length} running` : `${owedToday} planned`}</em>
        </div>
      </div>

      <div className="today-grid">
        <section className="section rule-top" aria-label="Today's schedule">
          {planned.map((x) => (
            <Link className="row link" key={x.id} to={`/experiments/${x.id}`}>
              <Chip colour={colourOf(x.project_id) ?? '#0b0b0b'} label={showCode(x.code)} />
              <span className="grow strong">{x.name}</span>
              <span className={`tag ${x.status === 'done' ? 'ok' : 'idle'}`}>{x.status}</span>
            </Link>
          ))}
          {events.map((e) => (
            <div className="row" key={e.id}>
              <Chip colour={colourOf(e.project_id) ?? kindInfo(e.kind).colour} />
              <b className="num">{e.time ?? 'All day'}</b>
              <span className="grow">{e.title}</span>
              <span className="end muted">{kindInfo(e.kind).label}</span>
            </div>
          ))}
          {events.length === 0 && planned.length === 0 && (
            <div style={{ paddingTop: 14 }}>
              <Empty title="Nothing scheduled">
                {storage.role === 'master'
                  ? 'Experiments and calendar entries you plan for today show up here.'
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
        <TodayCultures />
        <section className="section">
          <h2 className="h2">Due</h2>
          {owed.length === 0 ? (
            <div className="row muted">Nothing due.</div>
          ) : (
            owed.map((t) => (
              <div className="row" key={t.id}>
                <input type="checkbox" checked={t.done} disabled={busy || !canAuthor} aria-label={t.title} onChange={() => void toggle(t)} />
                {colourOf(t.project_id) && <Chip colour={colourOf(t.project_id)!} />}
                <span className="grow">{t.title}</span>
                {t.due && <span className={`end num${t.due < day ? ' late' : ''}`}>{t.due}</span>}
              </div>
            ))
          )}
        </section>
        </div>
      </div>
      <ExpiringLots />
    </div>
  )
}
