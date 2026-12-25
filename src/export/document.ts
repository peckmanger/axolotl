import { armLetter, conditionsFor, reactionCount, textForArm, type ConditionSet } from '../domain/conditions'
import { COMPUTER } from '../lib/platform'
import { dnaEntries, formatDuration, plateWells, wellCounts, type DnaSaved, type Module, type PlateModule } from '../domain/modules'
import { showCode, type Experiment, type Project } from '../domain/projects'
import type { ProtocolVersion } from '../domain/protocols'
import { byOf, replay, snapshotOf, stepsOf, type Entry, type Run } from '../domain/runs'
import { lotUseText, type LotUse } from '../domain/reagents'
import { tokensToText } from '../domain/hashCommands'
import { LANE_COLUMNS, laneRows, parseGelBlock, type GelData } from '../domain/gels'

const FENCE = /^\s*```\s*([A-Za-z]*)\s*$/
import { ladderById } from '../domain/ladders'

/** A gel or blot as blocks: one line about it, then the lane table. */
export function gelBlocks(g: GelData, title?: string): Block[] {
  const ladder = ladderById(g.ladderId)
  const facts = [g.kind === 'western' ? 'Western blot' : 'Agarose gel', g.percent, ladder ? `ladder ${ladder.name} (${ladder.supplier})` : null, g.primary ? `primary ${g.primary}` : null, g.secondary ? `secondary ${g.secondary}` : null]
  return [
    { kind: 'para', text: facts.filter(Boolean).join(' · ') },
    { kind: 'table', title, columns: LANE_COLUMNS, rows: laneRows(g, ladder?.name) },
    ...(g.note ? [{ kind: 'para', text: g.note } as Block] : []),
  ]
}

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
/** One module as print blocks, for the bench sheet (V2.8.0). */
export const blocksOfModule = (m: Module, conds?: ConditionSet | null): Block[] => moduleBlocks(m, undefined, conds)

/**
 * A DNA tool in the write-up. The numbers come from the snapshot the editor
 * saved, so an export is of what was planned, not of what this device would
 * work out today.
 */
function dnaBlocks(type: 'pcr' | 'digest' | 'gibson', saved: DnaSaved | undefined, note: string | undefined): Block[] {
  const what = type === 'pcr' ? 'PCR' : type === 'digest' ? 'Restriction digest' : 'Gibson assembly'
  if (!saved) return [{ kind: 'para', text: `${what} — not worked out.` }, ...(note ? [{ kind: 'para', text: note } as Block] : [])]
  return [
    { kind: 'para', text: saved.summary },
    { kind: 'kv', rows: saved.rows },
    ...(saved.table ? [{ kind: 'table', title: saved.table.title, columns: saved.table.columns, rows: saved.table.rows } as Block] : []),
    ...(saved.controls?.length ? [{ kind: 'table', title: 'Controls', columns: ['Set up as well'], rows: saved.controls.map((c) => [c]) } as Block] : []),
    ...(saved.warnings?.length ? saved.warnings.map((w): Block => ({ kind: 'note', text: w, tone: 'warning' })) : []),
    ...(note ? [{ kind: 'para', text: note } as Block] : []),
  ]
}

function moduleBlocks(m: Module, live?: { checks?: boolean[]; table?: string[][]; lot?: LotUse }, conds?: ConditionSet | null): Block[] {
  const head: Block[] = m.title ? [{ kind: 'heading', text: m.title, level: 3 }] : []
  // A step done per condition: one column per arm, read across to pipette.
  if (m.perCondition && conds?.arms.length && m.type !== 'conditions') {
    const columns = ['', ...conds.arms.map((a, i) => `${armLetter(i)} · ${a.name}`)]
    if (m.type === 'text' || m.type === 'callout')
      return [...head, { kind: 'table', columns, rows: [['', ...conds.arms.map((_, i) => tokensToText(textForArm(m.body, conds, i)))]] }]
    if (m.type === 'calculator' && m.armResults) {
      const labels = [...new Set(Object.values(m.armResults).flatMap((r) => r.rows.map((x) => x.label)))]
      return [
        ...head,
        { kind: 'table', columns, rows: [['Result', ...conds.arms.map((a) => m.armResults?.[a.id]?.summary ?? '—')], ...labels.map((l) => [l, ...conds.arms.map((a) => m.armResults?.[a.id]?.rows.find((x) => x.label === l)?.value ?? '—')])] },
      ]
    }
  }
  switch (m.type) {
    case 'text':
      return [...head, { kind: 'para', text: tokensToText(m.body) }]
    case 'checklist':
      return [...head, { kind: 'list', items: m.items.map((t, i) => ({ text: tokensToText(t), checked: live?.checks?.[i] ?? false })) }]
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
      return [
        ...head,
        { kind: 'para', text: `${m.name || 'Reagent'} — ${m.amount} ${m.unit}${m.note ? ` (${m.note})` : ''}` },
        ...(live?.lot ? [{ kind: 'para', text: lotUseText(live.lot) } as Block] : []),
      ]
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
      return [...head, { kind: 'note', text: tokensToText(m.body), tone: m.tone }]
    case 'incubation':
      return [...head, { kind: 'para', text: `Incubate · ${[m.incubator, m.temperature, formatDuration(m.seconds)].filter(Boolean).join(' · ')}${m.note ? ` — ${m.note}` : ''}` }]
    case 'imaging':
      return [...head, { kind: 'para', text: `Image on ${m.microscope || 'microscope'}${m.settings ? ` · ${m.settings}` : ''}${m.note ? ` — ${m.note}` : ''}` }]
    case 'gel':
      return [...head, ...gelBlocks(m.gel)]
    case 'day':
      return [{ kind: 'heading', text: m.label || `Day ${m.day}`, level: 1 }]
    // The section itself prints as the list at the top of the sheet, so the
    // element adds nothing of its own here (V2.25.0).
    case 'dna_used':
      return []
    case 'sequence':
      return [
        ...head,
        { kind: 'para', text: `${m.name || 'DNA sequence'} · ${m.circular ? 'circular' : 'linear'}${m.sequence ? ` · ${m.sequence.length} bp` : ''}${m.note ? ` — ${m.note}` : ''}` },
      ]
    case 'pcr':
    case 'digest':
    case 'gibson':
      return [...head, ...dnaBlocks(m.type, m.saved, m.note)]
    case 'instrument':
      return [...head, { kind: 'para', text: `Instrument${m.settings ? ` · ${m.settings}` : ''}${m.note ? ` — ${m.note}` : ''}` }]
    case 'mice':
      return [
        ...head,
        {
          kind: 'para',
          text: [
            `${m.mouseIds.length} ${m.mouseIds.length === 1 ? 'mouse' : 'mice'}`,
            m.groups.length ? `${m.groups.length} group${m.groups.length === 1 ? '' : 's'}: ${m.groups.map((g) => g.name).join(', ')}` : '',
            m.infection ? 'the day of the run is day 0' : '',
            m.parasite ? `infected with ${m.parasite}` : '',
            m.cellLine ? `cell line ${m.cellLine}${m.transfection ? ' (transfected)' : ''}` : '',
            m.bleedEveryDays ? `tail bleeds every ${m.bleedEveryDays} days` : '',
            m.note ?? '',
          ]
            .filter(Boolean)
            .join(' · '),
        },
      ]
    case 'conditions':
      return [
        { kind: 'heading', text: m.title || 'Conditions', level: 3 },
        {
          kind: 'table',
          columns: ['', 'Condition', ...m.set.variables.map((v) => `${v.name}${v.unit ? ` (${v.unit})` : ''}`)],
          rows: m.set.arms.map((a, i) => [armLetter(i), `${a.name}${a.control ? ` (${a.control} control)` : ''}`, ...m.set.variables.map((v) => a.values[v.id] ?? '')]),
        },
        ...(m.set.replicates > 1 ? [{ kind: 'para', text: `${m.set.replicates} replicates of each, ${reactionCount(m.set)} in all.` } as Block] : []),
      ]
  }
}

/**
 * "Plasmids/DNA used in this protocol" at the top of a print-out (V2.25.0):
 * the same pre-summary the app shows, so a sheet taken to the bench says what
 * the protocol works on before the first step.
 */
function dnaUsedBlocks(modules: Module[]): Block[] {
  const entries = dnaEntries(modules)
  if (!entries.length) return []
  return [
    { kind: 'heading', text: 'Plasmids/DNA used in this protocol', level: 2 },
    {
      kind: 'table',
      columns: ['Name', 'Length', 'Form', 'Note'],
      rows: entries.map((e) => [
        e.name || 'Unnamed',
        e.sequence ? `${e.sequence.length} bp` : '—',
        e.circular ? 'circular' : 'linear',
        e.note ?? '',
      ]),
    },
  ]
}

/** The protocol as written: what you would hand someone to follow. */
export function protocolDoc(v: ProtocolVersion): ExportDoc {
  const steps = stepsOf(v)
  const blocks: Block[] = [...dnaUsedBlocks(v.modules)]
  let day: string | null = null
  for (const s of steps) {
    if (s.day !== day) {
      day = s.day
      if (day) blocks.push({ kind: 'heading', text: day, level: 1 })
    }
    blocks.push({ kind: 'heading', text: `Step ${s.index + 1}`, level: 2 })
    for (const m of s.modules) blocks.push(...moduleBlocks(m, undefined, conditionsFor(v.modules, m.id)))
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
export function runDoc(
  run: Run,
  entries: Entry[],
  opts: {
    experiment?: string | null
    /** The experiment's files (V2.29.0): what was photographed or scanned belongs with the run that produced it. */
    attachments?: { name: string; caption?: string | null; kind?: string | null }[]
  } = {},
): ExportDoc {
  const v = snapshotOf(run)
  const state = replay(entries)
  const steps = stepsOf(v)
  const dnaUsed = dnaUsedBlocks(v.modules)
  // Entries by somebody else on the experiment say so (V2.35.0).
  const by = (e: Entry | undefined) => (e && byOf(e) ? `, ${byOf(e)!.name}` : '')
  const notesFor = (key: string) => state.notes.filter((n) => n.step_id === key)
  const deviations = state.notes.filter((n) => n.kind === 'deviation')

  const blocks: Block[] = [...dnaUsed]
  if (deviations.length) {
    blocks.push({ kind: 'heading', text: `Deviations (${deviations.length})`, level: 1 })
    for (const d of deviations) {
      const s = steps.find((x) => x.key === d.step_id)
      blocks.push({ kind: 'note', text: `${s ? `Step ${s.index + 1}` : 'General'} · ${clock(d.recorded_at)}${by(d)} — ${String(d.body.text ?? '')}`, tone: 'warning' })
    }
    blocks.push({ kind: 'rule' })
  }

  let day: string | null = null
  for (const s of steps) {
    if (s.day !== day) {
      day = s.day
      if (day) blocks.push({ kind: 'heading', text: day, level: 1 })
    }
    blocks.push({ kind: 'heading', text: `Step ${s.index + 1}${state.done.has(s.key) ? ` ✓${by(state.doneBy[s.key])}` : ''}`, level: 2 })
    for (const m of s.modules) {
      const live = { checks: state.checks[s.key], table: state.tables[s.key], lot: state.lots[m.id] }
      const calc = state.calcs[m.id] ?? state.calcs[s.key]
      blocks.push(...moduleBlocks(m.type === 'calculator' && calc ? { ...m, result: calc } : m, live, conditionsFor(v.modules, m.id)))
    }
    for (const t of state.timers.filter((x) => x.stepId === s.key)) {
      blocks.push({ kind: 'para', text: `Timer "${t.label}" ${formatDuration(t.seconds)} — started ${clock(t.startedAt)}${t.stoppedAt ? `, stopped ${clock(t.stoppedAt)}` : ', not stopped'}` })
    }
    for (const n of notesFor(s.key)) {
      blocks.push({ kind: 'note', text: `${n.kind === 'deviation' ? 'Deviation' : 'Note'} · ${clock(n.recorded_at)}${by(n)} — ${String(n.body.text ?? '')}`, tone: n.kind === 'deviation' ? 'warning' : 'note' })
    }
  }

  const extras = Object.entries(state.calcs).filter(([k]) => k.startsWith('extra:'))
  if (extras.length) {
    blocks.push({ kind: 'heading', text: 'Calculations added for this experiment', level: 1 })
    for (const [k, r] of extras) blocks.push(...moduleBlocks({ id: k, type: 'calculator', calc: r.calc, inputs: r.inputs, title: r.title, result: r }, {}))
  }

  const used = Object.values(state.lots)
  if (used.length) {
    blocks.push({ kind: 'heading', text: 'Reagent lots used', level: 1 })
    blocks.push({
      kind: 'table',
      columns: ['Reagent', 'Lot', 'Supplier', 'Expires'],
      rows: used.map((u) => [u.reagent, u.lot_no, [u.supplier, u.catalogue_no].filter(Boolean).join(' '), `${u.expires_on ?? '—'}${u.expired ? ' (past its date)' : ''}`]),
    })
  }

  // Files attached to the experiment this run belongs to (V2.29.0). The
  // files stay in the folder; the export says which ones there are, so a run
  // printed for a reviewer is not silently missing its gel pictures.
  const attachments = opts.attachments ?? []
  if (attachments.length) {
    blocks.push({ kind: 'heading', text: 'Attachments', level: 1 })
    blocks.push({ kind: 'table', columns: ['File', 'What it is'], rows: attachments.map((a) => [a.name, a.caption || a.kind || '']) })
    blocks.push({ kind: 'para', text: `The files themselves are in the lab book folder on the ${COMPUTER}, with the experiment.` })
  }

  const loose = state.notes.filter((n) => !n.step_id || !steps.some((s) => s.key === n.step_id))
  if (loose.length) {
    blocks.push({ kind: 'heading', text: 'Other notes', level: 1 })
    for (const n of loose) blocks.push({ kind: 'note', text: `${clock(n.recorded_at)}${by(n)} — ${String(n.body.text ?? '')}`, tone: n.kind === 'deviation' ? 'warning' : 'note' })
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

// ------------------------------------------------------------------ written text

const HEADING = /^(#{1,3})\s+(.*)$/
const BULLET = /^\s*[-*•]\s+/
const NUMBERED = /^\s*\d+[.)]\s+/
const CHECK = /^\s*[-*]\s+\[([ xX])\]\s+/
const QUOTE = /^>\s?/
const CALLOUT = /^\[!(warning|note|tip)\]\s*/i
const ROW = /^\s*\|(.*)\|\s*$/
const DIVIDER = /^\s*(---+|\*\*\*+)\s*$/

/**
 * The Markdown the notes and results editor writes, as blocks. It is parsed
 * rather than passed through so that every format — Markdown, plain text and
 * the A4 page — gets the same headings, tables and callouts.
 */
export function writtenBlocks(text: string, headingLevel: 2 | 3 = 3): Block[] {
  const lines = text.replace(/\r\n/g, '\n').split('\n')
  const out: Block[] = []
  let i = 0
  while (i < lines.length) {
    const line = lines[i]
    if (!line.trim()) {
      i++
      continue
    }
    const fence = FENCE.exec(line)
    if (fence) {
      const body: string[] = []
      i++
      while (i < lines.length && !/^\s*```\s*$/.test(lines[i])) body.push(lines[i++])
      i++
      if (fence[1] === 'gel') out.push(...gelBlocks(parseGelBlock(body.join('\n'))))
      else out.push({ kind: 'para', text: body.join('\n') })
      continue
    }
    if (DIVIDER.test(line)) {
      out.push({ kind: 'rule' })
      i++
      continue
    }
    const h = HEADING.exec(line)
    if (h) {
      const level = Math.min(3, headingLevel + h[1].length - 1) as 1 | 2 | 3
      out.push({ kind: 'heading', text: h[2], level })
      i++
      continue
    }
    if (QUOTE.test(line)) {
      const body: string[] = []
      while (i < lines.length && QUOTE.test(lines[i])) body.push(lines[i++].replace(QUOTE, ''))
      const c = CALLOUT.exec(body[0] ?? '')
      if (c) body[0] = body[0].replace(CALLOUT, '')
      out.push({ kind: 'note', text: body.join('\n').trim(), tone: (c?.[1].toLowerCase() as 'warning' | 'note' | 'tip') ?? 'note' })
      continue
    }
    if (ROW.test(line)) {
      const rows: string[][] = []
      while (i < lines.length && ROW.test(lines[i])) {
        const cells = lines[i++]
          .replace(ROW, '$1')
          .split('|')
          .map((c) => c.trim())
        if (!cells.every((c) => /^:?-{2,}:?$/.test(c))) rows.push(cells)
      }
      const [head, ...rest] = rows
      if (head) out.push({ kind: 'table', columns: head, rows: rest })
      continue
    }
    if (CHECK.test(line)) {
      const items: { text: string; checked: boolean }[] = []
      while (i < lines.length && CHECK.test(lines[i])) {
        const checked = (CHECK.exec(lines[i])?.[1] ?? ' ').toLowerCase() === 'x'
        items.push({ checked, text: lines[i++].replace(CHECK, '') })
      }
      out.push({ kind: 'list', items })
      continue
    }
    if (BULLET.test(line) || NUMBERED.test(line)) {
      const re = BULLET.test(line) ? BULLET : NUMBERED
      const items: { text: string }[] = []
      while (i < lines.length && re.test(lines[i]) && !CHECK.test(lines[i])) items.push({ text: lines[i++].replace(re, '') })
      out.push({ kind: 'list', items, ordered: re === NUMBERED })
      continue
    }
    const para: string[] = []
    const plain = (l: string) => l.trim() && !HEADING.test(l) && !BULLET.test(l) && !NUMBERED.test(l) && !QUOTE.test(l) && !ROW.test(l) && !DIVIDER.test(l)
    while (i < lines.length && plain(lines[i])) para.push(lines[i++])
    out.push({ kind: 'para', text: para.join('\n') })
  }
  return out
}

// ------------------------------------------------------------------ experiment

export interface ExperimentExport {
  experiment: Experiment
  project?: Project | null
  /** The protocol as it stands, included in full so the export reads on its own. */
  protocol?: ProtocolVersion | null
  /** Runs of this experiment, newest last, each with its entries. */
  runs?: { run: Run; entries: Entry[] }[]
  /** Files kept in the Mac folder for this experiment. */
  attachments?: { name: string; caption?: string | null; kind?: string | null }[]
}

/**
 * One experiment, whole: why it was done, how it was set up, the protocol it
 * followed, what the runs recorded, and the results. This is the thing that
 * is printed or pasted into an eLN.
 */
export function experimentDoc({ experiment: x, project, protocol, runs = [], attachments = [] }: ExperimentExport): ExportDoc {
  const s = x.settings
  const blocks: Block[] = []

  if (x.notes?.trim()) {
    blocks.push({ kind: 'heading', text: 'What this is, and why', level: 1 })
    blocks.push(...writtenBlocks(x.notes))
  }

  const setup: { label: string; value: string }[] = [
    ...(s.replicates && s.replicates > 1 ? [{ label: 'Replicates', value: String(s.replicates) }] : []),
    ...(s.samples?.length ? [{ label: 'Samples', value: s.samples.join(', ') }] : []),
    ...(s.remindDaysBefore ? [{ label: 'Reminder', value: `${s.remindDaysBefore} day${s.remindDaysBefore === 1 ? '' : 's'} before` }] : []),
  ]
  if (setup.length || s.setupNotes?.trim()) {
    blocks.push({ kind: 'heading', text: 'Setup', level: 1 })
    if (setup.length) blocks.push({ kind: 'kv', rows: setup })
    if (s.setupNotes?.trim()) blocks.push(...writtenBlocks(s.setupNotes))
  }

  const calcs = (s.calcs ?? []).filter((c) => c.result)
  if (calcs.length) {
    blocks.push({ kind: 'heading', text: 'Calculations changed for this experiment', level: 1 })
    blocks.push({ kind: 'note', tone: 'warning', text: 'These numbers differ from the protocol below, or were added to it, for this experiment only.' })
    for (const c of calcs) {
      const inProtocol = !!c.moduleId && !!protocol?.modules.some((m) => m.id === c.moduleId)
      blocks.push({ kind: 'heading', text: `${c.title}${inProtocol ? ' (adjusted)' : ' (added)'}`, level: 2 })
      blocks.push({ kind: 'para', text: c.result!.summary })
      if (c.result!.rows.length) blocks.push({ kind: 'kv', rows: c.result!.rows })
      for (const t of [...(c.result!.table ? [c.result!.table] : []), ...(c.result!.tables ?? [])]) blocks.push({ kind: 'table', title: t.title, columns: t.columns, rows: t.total ? [...t.rows, t.total] : t.rows })
      if (c.why?.trim()) blocks.push({ kind: 'para', text: `Why: ${c.why.trim()}` })
    }
  }

  if (protocol) {
    blocks.push({ kind: 'heading', text: `Protocol · ${protocol.name} v${protocol.version_no}${protocol.locked ? '' : ' (draft)'}`, level: 1 })
    blocks.push(...protocolDoc(protocol).blocks)
  }

  for (const { run, entries } of runs) {
    const doc = runDoc(run, entries)
    blocks.push({ kind: 'rule' })
    blocks.push({ kind: 'heading', text: `Run · ${doc.title} · ${when(run.started_at)}`, level: 1 })
    blocks.push({ kind: 'kv', rows: doc.meta })
    blocks.push(...doc.blocks)
  }

  blocks.push({ kind: 'rule' })
  blocks.push({ kind: 'heading', text: 'Results', level: 1 })
  blocks.push(...(x.results.trim() ? writtenBlocks(x.results) : [{ kind: 'para', text: 'Nothing written yet.' } as Block]))

  if (attachments.length) {
    blocks.push({ kind: 'heading', text: 'Attachments', level: 2 })
    blocks.push({
      kind: 'table',
      columns: ['File', 'What it is'],
      rows: attachments.map((a) => [a.name, a.caption || a.kind || '']),
    })
    blocks.push({ kind: 'para', text: `The files themselves are in the lab book folder on the ${COMPUTER}, next to this experiment.` })
  }

  // The signature, then every correction since, in order: the signed text above is never altered.
  if (x.signed_at) {
    blocks.push({ kind: 'rule' })
    blocks.push({ kind: 'heading', text: 'Signature', level: 1 })
    blocks.push({ kind: 'kv', rows: [{ label: 'Signed by', value: x.signed_by ?? '' }, { label: 'Signed at', value: when(x.signed_at) }, ...(x.witnesses ?? []).map((w) => ({ label: 'Witnessed by', value: `${w.name}, ${when(w.at)}` }))] })
    const corrections = x.corrections ?? []
    if (corrections.length) {
      blocks.push({ kind: 'heading', text: 'Corrections after signing', level: 2 })
      corrections.forEach((c, i) => {
        blocks.push({ kind: 'heading', text: `Correction ${i + 1} · ${when(c.at)} · ${c.author}`, level: 3 })
        blocks.push({ kind: 'para', text: `Reason: ${c.reason}` })
        blocks.push({ kind: 'para', text: c.text })
      })
    }
  }

  return {
    title: `${showCode(x.code)} ${x.name}`,
    subtitle: project ? `${showCode(project.code)} ${project.name}` : undefined,
    meta: [
      { label: 'Status', value: x.status },
      ...(x.signed_at ? [{ label: 'Signed', value: `${when(x.signed_at)} by ${x.signed_by ?? ''}${x.corrections?.length ? ` · ${x.corrections.length} correction${x.corrections.length === 1 ? '' : 's'}` : ''}` }] : []),
      ...(x.planned_date ? [{ label: 'Planned', value: x.planned_date }] : []),
      ...(protocol ? [{ label: 'Protocol', value: `${protocol.name} v${protocol.version_no}` }] : []),
      ...(runs.length ? [{ label: 'Runs', value: String(runs.length) }] : []),
    ],
    blocks,
  }
}
