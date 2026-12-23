import { showCode } from '../domain/codes'
import { useAttachments } from '../experiments/Attachments'
import { useEffect, useMemo, useRef, useState } from 'react'
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { dnaSectionOf, formatDuration, moduleSummary, type CalculatorModule, type Module, type ChecklistModule, type GelModule, type IncubationModule, type TableModule, type TimerModule } from '../domain/modules'
import { pauseAfter, type Pause } from '../domain/runFlow'
import { outputsOfRun } from '../domain/runOutputs'
import { TokenText } from '../protocols/HashInput'
import { Splash, dayAndTime } from './Splash'
import { clock, closeRun, extraCalcs, isOpen, newEntry, remaining, snapshotOf, stepsOf, tableValues, timerStart, timerStop, type Entry, type EntryKind, type Run, type RunState } from '../domain/runs'
import { experimentRow } from '../domain/projects'
import { runDoc } from '../export/document'
import { ExportButton } from '../export/ExportPanel'
import { useAction } from '../lib/useAction'
import { Empty, PageHead } from '../pages/Page'
import { ModuleView, TypeMark } from '../protocols/ModuleView'
import { RunGel } from '../gels/RunGel'
import { ProtocolModules } from '../protocols/Conditions'
import { By, RunPeople, useCrew } from '../sharing/RunPeople'
import { Shared } from '../sharing/Shared'
import { ShareButton } from '../sharing/ShareDialog'
import { useShareState } from '../sharing/useShares'
import { useCanAuthor, useOther, useStorage } from '../storage/StorageProvider'
import { askNotifications, primeAudio } from './alarm'
import { CalcResultView, OpenCalculator } from '../calc/CalcModule'
import type { Row } from '../storage/kinds'
import { useRuns } from './useRuns'
import { useExperiments } from '../projects/ProjectsPages'
import { RunReagent } from '../reagents/ReagentStep'
import { useWorkingHours } from '../lib/workingHoursStore'

const row = (x: object) => x as Row
const KEEP_UP_MS = 10_000

const fmt = (iso: string) => new Date(iso).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })

/** Keeps the screen on while a run is open (where the browser allows it). */
function useWakeLock(on: boolean) {
  useEffect(() => {
    if (!on || !('wakeLock' in navigator)) return
    let lock: { release(): Promise<void> } | null = null
    const get = () =>
      (navigator as unknown as { wakeLock: { request(t: 'screen'): Promise<{ release(): Promise<void> }> } }).wakeLock
        .request('screen')
        .then((l) => (lock = l))
        .catch(() => undefined)
    void get()
    const vis = () => document.visibilityState === 'visible' && void get()
    document.addEventListener('visibilitychange', vis)
    return () => {
      document.removeEventListener('visibilitychange', vis)
      void lock?.release().catch(() => undefined)
    }
  }, [on])
}

/** With several people on a run, looks for what the others did every few seconds instead of every minute. */
function useKeepUp(on: boolean) {
  const { storage } = useStorage()
  useEffect(() => {
    if (!on) return
    const t = setInterval(() => document.visibilityState === 'visible' && void storage.syncNow(), KEEP_UP_MS)
    return () => clearInterval(t)
  }, [storage, on])
}

export function RunPage() {
  const { id } = useParams()
  return (
    <Shared kind="runs" id={id}>
      <RunView id={id} />
    </Shared>
  )
}

function RunView({ id }: { id: string | undefined }) {
  const view = useRuns().find((r) => r.run.id === id)
  if (!view)
    return (
      <>
        <PageHead crumb="Lab book" title="Run not found" />
        <div className="page">
          <Link to="/book" className="linkbtn">Back to the lab book</Link>
        </div>
      </>
    )
  return <RunScreen run={view.run} state={view.state} entries={view.entries} />
}

function RunScreen({ run, state, entries }: { run: Run; state: RunState; entries: Entry[] }) {
  const other = useOther()
  const hours = useWorkingHours()
  const { storage } = useStorage()
  const { canAuthor } = useCanAuthor()
  const { busy, error, run: act } = useAction()
  const navigate = useNavigate()
  const [params, setParams] = useSearchParams()
  const [outline, setOutline] = useState(false)
  const [pause, setPause] = useState<Pause | null>(null)
  const introKey = `axolotl:run-intro:${run.id}`
  const [intro, setIntro] = useState(() => {
    try {
      return isOpen(run) && !other && entries.length === 0 && !sessionStorage.getItem(introKey)
    } catch {
      return false
    }
  })
  const closeIntro = () => {
    setIntro(false)
    try {
      sessionStorage.setItem(introKey, '1')
    } catch {
      // nothing to remember it in
    }
  }
  const [noteKind, setNoteKind] = useState<'note' | 'deviation' | null>(null)
  const [noteText, setNoteText] = useState('')
  const v = useMemo(() => snapshotOf(run), [run])
  const steps = useMemo(() => stepsOf(v), [v])
  const dnaSection = dnaSectionOf(v.modules)
  const experiments = useExperiments().live
  const experiment = experiments.find((e) => e.id === run.experiment_ref)
  // The experiment's files go into the run export too (V2.29.0).
  const attachments = useAttachments(run.experiment_ref ?? '')
  // Several protocols in one experiment: which one this is, and what comes next.
  const order = ((experiment?.settings as { protocols?: { templateId: string }[] } | undefined)?.protocols ?? []).map((p) => p.templateId)
  const templateId = v.template_id
  const place = order.indexOf(templateId)
  const hasNext = place >= 0 && place < order.length - 1
  // Somebody else's run takes your ticks and notes when you are on the
  // experiment (V2.35.0); starting and finishing it are the owner's.
  const open = isOpen(run) && (!other || other.edit)
  const closes = open && !other
  const me = useShareState()?.me
  const crew = useCrew(experiment, entries)
  const together = crew.others.length > 0
  useKeepUp(open && together)
  useWakeLock(open)

  const i = Math.min(Math.max(Number(params.get('step') ?? 1) - 1, 0), Math.max(steps.length - 1, 0))
  const step = steps[i]
  const go = (n: number) => {
    setParams({ step: String(n + 1) }, { replace: true })
    setNoteKind(null)
    window.scrollTo?.(0, 0)
  }
  const log = (kind: EntryKind, stepId: string | null, body: Record<string, unknown> = {}) => act(() => storage.save('run_entries', row(newEntry(run, kind, stepId, body))))

  const finish = (status: 'finished' | 'abandoned', ask = true) => {
    const undone = steps.filter((s) => !state.done.has(s.key)).length
    const q = status === 'finished' ? (undone ? `${undone} step(s) are not ticked off. Finish the run anyway?` : 'Finish the run?') : 'Abandon this run? It stays in the lab book, marked abandoned.'
    if ((ask || undone) && !confirm(q)) return
    void act(async () => {
      for (const t of state.timers.filter((t) => !t.stoppedAt)) await storage.save('run_entries', row(newEntry(run, 'timer', t.stepId, timerStop(t.id))))
      await storage.save('runs', row(closeRun(run, status)))
      if (canAuthor && experiment && !experiment.signed_at && status === 'finished' && !hasNext) await storage.save('experiments', experimentRow({ ...experiment, status: 'done' }))
      // V2.14.0: a finished run has made things. Go to the experiment with
      // the sheet open so they are named while they are still in your hand;
      // the experiment keeps a way back to it either way.
      const made = status === 'finished' && outputsOfRun(run).length > 0
      navigate(experiment && (hasNext || made) ? `/experiments/${experiment.id}${made ? '?outputs=1' : ''}` : '/book')
    })
  }

  const saveNote = () => {
    if (!noteKind || !noteText.trim()) return
    void log(noteKind, step?.key ?? null, { text: noteText.trim() }).then(() => {
      setNoteText('')
      setNoteKind(null)
    })
  }

  if (!step)
    return (
      <>
        <PageHead crumb="Run" title={v.name} />
        <div className="page">
          <Empty title="No steps">This protocol version has no steps.</Empty>
        </div>
      </>
    )

  const done = state.done.has(step.key)
  const stepNotes = state.notes.filter((n) => n.step_id === step.key)
  const last = i === steps.length - 1

  return (
    <div className="run">
      <PageHead
        crumb={`${experiment ? `${showCode(experiment.code)} · ` : ''}${v.name} · v${v.version_no}`}
        title={`Step ${i + 1} of ${steps.length}`}
        actions={
          <span className="actions tight" style={{ paddingTop: 0 }}>
            {closes && experiment && <ShareButton kind="experiment" id={experiment.id} title={experiment.name} add />}
            <ExportButton make={() => runDoc(run, entries, {
                  experiment: experiment ? `${showCode(experiment.code)} · ${experiment.name}` : null,
                  attachments: attachments.map((a) => ({ name: a.file_name, caption: a.caption, kind: a.kind })),
                })} label="Export run" />
            <button className="btn" onClick={() => setOutline((o) => !o)} aria-expanded={outline}>
              {outline ? 'Close outline' : 'Outline'}
            </button>
          </span>
        }
      />
      <div className="progress" aria-hidden="true">
        {steps.map((s) => (
          <i key={s.key} className={s.index === i ? 'c' : state.done.has(s.key) ? 'd' : ''} />
        ))}
      </div>
      {!open && (
        <div className="banner">
          <span>
            {isOpen(run) ? `${other?.name ?? 'Somebody'} is running this` : run.status === 'finished' ? 'Finished' : 'Abandoned'} {run.finished_at ? fmt(run.finished_at) : ''} · read only
          </span>
        </div>
      )}
      {error && <p className="error" role="alert">{error}</p>}

      <button type="button" className="whereami" onClick={() => setOutline(true)} aria-label="Open the outline">
        <span className="num">
          {i + 1}/{steps.length}
        </span>
        <span className="grow ellipsis">{step.day ? `${step.day} · ` : ''}{moduleSummary(step.modules[0])}</span>
        <span aria-hidden="true">☰</span>
      </button>
      {outline && (
        <div className="sheet-back" onClick={() => setOutline(false)}>
          <div className="sheet" role="dialog" aria-label="Outline" onClick={(e) => e.stopPropagation()}>
            <div className="sheet-head">
              <b>Outline</b>
              <span className="muted num">
                {state.done.size} of {steps.length} done
              </span>
              <button className="iconbtn" aria-label="Close the outline" onClick={() => setOutline(false)}>
                ×
              </button>
            </div>
        <ol className="outline" aria-label="Steps" ref={(el) => el?.querySelector('.outline-step.on')?.scrollIntoView?.({ block: 'center' })}>
          {steps.map((s) => (
            <li key={s.key}>
              {s.day && (s.index === 0 || steps[s.index - 1].day !== s.day) && <div className="outline-day">{s.day}</div>}
              <button
                className={`outline-step${s.index === i ? ' on' : ''}`}
                onClick={() => {
                  go(s.index)
                  setOutline(false)
                }}
              >
                <span className="num">{s.index + 1}</span>
                <TypeMark type={s.modules[0].type} />
                <span className="grow ellipsis">
                  {moduleSummary(s.modules[0])}
                  {s.modules.length > 1 ? ` + ${s.modules.length - 1} more` : ''}
                </span>
                {together && state.doneBy[s.key] && <By who={crew.author(state.doneBy[s.key])} when={state.doneBy[s.key].recorded_at} />}
                {state.done.has(s.key) && <span className="tick" aria-label="done">✓</span>}
                {state.notes.some((n) => n.step_id === s.key && n.kind === 'deviation') && <span className="tag warn">Deviation</span>}
              </button>
            </li>
          ))}
        </ol>
          </div>
        </div>
      )}
      {(
        <div className="page run-step">
          {step.day && <div className="reader-day">{step.day}</div>}
          {/* The step says it is a step. What is in it is right underneath,
              so listing the module types here only crowded the line. */}
          <div className="step-head">
            <span className="step-big">
              <small>Step</small> <b className="num">{i + 1}</b>
            </span>
            {done && <span className="tag ok">Done</span>}
            {done && together && state.doneBy[step.key] && <By who={crew.author(state.doneBy[step.key])} when={state.doneBy[step.key].recorded_at} />}
          </div>
          <ProtocolModules.Provider value={v.modules}>
            {/* What the protocol works on, folded away on the first step: at
                the bench the step comes first, but the DNA is one tap away
                when you are standing at the freezer (V2.25.0). */}
            {i === 0 && dnaSection && (
              <details className="run-dna">
                <summary>Plasmids/DNA used in this protocol</summary>
                <section className="run-module">
                  <ModuleView m={dnaSection} ctx="run" />
                </section>
              </details>
            )}
            {step.modules.map((m) => (
              <section key={m.id} className="run-module">
                <RunModule run={run} state={state} step={m} stepKey={step.key} open={open} log={log} />
              </section>
            ))}
          </ProtocolModules.Provider>

          {extraCalcs(state).length > 0 && (
            <details className="xextras">
              <summary>
                Calculations added for this experiment <span className="num muted">({extraCalcs(state).length})</span>
              </summary>
              {extraCalcs(state).map((r, n) => (
                <section key={n} className="run-module">
                  {r.title && <h3 className="mtitle">{r.title}</h3>}
                  <CalcResultView result={r} calc={r.calc} />
                </section>
              ))}
            </details>
          )}

          {stepNotes.length > 0 && (
            <ul className="notes">
              {stepNotes.map((n) => (
                <li key={n.id} className={n.kind}>
                  <span className="eyebrow">
                    {n.kind}
                    {together && ` by ${crew.author(n)?.name}`} · {fmt(n.recorded_at)}
                  </span>
                  {String(n.body.text ?? '')}
                </li>
              ))}
            </ul>
          )}

          {open && (
            <div className="actions">
              <button className="btn" onClick={() => setNoteKind(noteKind === 'note' ? null : 'note')} aria-pressed={noteKind === 'note'}>
                Note
              </button>
              <button className="btn" onClick={() => setNoteKind(noteKind === 'deviation' ? null : 'deviation')} aria-pressed={noteKind === 'deviation'}>
                Deviation
              </button>
            </div>
          )}
          {noteKind && (
            <div className="stack-s">
              <label className="eyebrow" htmlFor="note-text">
                {noteKind === 'deviation' ? 'What did you do differently?' : 'Note'}
              </label>
              <textarea id="note-text" className="input" rows={3} autoFocus value={noteText} onChange={(e) => setNoteText(e.target.value)} placeholder={noteKind === 'deviation' ? 'e.g. Spun 6 min instead of 5' : ''} />
              <div className="actions tight">
                <button className="btn primary" onClick={saveNote} disabled={busy || !noteText.trim()}>
                  Save {noteKind}
                </button>
                <button className="btn" onClick={() => setNoteKind(null)}>
                  Cancel
                </button>
              </div>
            </div>
          )}
          <RunPeople crew={crew} me={me} />
          {closes && (
            <div className="actions run-abandon">
              <button className="linkbtn" onClick={() => finish('abandoned')}>
                Abandon run
              </button>
            </div>
          )}
        </div>
      )}

      {intro && (
        <Splash tone="start" onClose={closeIntro} action="Begin">
          <small>{order.length > 1 && place >= 0 ? `Protocol ${place + 1} of ${order.length}` : 'Starting'}</small>
          <h1>{v.name}</h1>
          <p>
            v{v.version_no} · {steps.length} step{steps.length === 1 ? '' : 's'}
            {step.day ? ` · ${step.day}` : ''}
          </p>
        </Splash>
      )}
      {pause?.kind === 'day-end' && (
        <Splash
          tone="day"
          action={`On to ${pause.nextLabel ?? 'the next step'}`}
          onClose={() => {
            setPause(null)
            go(i + 1)
          }}
        >
          <small>{pause.dayLabel ? `${pause.dayLabel} done` : 'Done for today'}</small>
          <h1>See you {dayAndTime(pause.at)}</h1>
          <p>
            {pause.reason === 'incubation'
              ? `After ${formatDuration(pause.waitSeconds)} of incubation.`
              : pause.reason === 'time'
                ? `${pause.nextLabel ?? 'The next day'} starts at the time the protocol gives.`
                : `${pause.nextLabel ?? 'The next day'} starts at ${hours.start}, when your working day begins.`}
          </p>
        </Splash>
      )}
      {pause?.kind === 'protocol-end' && closes && (
        <Splash tone="end" action={hasNext ? 'Finish and set up the next protocol' : 'Finish the run'} onClose={() => (setPause(null), finish('finished', false))} secondary={{ label: 'Not yet', onClick: () => setPause(null) }}>
          <small>{order.length > 1 && place >= 0 ? `Protocol ${place + 1} of ${order.length} done` : 'Last step done'}</small>
          <h1>{hasNext ? 'Protocol complete' : 'Experiment complete'}</h1>
          <p>{v.name}</p>
        </Splash>
      )}

      <nav className="runnav" aria-label="Step navigation">
        <button className="btn" onClick={() => go(i - 1)} disabled={i === 0}>
          ‹ Prev
        </button>
        {open ? (
          done ? (
            <button className="btn" onClick={() => void log('step_undone', step.key)} disabled={busy}>
              Undo done
            </button>
          ) : (
            <button
              className="btn primary"
              disabled={busy}
              onClick={() =>
                void log('step_done', step.key).then(() => {
                  const p = open ? pauseAfter(v.modules, i, new Date(), hours.start) : null
                  if (p) setPause(p)
                  else if (!last) go(i + 1)
                })
              }
            >
              ✓ Done
            </button>
          )
        ) : (
          <span />
        )}
        {last && closes ? (
          <button className="btn dark" onClick={() => finish('finished')} disabled={busy}>
            Finish run
          </button>
        ) : (
          <button className="btn" onClick={() => go(i + 1)} disabled={last}>
            Next ›
          </button>
        )}
      </nav>
    </div>
  )
}

type Log = (kind: EntryKind, stepId: string | null, body?: Record<string, unknown>) => Promise<unknown>

/** A step during a run: interactive where it makes sense, otherwise the read-only module. */
function RunModule({ run, state, step, stepKey, open, log }: { run: Run; state: RunState; step: Module; stepKey: string; open: boolean; log: Log }) {
  switch (step.type) {
    case 'checklist':
      return <RunChecklist m={step} state={state} open={open} log={log} />
    case 'timer':
      return <RunTimer m={step} run={run} state={state} open={open} log={log} />
    case 'table':
      return step.editableAtRun ? <RunTable m={step} state={state} open={open} log={log} /> : <ModuleView m={step} ctx="run" />
    case 'calculator':
      return step.perCondition && step.armResults ? <ModuleView m={step} ctx="run" /> : <RunCalculator m={step} run={run} state={state} open={open} log={log} />
    case 'reagent':
      return <RunReagent m={step} run={run} state={state} open={open} stepKey={stepKey} />
    case 'incubation':
      return <RunIncubation m={step} run={run} state={state} open={open} log={log} />
    case 'gel':
      return <RunGelStep m={step} state={state} open={open} log={log} />
    default:
      return <ModuleView m={step} ctx="run" />
  }
}

/** During a run the calculator opens in its own tab; the result is logged, never overwritten. */
function RunCalculator({ m, run, state, open, log }: { m: CalculatorModule; run: Run; state: RunState; open: boolean; log: Log }) {
  const result = state.calcs[m.id] ?? m.result
  const fromRun = !!state.calcs[m.id]
  return (
    <div className="stack-s">
      <CalcResultView result={result} calc={m.calc} />
      {m.note && <p className="muted">{m.note}</p>}
      {fromRun && result?.from === 'experiment' && <p className="hint"><span className="tag warn">Deviation</span> Adjusted for this experiment, not the protocol&rsquo;s numbers.</p>}
      {fromRun && result?.from !== 'experiment' && <p className="hint">Worked out during this run.</p>}
      {open && (
        <div className="actions tight">
          <OpenCalculator
            m={result ? ({ ...m, result } as CalculatorModule) : m}
            runId={run.id}
            label={result ? 'Work it out again' : 'Open calculator'}
            onResult={(r) => void log('value', m.id, { kind: 'calc', result: r })}
          />
        </div>
      )}
    </div>
  )
}

function RunChecklist({ m, state, open, log }: { m: ChecklistModule; state: RunState; open: boolean; log: Log }) {
  const ticks = state.checks[m.id] ?? []
  return (
    <div>
      {m.title && <h3 className="mtitle">{m.title}</h3>}
      <ul className="checklist big">
        {m.items.map((it, j) =>
          it.trim() ? (
            <li key={j}>
              <label className="check">
                <input type="checkbox" checked={!!ticks[j]} disabled={!open} onChange={(e) => void log('value', m.id, { kind: 'check', item: j, checked: e.target.checked })} />
                <span>
                  <TokenText text={it} />
                </span>
              </label>
            </li>
          ) : null,
        )}
      </ul>
    </div>
  )
}

/** A gel at the bench: pour, load, run (V2.24.0). */
function RunGelStep({ m, state, open, log }: { m: GelModule; state: RunState; open: boolean; log: Log }) {
  const ticks = state.checks[m.id] ?? []
  const mine = state.timers.filter((t) => t.stepId === m.id)
  const active = mine.find((t) => !t.stoppedAt)
  const [now, setNow] = useState(Date.now())
  useEffect(() => {
    if (!active) return
    const t = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(t)
  }, [active])
  return (
    <div className="stack-s">
      {m.title && <h3 className="mtitle">{m.title}</h3>}
      <RunGel
        m={m}
        open={open}
        ticks={ticks}
        onTick={(index, checked) => void log('value', m.id, { kind: 'check', item: index, checked })}
        onTimer={(label, seconds) => {
          primeAudio()
          void askNotifications()
          void log('timer', m.id, timerStart(label, seconds))
        }}
        running={active ? { label: active.label, left: remaining(active, now) } : undefined}
      />
      {active && open && (
        <button className="btn dark block" onClick={() => void log('timer', m.id, timerStop(active.id))}>
          {remaining(active, now) <= 0 ? 'Stop alarm' : `Stop ${active.label}`}
        </button>
      )}
    </div>
  )
}

function RunTimer({ m, run, state, open, log }: { m: TimerModule; run: Run; state: RunState; open: boolean; log: Log }) {
  const mine = state.timers.filter((t) => t.stepId === m.id)
  const active = mine.find((t) => !t.stoppedAt)
  const [now, setNow] = useState(Date.now())
  useEffect(() => {
    if (!active) return
    const t = setInterval(() => setNow(Date.now()), 250)
    return () => clearInterval(t)
  }, [active])
  const left = active ? remaining(active, now) : m.seconds * 1000
  void run
  return (
    <div className="run-timer">
      <div className="strong">{m.label}</div>
      <div className={`clock-big num${active ? (left <= 0 ? ' over' : ' live') : ''}`} role="timer" aria-live="off">
        {clock(left)}
      </div>
      {m.note && <p className="muted">{m.note}</p>}
      {open &&
        (active ? (
          <button className="btn dark block" onClick={() => void log('timer', m.id, timerStop(active.id))}>
            {left <= 0 ? 'Stop alarm' : 'Stop timer'}
          </button>
        ) : (
          <button
            className="btn primary block"
            onClick={() => {
              primeAudio()
              void askNotifications()
              void log('timer', m.id, timerStart(m.label, m.seconds))
            }}
          >
            {mine.length ? 'Start again' : 'Start timer'}
          </button>
        ))}
      {mine.filter((t) => t.stoppedAt).length > 0 && (
        <p className="hint">
          {mine
            .filter((t) => t.stoppedAt)
            .map((t) => `Started ${fmt(t.startedAt)}, stopped after ${clock(Date.parse(t.stoppedAt!) - Date.parse(t.startedAt))}`)
            .join(' · ')}
        </p>
      )}
      <p className="hint">Timers keep running when you move to another step; they show at the top of every screen.</p>
    </div>
  )
}

function RunTable({ m, state, open, log }: { m: TableModule; state: RunState; open: boolean; log: Log }) {
  const saved = tableValues(m, state)
  const [rows, setRows] = useState(saved)
  const savedText = JSON.stringify(saved)
  // Values arriving from another device replace the table, unless you are typing in it.
  const editing = useRef(false)
  useEffect(() => {
    if (!editing.current) setRows(JSON.parse(savedText))
  }, [savedText])
  const commit = () => {
    editing.current = false
    if (JSON.stringify(rows) !== savedText) void log('value', m.id, { kind: 'table', rows })
  }
  return (
    <div>
      {m.title && <h3 className="mtitle">{m.title}</h3>}
      <div className="table-wrap">
        <table className="tbl edit">
          <thead>
            <tr>
              {m.columns.map((c, j) => (
                <th key={j} style={{ padding: '6px 8px' }}>
                  {c}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((r, a) => (
              <tr key={a}>
                {m.columns.map((c, b) => (
                  <td key={b}>
                    <input
                      aria-label={`Row ${a + 1}, ${c}`}
                      value={r[b] ?? ''}
                      disabled={!open}
                      onFocus={() => (editing.current = true)}
                      onChange={(e) => setRows(rows.map((row, x) => (x === a ? m.columns.map((_, y) => (y === b ? e.target.value : (row[y] ?? ''))) : row)))}
                      onBlur={commit}
                    />
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  )
}

/** An incubation: what, where and how long; a timer only when the protocol asks for one. */
function RunIncubation({ m, run, state, open, log }: { m: IncubationModule; run: Run; state: RunState; open: boolean; log: Log }) {
  return (
    <div className="stack-s">
      <ModuleView m={m} ctx="run" />
      {m.timer && <RunTimer m={{ id: m.id, type: 'timer', label: m.incubator ? `Incubate · ${m.incubator}` : 'Incubate', seconds: m.seconds, note: m.temperature }} run={run} state={state} open={open} log={log} />}
    </div>
  )
}
