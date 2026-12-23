import { stepGroups, type CalcSaved, type Module, type TableModule } from './modules'
import { toVersion, versionRow, type ProtocolVersion } from './protocols'
import type { ExperimentCalc } from './projects'
import { toLotUse, type LotUse } from './reagents'

// A run is one execution of a locked protocol version.
//
//   * The run carries a frozen copy of the version (protocol_snapshot). The
//     server refuses any change to it, so later edits to the protocol never
//     alter what the lab book says was done.
//   * Everything that happens during the run is an append-only entry:
//     step done/undone, notes, deviations, timer start/stop, values entered.
//     The current state of a run is worked out by replaying its entries.

export type RunStatus = 'running' | 'paused' | 'finished' | 'abandoned'
// 'outputs' (V2.14.0) is what a run decided to keep when it finished: the
// samples it made, and the labels it deliberately left as intermediates.
export type EntryKind = 'step_done' | 'step_undone' | 'note' | 'deviation' | 'timer' | 'value' | 'outputs'

export interface Run {
  id: string
  protocol_version_id: string | null
  experiment_ref: string | null
  protocol_snapshot: Record<string, unknown>
  status: RunStatus
  started_at: string
  finished_at: string | null
  device: string | null
}

export interface Entry {
  id: string
  run_id: string
  kind: EntryKind
  step_id: string | null
  body: Record<string, unknown>
  recorded_at: string
  /** The reagent lot a reagent step used (also copied into the body). Set only on those entries. */
  lot_id?: string | null
}

const STATUSES: RunStatus[] = ['running', 'paused', 'finished', 'abandoned']

export function toRun(d: Record<string, unknown>): Run {
  return {
    id: String(d.id),
    protocol_version_id: (d.protocol_version_id as string | null) ?? null,
    experiment_ref: (d.experiment_ref as string | null) ?? null,
    protocol_snapshot: (d.protocol_snapshot as Record<string, unknown>) ?? {},
    status: STATUSES.includes(d.status as RunStatus) ? (d.status as RunStatus) : 'running',
    started_at: String(d.started_at),
    finished_at: (d.finished_at as string | null) ?? null,
    device: (d.device as string | null) ?? null,
  }
}

export function toEntry(d: Record<string, unknown>): Entry {
  return {
    id: String(d.id),
    run_id: String(d.run_id),
    kind: d.kind as EntryKind,
    step_id: (d.step_id as string | null) ?? null,
    body: (d.body as Record<string, unknown>) ?? {},
    recorded_at: String(d.recorded_at),
    ...(typeof d.lot_id === 'string' ? { lot_id: d.lot_id } : {}),
  }
}

/** Who made this entry, when that is not whose run it is (V2.35.0). */
export const byOf = (e: Entry): { id: string; name: string } | null => (typeof e.body.by === 'string' ? { id: e.body.by, name: String(e.body.by_name ?? 'Somebody') } : null)

export const isOpen = (r: Run) => r.status === 'running' || r.status === 'paused'

/** Starts a run from a locked version. Refuses drafts: only locked versions are a fixed record. */
export function newRun(v: ProtocolVersion, experimentId: string | null, opts: { now?: Date; device?: string; newId?: () => string } = {}): Run {
  if (!v.locked) throw new Error('Lock the protocol before running it')
  return {
    id: (opts.newId ?? (() => crypto.randomUUID()))(),
    protocol_version_id: v.id,
    experiment_ref: experimentId,
    protocol_snapshot: structuredClone(versionRow(v)),
    status: 'running',
    started_at: (opts.now ?? new Date()).toISOString(),
    finished_at: null,
    device: opts.device ?? null,
  }
}

/** Only the fields that may change after the start: status and finish time. */
export function closeRun(r: Run, status: 'finished' | 'abandoned', now = new Date()): Run {
  return { ...r, status, finished_at: now.toISOString() }
}

export function newEntry(run: Run, kind: EntryKind, stepId: string | null, body: Record<string, unknown> = {}, now = new Date()): Entry {
  return { id: crypto.randomUUID(), run_id: run.id, kind, step_id: stepId, body, recorded_at: now.toISOString() }
}

/**
 * The entry recording which lot a reagent step used. The lot id also goes in
 * its own column so the server can answer "which runs used this lot"; it is
 * left off for a lot typed by hand, which has no id.
 */
export function lotEntry(run: Run, moduleId: string, use: LotUse & { kind: 'lot' }, now = new Date()): Entry {
  const e = newEntry(run, 'value', moduleId, { ...use }, now)
  return use.lot_id ? { ...e, lot_id: use.lot_id } : e
}

export const snapshotOf = (r: Run): ProtocolVersion => toVersion(r.protocol_snapshot)

// ------------------------------------------------------------------ steps

export interface Step {
  /** Position among steps, from 0. Day markers are not steps. */
  index: number
  /** Step id used in run entries (step done / undone). */
  key: string
  /** One or more modules shown together. */
  modules: Module[]
  /** The day marker this step falls under, if any. */
  day: string | null
}

export function stepsOf(v: ProtocolVersion): Step[] {
  const out: Step[] = []
  let day: string | null = null
  for (const g of stepGroups(v.modules)) {
    const first = g.modules[0]
    if (first.type === 'day') {
      day = first.label || `Day ${first.day}`
      continue
    }
    out.push({ index: out.length, key: g.key, modules: g.modules, day })
  }
  return out
}

/** The step that holds a module. */
export const stepOfModule = (steps: Step[], moduleId: string | null) => steps.find((s) => s.modules.some((m) => m.id === moduleId))

// ------------------------------------------------------------------ replay

export interface TimerState {
  id: string
  runId: string
  stepId: string | null
  label: string
  seconds: number
  startedAt: string
  endsAt: string
  stoppedAt: string | null
  /** Who started it, when that is not whose run it is. */
  by: string | null
}

export interface RunState {
  done: Set<string>
  /** step key → the entry that ticked it off */
  doneBy: Record<string, Entry>
  notes: Entry[]
  /** step id → ticked checklist items */
  checks: Record<string, boolean[]>
  /** step id → table values entered during the run */
  tables: Record<string, string[][]>
  /** module id → calculator result worked out during the run */
  calcs: Record<string, CalcSaved>
  /** module id → the reagent lot used at that step (the latest pick wins) */
  lots: Record<string, LotUse>
  timers: TimerState[]
}

export function replay(entries: Entry[]): RunState {
  const s: RunState = { done: new Set(), doneBy: {}, notes: [], checks: {}, tables: {}, calcs: {}, lots: {}, timers: [] }
  const sorted = [...entries].sort((a, b) => a.recorded_at.localeCompare(b.recorded_at) || a.id.localeCompare(b.id))
  for (const e of sorted) {
    const step = e.step_id ?? ''
    switch (e.kind) {
      case 'step_done':
        s.done.add(step)
        s.doneBy[step] = e
        break
      case 'step_undone':
        s.done.delete(step)
        delete s.doneBy[step]
        break
      case 'note':
      case 'deviation':
        s.notes.push(e)
        break
      case 'value':
        if (e.body.kind === 'check') {
          const list = [...(s.checks[step] ?? [])]
          list[Number(e.body.item)] = e.body.checked === true
          s.checks[step] = list
        } else if (e.body.kind === 'table' && Array.isArray(e.body.rows)) {
          s.tables[step] = e.body.rows as string[][]
        } else if (e.body.kind === 'calc' && e.body.result) {
          s.calcs[step] = e.body.result as CalcSaved
        } else if (e.body.kind === 'lot') {
          const use = toLotUse(e.body)
          if (use) s.lots[step] = use
        }
        break
      case 'timer': {
        const id = String(e.body.timer_id ?? e.id)
        if (e.body.action === 'start') {
          s.timers = s.timers.filter((t) => t.id !== id)
          s.timers.push({
            id,
            runId: e.run_id,
            stepId: e.step_id,
            label: String(e.body.label ?? 'Timer'),
            seconds: Number(e.body.seconds ?? 0),
            startedAt: e.recorded_at,
            endsAt: String(e.body.ends_at ?? new Date(Date.parse(e.recorded_at) + Number(e.body.seconds ?? 0) * 1000).toISOString()),
            stoppedAt: null,
            by: byOf(e)?.id ?? null,
          })
        } else if (e.body.action === 'stop') {
          const t = s.timers.find((x) => x.id === id)
          if (t && !t.stoppedAt) t.stoppedAt = e.recorded_at
        }
        break
      }
    }
  }
  return s
}

/** Body of a timer start entry. A new timer id each start, so a restart is a separate record. */
export function timerStart(label: string, seconds: number, now = new Date()) {
  return { action: 'start', timer_id: crypto.randomUUID(), label, seconds, ends_at: new Date(now.getTime() + seconds * 1000).toISOString() }
}

export const timerStop = (timerId: string) => ({ action: 'stop', timer_id: timerId })

/** Table values to show: what was entered during the run, else the protocol's own values. */
export function tableValues(m: TableModule, state: RunState): string[][] {
  return state.tables[m.id] ?? m.rows.map((r) => m.columns.map((_, j) => r[j] ?? ''))
}

// ------------------------------------------------------------------ clocks

/** 754000 ms → "12:34"; an hour or more → "1:02:03"; negative values are shown as overtime. */
export function clock(ms: number): string {
  const s = Math.floor(Math.abs(ms) / 1000)
  const h = Math.floor(s / 3600)
  const m = Math.floor((s % 3600) / 60)
  const sec = s % 60
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${ms < 0 ? '+' : ''}${h ? `${h}:${pad(m)}` : m}:${pad(sec)}`
}

export function remaining(t: TimerState, now: number): number {
  return Date.parse(t.endsAt) - now
}

// ------------------------------------------------------------------ experiment calculations

/** Step id under which a calculation added for an experiment (not in the protocol) is logged. */
export const extraCalcStep = (id: string) => `extra:${id}`

/**
 * The entries a run starts with when its experiment changed or added
 * calculations. Each one is logged twice: as the value, so the step shows the
 * experiment's numbers, and as a deviation, so the lab book says plainly that
 * the run did not follow the protocol's numbers and why.
 */
export function experimentCalcEntries(run: Run, calcs: ExperimentCalc[], now = new Date()): Entry[] {
  const steps = stepsOf(snapshotOf(run))
  const out: Entry[] = []
  let t = now.getTime()
  const at = () => new Date(t++)
  for (const c of calcs) {
    if (!c.result) continue
    const inProtocol = c.moduleId ? stepOfModule(steps, c.moduleId) : undefined
    const valueStep = inProtocol ? c.moduleId! : extraCalcStep(c.id)
    out.push(newEntry(run, 'value', valueStep, { kind: 'calc', result: { ...c.result, from: 'experiment', title: c.title } }, at()))
    const what = inProtocol ? `${c.title} adjusted for this experiment` : `${c.title} added for this experiment`
    out.push(newEntry(run, 'deviation', inProtocol?.key ?? null, { text: `${what}: ${c.result.summary}${c.why?.trim() ? ` (${c.why.trim()})` : ''}` }, at()))
  }
  return out
}

/** Calculations added for the experiment (not in the protocol), as the run recorded them. */
export function extraCalcs(state: RunState): (CalcSaved & { title?: string })[] {
  return Object.entries(state.calcs)
    .filter(([k]) => k.startsWith('extra:'))
    .map(([, v]) => v)
}
