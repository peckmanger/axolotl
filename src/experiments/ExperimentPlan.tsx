import { useMemo, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { eventRow, planExperiment } from '../domain/calendar'
import { experimentProtocols, experimentRow, withProtocols, type Experiment } from '../domain/projects'
import { groupTemplates, toVersion, type Template } from '../domain/protocols'
import { isOpen } from '../domain/runs'
import { experimentTimeline, type Layout, type Timeline } from '../domain/schedule'
import { taskRow, toTask } from '../domain/tasks'
import { useAction } from '../lib/useAction'
import { useWorkingHours } from '../lib/workingHoursStore'
import type { WorkingHours } from '../domain/workingHours'
import { TimelineView } from '../plan/Timeline'
import { useEvents } from '../plan/usePlan'
import { startRun } from '../runs/startRun'
import { useRuns } from '../runs/useRuns'
import { useRecords, useStorage } from '../storage/StorageProvider'
import { useTodoRules } from '../domain/todoRules'
import { niceDay } from '../plan/Timeline'

// The experiment's protocols, in the order they are run, and the timeline and
// calendar entries that follow from them. Kept out of ProjectsPages so the
// scheduling has one home.

function useTemplateList(): Template[] {
  const versions = useRecords('protocol_versions')
  return useMemo(() => groupTemplates(versions.map((r) => toVersion(r.data))), [versions])
}

export interface ExperimentPlanData {
  protocols: { templateId: string; template: Template | null }[]
  timeline: Timeline
  equipment: { name: string; leadDays: number; protocol: number }[]
  layout: Layout
}

/** What the experiment's protocols add up to. The locked version when there is one, else the draft. */
export function planData(x: Experiment, templates: Template[], hours?: WorkingHours): ExperimentPlanData {
  const protocols = experimentProtocols(x).map((templateId) => ({ templateId, template: templates.find((t) => t.templateId === templateId) ?? null }))
  const known = protocols.filter((p) => p.template)
  const versions = known.map((p) => p.template!.runnable ?? p.template!.latest)
  const layout: Layout = x.settings.layout ?? 'sequence'
  const timeline = experimentTimeline(
    versions.map((v) => ({ name: v.name, modules: v.modules })),
    layout,
    x.settings.startTime ?? null,
    hours,
  )
  const equipment =
    x.settings.bookEquipment === false
      ? []
      : versions.flatMap((v, i) => v.modules.flatMap((m) => (m.type === 'equipment' ? [{ name: m.name || 'Equipment', leadDays: m.leadDays, protocol: i }] : [])))
  return { protocols, timeline, equipment, layout }
}

export function useExperimentPlan(x: Experiment): ExperimentPlanData {
  const templates = useTemplateList()
  const hours = useWorkingHours()
  return useMemo(() => planData(x, templates, hours), [x, templates, hours])
}

/** The protocols list: add, reorder, remove, run. */
export function ExperimentProtocols({ x, canAuthor }: { x: Experiment; canAuthor: boolean }) {
  const { storage } = useStorage()
  const navigate = useNavigate()
  const { busy, error, run } = useAction()
  const templates = useTemplateList()
  const runs = useRuns().filter((r) => r.run.experiment_ref === x.id)
  const ids = experimentProtocols(x)
  const [adding, setAdding] = useState('')

  const setIds = (next: string[]) => run(() => storage.save('experiments', experimentRow({ ...x, ...withProtocols(x, next) })))
  const move = (i: number, by: number) => {
    const next = ids.slice()
    const [it] = next.splice(i, 1)
    next.splice(i + by, 0, it)
    void setIds(next)
  }
  const choices = templates.filter((t) => !t.archived && !ids.includes(t.templateId))
  const layout = x.settings.layout ?? 'sequence'
  const hours = useWorkingHours()

  return (
    <section className="section" aria-labelledby="s-protocols">
      <div className="row-between">
        <h2 className="h2" id="s-protocols">
          {ids.length > 1 ? 'Protocols' : 'Protocol'}
        </h2>
        {ids.length > 1 && canAuthor && (
          <div className="seg seg-inline" role="radiogroup" aria-label="How the protocols are run">
            {(['sequence', 'parallel'] as Layout[]).map((l) => (
              <button
                key={l}
                type="button"
                role="radio"
                aria-checked={layout === l}
                aria-pressed={layout === l}
                disabled={busy}
                onClick={() => void run(() => storage.save('experiments', experimentRow({ ...x, settings: { ...x.settings, layout: l } })))}
              >
                {l === 'sequence' ? 'One after another' : 'In parallel'}
              </button>
            ))}
          </div>
        )}
      </div>
      {error && <p className="error" role="alert">{error}</p>}
      {ids.length === 0 && <div className="row muted">No protocol chosen.</div>}
      <ol className="proto-list">
        {ids.map((id, i) => {
          const t = templates.find((x) => x.templateId === id)
          const mine = runs.filter((r) => t?.versions.some((v) => v.id === r.run.protocol_version_id))
          return (
            <li key={id} className="proto-item">
              <div className="row">
                {ids.length > 1 && <span className="num step-no">{layout === 'parallel' ? '∥' : i + 1}</span>}
                <span className="grow">
                  {t ? (
                    <Link to={`/protocols/${t.templateId}`} className="strong">
                      {t.latest.name}
                    </Link>
                  ) : (
                    <span className="muted">A protocol that is no longer on this device</span>
                  )}
                </span>
                {t?.archived && <span className="tag idle">Archived</span>}
                {t && (t.runnable ? <span className="tag ok">v{t.runnable.version_no} ready</span> : <span className="tag warn">Not locked yet</span>)}
                {canAuthor && ids.length > 1 && (
                  <>
                    <button className="iconbtn sm" aria-label={`Move ${t?.latest.name ?? 'protocol'} up`} disabled={busy || i === 0} onClick={() => move(i, -1)}>
                      ↑
                    </button>
                    <button className="iconbtn sm" aria-label={`Move ${t?.latest.name ?? 'protocol'} down`} disabled={busy || i === ids.length - 1} onClick={() => move(i, 1)}>
                      ↓
                    </button>
                  </>
                )}
                {canAuthor && (
                  <button className="iconbtn sm" aria-label={`Remove ${t?.latest.name ?? 'protocol'}`} disabled={busy} onClick={() => void setIds(ids.filter((x) => x !== id))}>
                    ×
                  </button>
                )}
                {t?.runnable && (
                  <button
                    className="btn sm primary"
                    disabled={busy}
                    onClick={() =>
                      void run(async () => {
                        const r = await startRun(storage, t.runnable!, x, canAuthor)
                        navigate(`/runs/${r.id}`)
                      })
                    }
                  >
                    Start run
                  </button>
                )}
              </div>
              {mine.map(({ run: r, state }) => (
                <Link className="row link sub" key={r.id} to={`/runs/${r.id}`}>
                  <span className="grow">
                    Run {new Date(r.started_at).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })} · v{String(r.protocol_snapshot.version_no)}
                  </span>
                  <span className="muted num">{state.done.size} done</span>
                  <span className={`tag ${isOpen(r) ? 'live' : r.status === 'finished' ? 'ok' : 'warn'}`}>{r.status}</span>
                </Link>
              ))}
            </li>
          )
        })}
      </ol>
      {/* Runs from a protocol since taken off the list stay visible. */}
      {runs
        .filter((r) => !ids.some((id) => templates.find((t) => t.templateId === id)?.versions.some((v) => v.id === r.run.protocol_version_id)))
        .map(({ run: r, state }) => (
          <Link className="row link" key={r.id} to={`/runs/${r.id}`}>
            <span className="grow">
              Run {new Date(r.started_at).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })} · {String(r.protocol_snapshot.name ?? 'protocol')} v
              {String(r.protocol_snapshot.version_no)}
            </span>
            <span className="muted num">{state.done.size} done</span>
            <span className={`tag ${isOpen(r) ? 'live' : r.status === 'finished' ? 'ok' : 'warn'}`}>{r.status}</span>
          </Link>
        ))}
      {canAuthor && choices.length > 0 && (
        <form
          className="todo-add"
          onSubmit={(e) => {
            e.preventDefault()
            if (adding) void setIds([...ids, adding]).then(() => setAdding(''))
          }}
        >
          <select className="input" aria-label="Add a protocol" value={adding} onChange={(e) => setAdding(e.target.value)}>
            <option value="">{ids.length ? 'Add another protocol…' : 'Choose a protocol…'}</option>
            {choices.map((t) => (
              <option key={t.templateId} value={t.templateId}>
                {t.latest.name}
              </option>
            ))}
          </select>
          <button className="btn" disabled={busy || !adding}>
            Add
          </button>
        </form>
      )}
      {ids.length > 1 && (
        <p className="hint">
          {layout === 'sequence'
            ? `Each protocol starts when the one above it ends (the next morning if that is after ${hours.end}, the end of your working day). Reorder with the arrows.`
            : 'All protocols start together on the planned day.'}
        </p>
      )}
    </section>
  )
}

/**
 * The timeline and the calendar entries that follow from it. "Put on the
 * calendar" writes one entry per protocol day at its time and length, and the
 * bookings as to-dos; pressing it again replaces what it made before.
 */
export function ExperimentTimeline({ x, canAuthor }: { x: Experiment; canAuthor: boolean }) {
  const { storage } = useStorage()
  const { busy, error, run } = useAction()
  const events = useEvents()
  const tasks = useRecords('tasks').map((r) => toTask(r.data))
  const plan = useExperimentPlan(x)
  const hours = useWorkingHours()
  const mine = events.filter((e) => e.experiment_ref === x.id && !e.deleted_at)
  const madeTasks = tasks.filter((t) => t.experiment_ref === x.id && /^(Book |Get ready for )/.test(t.title))
  const rules = useTodoRules()
  const [ask, setAsk] = useState<{ title: string; falls: string; moveTo: string }[] | null>(null)

  const put = (weekend?: 'move' | 'keep') =>
    run(async () => {
      const now = new Date().toISOString()
      const p = planExperiment(x, plan.timeline, events, { tasks, equipment: plan.equipment, remindDaysBefore: x.settings.remindDaysBefore, hours, weekend: weekend ?? rules.weekendBooking })
      // A booking lands on a day you do not work: ask once, then carry on (V2.10.0).
      if (!weekend && rules.weekendBooking === 'ask' && p.weekend.length) return setAsk(p.weekend)
      setAsk(null)
      for (const old of p.replaces) await storage.save('calendar_events', eventRow({ ...old, deleted_at: now }))
      for (const old of p.retire) await storage.save('tasks', taskRow({ ...old, deleted_at: now }))
      for (const e of p.events) await storage.save('calendar_events', eventRow(e))
      for (const t of p.tasks) await storage.save('tasks', taskRow(t))
    })

  return (
    <section className="section" aria-labelledby="s-timeline">
      <div className="row-between">
        <h2 className="h2" id="s-timeline">
          Timeline
        </h2>
        <Link className="hint" to="/calendar">
          Open the calendar →
        </Link>
      </div>
      {error && <p className="error" role="alert">{error}</p>}
      {ask && (
        <div className="notice weekend-ask" role="alertdialog" aria-label="A booking falls on a day off">
          <p>
            {ask.length === 1
              ? `“${ask[0].title}” would be booked on ${niceDay(ask[0].falls)}, which is not a working day.`
              : `${ask.length} bookings fall on days you do not work.`}{' '}
            Move {ask.length === 1 ? 'it' : 'them'} to the working day before?
          </p>
          <div className="actions">
            <button className="btn primary" disabled={busy} onClick={() => void put('move')}>
              Move to {ask.length === 1 ? niceDay(ask[0].moveTo) : 'the day before'}
            </button>
            <button className="btn" disabled={busy} onClick={() => void put('keep')}>
              Leave {ask.length === 1 ? 'it' : 'them'} where {ask.length === 1 ? 'it falls' : 'they fall'}
            </button>
            <button type="button" className="linkbtn" onClick={() => setAsk(null)}>
              Cancel
            </button>
          </div>
        </div>
      )}
      <TimelineView
        timeline={plan.timeline}
        bookings={madeTasks.filter((t) => t.title.startsWith('Book ')).map((t) => ({ title: t.title.replace(/^Book /, ''), due: t.due, done: t.done }))}
        startDay={x.planned_date}
        showProtocols={plan.protocols.length > 1}
        emptyHint={plan.protocols.length ? 'The protocol has no steps yet.' : 'Choose a protocol to see how long this takes.'}
      />
      {canAuthor && (
        <div className="grid3" style={{ paddingTop: 12 }}>
          <div className="field">
            <label htmlFor="x-start">Day one starts at</label>
            <input
              id="x-start"
              className="input num"
              type="time"
              value={x.settings.startTime ?? ''}
              placeholder={hours.start}
              onChange={(e) => {
                const { startTime: _drop, ...rest } = x.settings
                void run(() => storage.save('experiments', experimentRow({ ...x, settings: e.target.value ? { ...rest, startTime: e.target.value } : rest })))
              }}
            />
            {!x.settings.startTime && <p className="hint">Empty: {hours.start}, when your working day starts.</p>}
          </div>
        </div>
      )}
      <h3 className="h3" style={{ marginTop: 18 }}>
        On the calendar
      </h3>
      {mine.length === 0 && madeTasks.length === 0 ? (
        <div className="row muted">Not on the calendar yet.</div>
      ) : (
        <>
          {mine
            .slice()
            .sort((a, b) => (a.day + (a.time ?? '')).localeCompare(b.day + (b.time ?? '')))
            .map((e) => (
              <div className="row" key={e.id}>
                <span className="num">{e.day}</span>
                <b className="num">{e.time ?? 'All day'}</b>
                <span className="grow">{e.title}</span>
              </div>
            ))}
          {madeTasks
            .filter((t) => !t.deleted_at)
            .map((t) => (
              <div className={`row${t.done ? ' done' : ''}`} key={t.id}>
                <span className="num">{t.due}</span>
                <span aria-hidden="true">{t.done ? '☑' : '☐'}</span>
                <span className="grow">{t.title}</span>
                <span className="muted small">To-do</span>
              </div>
            ))}
        </>
      )}
      {canAuthor && (
        <div className="actions">
          <button className="btn" disabled={busy || !x.planned_date || !plan.timeline.days.length} onClick={() => void put()}>
            {mine.length ? 'Re-plan from the timeline' : 'Put on the calendar'}
          </button>
        </div>
      )}
      <p className="hint">
        {!x.planned_date
          ? 'Give the experiment a planned date first.'
          : `One entry per day, timed and as long as the step estimates.${plan.equipment.length ? ` Bookings (${plan.equipment.map((e) => e.name).join(', ')}) become to-dos on the day to book.` : ''}`}
        {x.settings.remindDaysBefore ? ` A to-do is made ${x.settings.remindDaysBefore} day${x.settings.remindDaysBefore === 1 ? '' : 's'} before.` : ''}
        {mine.length ? ' Re-planning replaces these entries and the open to-dos it made.' : ''}
      </p>
    </section>
  )
}
