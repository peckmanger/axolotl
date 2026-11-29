import { formatDuration, plateWells, wellCounts, type Module, type PlateModule } from '../domain/modules'
import type { ProtocolVersion } from '../domain/protocols'
import { replay, snapshotOf, stepsOf, type Entry, type Run } from '../domain/runs'

// One neutral document shape that every export format renders. The protocol
// and the run are turned into it once, so Markdown, plain text and the A4
// print view can never drift apart or disagree about what happened.

export type Block =
  | { kind: 'heading'; text: string; level: 1 | 2 | 3 }
  | { kind: 'para'; text: string }
  | { kind: 'list'; items: { text: string; checked?: boolean }[]; ordered?: boolean }
  | { kind: 'table'; columns: string[]; rows: string[][]; title?: string }
  | { kind: 'kv'; rows: { label: string; value: string }[] }
  | { kind: 'note'; text: string; tone?: 'warning' | 'note' | 'tip' }
  | { kind: 'rule' }

export interface ExportDoc {
  title: string
  subtitle?: string
  meta: { label: string; value: string }[]
  blocks: Block[]
}

const when = (iso: string) =>
  new Date(iso).toLocaleString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' })
const clock = (iso: string) => new Date(iso).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })

/** The wells of a plate, as a grid you can read on paper. */
function plateTable(m: PlateModule): Block {
  const names = plateWells(m.format)
  const cols = Math.max(...names.map((w) => Number(w.slice(1))))
  const rows = [...new Set(names.map((w) => w[0]))]
  const legend = new Map(m.conditions.map((c) => [c.id, c.name || '—']))
  return {
    kind: 'table',
    title: m.title,
    columns: ['', ...Array.from({ length: cols }, (_, i) => String(i + 1))],
    rows: rows.map((r) => [r, ...Array.from({ length: cols }, (_, i) => legend.get(m.wells[`${r}${i + 1}`] ?? '') ?? '')]),
  }
}

/** One module as blocks. A run can supply what was entered against it. */
function moduleBlocks(m: Module, live?: { checks?: boolean[]; table?: string[][] }): Block[] {
  const head: Block[] = m.title ? [{ kind: 'heading', text: m.title, level: 3 }] : []
  switch (m.type) {
    case 'text':
      return [...head, { kind: 'para', text: m.body }]
    case 'checklist':
      return [...head, { kind: 'list', items: m.items.map((t, i) => ({ text: t, checked: live?.checks?.[i] ?? false })) }]
    case 'timer':
      return [...head, { kind: 'para', text: `Timer · ${m.label || 'Timer'} · ${formatDuration(m.seconds)}${m.note ? ` — ${m.note}` : ''}` }]
    case 'table':
      return [...head, { kind: 'table', columns: m.columns, rows: live?.table ?? m.rows }]
    case 'plate': {
      const counts = wellCounts(m)
      return [
        ...head,
        plateTable(m),
        { kind: 'kv', rows: m.conditions.map((c) => ({ label: c.name || '—', value: `${counts[c.id] ?? 0} wells` })) },
      ]
    }
    case 'reagent':
      return [...head, { kind: 'para', text: `${m.name || 'Reagent'} — ${m.amount} ${m.unit}${m.note ? ` (${m.note})` : ''}` }]
    case 'calculator': {
      const r = m.result
      if (!r) return [...head, { kind: 'para', text: 'Calculator — not worked out.' }]
      const tables = [...(r.table ? [r.table] : []), ...(r.tables ?? [])]
      return [
        ...head,
        { kind: 'para', text: r.summary },
        { kind: 'kv', rows: r.rows },
        ...tables.map((t): Block => ({ kind: 'table', title: t.title, columns: t.columns, rows: t.total ? [...t.rows, t.total] : t.rows })),
      ]
    }
    case 'equipment':
      return [...head, { kind: 'para', text: `Book ${m.name || 'equipment'} — ${m.leadDays} day${m.leadDays === 1 ? '' : 's'} ahead${m.note ? ` (${m.note})` : ''}` }]
    case 'callout':
      return [...head, { kind: 'note', text: m.body, tone: m.tone }]
    case 'day':
      return [{ kind: 'heading', text: m.label || `Day ${m.day}`, level: 1 }]
  }
}

/** The protocol as written: what you would hand someone to follow. */
export function protocolDoc(v: ProtocolVersion): ExportDoc {
  const steps = stepsOf(v)
  const blocks: Block[] = []
  let day: string | null = null
  for (const s of steps) {
    if (s.day !== day) {
      day = s.day
      if (day) blocks.push({ kind: 'heading', text: day, level: 1 })
    }
    blocks.push({ kind: 'heading', text: `Step ${s.index + 1}`, level: 2 })
    for (const m of s.modules) blocks.push(...moduleBlocks(m))
  }
  return {
    title: v.name,
    subtitle: `Version ${v.version_no}${v.locked ? '' : ' (draft)'}`,
    meta: [
      ...(v.folder ? [{ label: 'Folder', value: v.folder }] : []),
      ...(v.tags.length ? [{ label: 'Tags', value: v.tags.join(', ') }] : []),
      { label: 'Steps', value: String(steps.length) },
    ],
    blocks,
  }
}

/** The run as executed: the protocol, what was ticked, and everything recorded against it. */
export function runDoc(run: Run, entries: Entry[], opts: { experiment?: string | null } = {}): ExportDoc {
  const v = snapshotOf(run)
  const state = replay(entries)
  const steps = stepsOf(v)
  const notesFor = (key: string) => state.notes.filter((n) => n.step_id === key)
  const deviations = state.notes.filter((n) => n.kind === 'deviation')

  const blocks: Block[] = []
  if (deviations.length) {
    blocks.push({ kind: 'heading', text: `Deviations (${deviations.length})`, level: 1 })
    for (const d of deviations) {
      const s = steps.find((x) => x.key === d.step_id)
      blocks.push({ kind: 'note', text: `${s ? `Step ${s.index + 1}` : 'General'} · ${clock(d.recorded_at)} — ${String(d.body.text ?? '')}`, tone: 'warning' })
    }
    blocks.push({ kind: 'rule' })
  }

  let day: string | null = null
  for (const s of steps) {
    if (s.day !== day) {
      day = s.day
      if (day) blocks.push({ kind: 'heading', text: day, level: 1 })
    }
    blocks.push({ kind: 'heading', text: `Step ${s.index + 1}${state.done.has(s.key) ? ' ✓' : ''}`, level: 2 })
    for (const m of s.modules) {
      const live = { checks: state.checks[s.key], table: state.tables[s.key] }
      const calc = state.calcs[s.key]
      blocks.push(...moduleBlocks(m.type === 'calculator' && calc ? { ...m, result: calc } : m, live))
    }
    for (const t of state.timers.filter((x) => x.stepId === s.key)) {
      blocks.push({ kind: 'para', text: `Timer "${t.label}" ${formatDuration(t.seconds)} — started ${clock(t.startedAt)}${t.stoppedAt ? `, stopped ${clock(t.stoppedAt)}` : ', not stopped'}` })
    }
    for (const n of notesFor(s.key)) {
      blocks.push({ kind: 'note', text: `${n.kind === 'deviation' ? 'Deviation' : 'Note'} · ${clock(n.recorded_at)} — ${String(n.body.text ?? '')}`, tone: n.kind === 'deviation' ? 'warning' : 'note' })
    }
  }

  const loose = state.notes.filter((n) => !n.step_id || !steps.some((s) => s.key === n.step_id))
  if (loose.length) {
    blocks.push({ kind: 'heading', text: 'Other notes', level: 1 })
    for (const n of loose) blocks.push({ kind: 'note', text: `${clock(n.recorded_at)} — ${String(n.body.text ?? '')}`, tone: n.kind === 'deviation' ? 'warning' : 'note' })
  }

  return {
    title: v.name,
    subtitle: `Run of version ${v.version_no}`,
    meta: [
      ...(opts.experiment ? [{ label: 'Experiment', value: opts.experiment }] : []),
      { label: 'Started', value: when(run.started_at) },
      ...(run.finished_at ? [{ label: 'Finished', value: when(run.finished_at) }] : []),
      { label: 'Status', value: run.status },
      { label: 'Steps done', value: `${steps.filter((s) => state.done.has(s.key)).length} of ${steps.length}` },
      ...(deviations.length ? [{ label: 'Deviations', value: String(deviations.length) }] : []),
      ...(run.device ? [{ label: 'Device', value: run.device }] : []),
    ],
    blocks,
  }
}
