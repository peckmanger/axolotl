import { newGel, type GelData } from './gels'
import { DIGEST_DEFAULTS, GIBSON_DEFAULTS, PCR_CONTROLS, type PcrControl } from './dnaPlans'
import type { GelRules } from './gelPlan'
import type { InstrumentType } from './instrumentRecords'
import { tokensToText } from './hashCommands'
import { newConditionSet, type ConditionSet } from './conditions'
import type { CalcOutput } from '../calc/types'

// The v1 module set for the protocol builder.
//
// A protocol version stores its modules as one JSON document
// (protocol_versions.modules), so new module types never need a database
// migration. `schema_version` on the version says how to read old ones.

export const MODULE_SCHEMA_VERSION = 1

/**
 * Where a module is being shown (V2.25.0). The same element has three jobs:
 *
 *   'edit' — the builder: every field, every knob.
 *   'plan' — a locked protocol, and a protocol sitting inside an experiment:
 *            what it will do, with the numbers worked out and nothing to tick.
 *   'run'  — the bench: what to pipette and what to set, first, and the
 *            reasoning after it.
 *
 * Views take it as a prop so each element can answer the question the context
 * actually asks.
 */
export type ViewCtx = 'edit' | 'plan' | 'run'

export type PlateFormat = 6 | 24 | 96 | 384
export type CalloutTone = 'warning' | 'note' | 'tip'

interface Base {
  id: string
  /** Optional heading shown above the module. */
  title?: string
  /**
   * Modules next to each other with the same step key form one step (e.g. a
   * text and a plate layout shown together). Missing = a step of its own.
   */
  step?: string
  /**
   * How long this takes by hand, in minutes, as written in the builder. A
   * step's estimate is the sum over its modules (timers count when longer).
   * Read by the timeline in schedule.ts.
   */
  estimateMinutes?: number
  /**
   * Minutes this step is moved from where it would start on its own (right
   * after everything before it). Negative overlaps it with the step before,
   * e.g. working during an incubation. Kept on the step's first module.
   */
  shiftMinutes?: number
  /** "09:00": when the protocol's first day starts. Only read on the first module. */
  dayStart?: string
  /** Done once per arm of the conditions above it, and shown as one column per arm (V2.2.0). */
  perCondition?: boolean
}

export interface TextModule extends Base { type: 'text'; body: string }
export interface ChecklistModule extends Base { type: 'checklist'; items: string[] }
export interface TimerModule extends Base { type: 'timer'; label: string; seconds: number; note?: string }
export interface TableModule extends Base { type: 'table'; columns: string[]; rows: string[][]; editableAtRun: boolean }
export interface PlateCondition { id: string; name: string; colour: string }
export interface PlateModule extends Base {
  type: 'plate'
  format: PlateFormat
  conditions: PlateCondition[]
  /** Well name (A1) → condition id. Wells not listed are empty. */
  wells: Record<string, string>
}
export interface ReagentModule extends Base {
  type: 'reagent'
  name: string
  amount: string
  unit: string
  note?: string
  /** The reagent on your shelf this step means, so a run can offer its lots. */
  reagentId?: string
  /** The recipe it is made from (V2.26.0), so Prep-ahead knows it has to be made rather than bought. */
  recipeId?: string
}
export interface CalcSaved {
  calc: CalcKind
  /** The inputs behind the result, so the calculator opens where you left it. */
  inputs: Record<string, unknown>
  summary: string
  rows: { label: string; value: string }[]
  table?: { title?: string; columns: string[]; rows: string[][]; total?: string[]; note?: string; spans?: { row: number; col: number; rows: number }[] }
  tables?: { title?: string; columns: string[]; rows: string[][]; total?: string[]; note?: string; spans?: { row: number; col: number; rows: number }[] }[]
  savedAt: string
  /** Set on a run's copy when the numbers came from the experiment, not the protocol or the bench. */
  from?: 'experiment'
  /** Numbers another calculator can take (V2.2.0). */
  outputs?: CalcOutput[]
  /** The calculation's name, for one added to an experiment (it has no module to take it from). */
  title?: string
}
export interface CalculatorModule extends Base {
  type: 'calculator'
  calc: CalcKind
  inputs: Record<string, unknown>
  note?: string
  /** Worked out in the calculator and shown in the step. */
  result?: CalcSaved
  /**
   * Inputs taken from an earlier calculator's result (V2.2.0): field key →
   * the module and output it comes from. Changing the earlier result reflows
   * this one.
   */
  links?: Record<string, { module: string; output: string }>
  /** Per condition: which arm variable goes into which field. */
  armField?: { field: string; variable: string }
  /** The worked-out result for each arm, when per condition. */
  armResults?: Record<string, CalcSaved>
  /** False to stop a how-many field following the conditions (arms × replicates). */
  countFromConditions?: boolean
}
/** The arms one protocol covers (see conditions.ts). */
export interface ConditionsModule extends Base { type: 'conditions'; set: ConditionSet }
export interface EquipmentModule extends Base { type: 'equipment'; name: string; leadDays: number; note?: string }
export interface DayModule extends Base {
  type: 'day'
  label: string
  day: number
  /** When work starts that day, HH:MM. Missing = 10:00, or later if an incubation is still running. */
  start?: string
}
export interface CalloutModule extends Base { type: 'callout'; tone: CalloutTone; body: string }
/**
 * Something sits in an incubator for a while. `seconds` is wall-clock waiting
 * time (days, hours, minutes and seconds added up), which the schedule reads:
 * an overnight incubation moves the next day's start. The bench timer is off
 * unless asked for, because nobody wants an alarm for a 16 h culture.
 */
export interface IncubationModule extends Base { type: 'incubation'; incubator: string; temperature: string; seconds: number; timer: boolean; note?: string }
/** Imaging on a named microscope, with what to set on it. */
export interface ImagingModule extends Base { type: 'imaging'; microscope: string; settings?: string; note?: string }
/** How a gel or blot is to be loaded: lanes, what goes in them, and the ladder. */
export interface GelModule extends Base {
  type: 'gel'
  gel: GelData
  /**
   * The step or element whose products this gel analyses (V2.24.0). With one
   * set, the lanes, the percentage and the ladder are worked out from it and
   * the plan can be put back into the lanes with one button.
   */
  analyses?: string
  /** Keep the lane plan in step with the source, rather than only when asked. */
  followSource?: boolean
  /** Settings' gel rules, overridden for this protocol only. */
  rules?: Partial<GelRules>
}

/**
 * What a DNA tool worked out, kept on the module the way a calculator keeps
 * its result (V2.22.0). The editor writes it on every change, so the phone,
 * the print-out and the eLN export can read the numbers without having to
 * fetch the sequence and work them out again. Anything that can recompute
 * (the editor, the run) does so and ignores this.
 */
export interface DnaSaved {
  summary: string
  rows: { label: string; value: string }[]
  table?: { title?: string; columns: string[]; rows: string[][] }
  /** The control reactions, in the words the step shows. */
  controls?: string[]
  warnings?: string[]
  savedAt: string
}

/**
 * A piece of DNA the protocol works on (V2.21.0): a plasmid from the
 * repository, or a sequence written into the protocol itself. It is the
 * anchor the PCR, digest and Gibson tools attach to.
 */
export interface SequenceModule extends Base {
  type: 'sequence'
  /** A plasmid in the repository. */
  plasmidId?: string
  /** Or a sequence of its own, pasted or uploaded. */
  name: string
  sequence?: string
  circular: boolean
  /** Which way the step shows it. */
  view: 'map' | 'sequence'
  note?: string
}

/** Amplifying part of a sequence (V2.22.0). */
export interface PcrModule extends Base {
  type: 'pcr'
  /** The sequence element this amplifies, by module id. */
  templateModule?: string
  /** Primers from the repository, or typed in. */
  forwardPrimerId?: string
  reversePrimerId?: string
  forward?: string
  reverse?: string
  polymeraseId: string
  reactions: number
  /** Controls, each of which becomes a reaction and a gel lane. */
  controls: PcrControl[]
  /** Carry the product on as a numbered fragment. */
  keepProduct: boolean
  note?: string
  saved?: DnaSaved
}

/** Cutting a sequence with restriction enzymes (V2.22.0). */
export interface DigestModule extends Base {
  type: 'digest'
  templateModule?: string
  enzymes: string[]
  dnaUg: number
  dnaNgPerUl: number
  reactionUl: number
  /** Fragments to carry on with, by their from-to key. */
  keep: string[]
  /** Set up each enzyme alone and an uncut control beside the double digest. */
  includeControls: boolean
  note?: string
  saved?: DnaSaved
}

/** Joining fragments by overlap (V2.22.0). */
export interface GibsonModule extends Base {
  type: 'gibson'
  /** Which fragment is the backbone, and which go into it, by product key. */
  vector?: string
  inserts: string[]
  /** How concentrated each piece is, ng/µL, by product key. */
  concentrations: Record<string, number>
  reactionUl: number
  vectorPmol: number
  insertRatio: number
  includeControls: boolean
  note?: string
  saved?: DnaSaved
}

/**
 * The "Plasmids/DNA used in this protocol" section (V2.25.0): a pre-summary
 * of every piece of DNA the protocol works on.
 *
 * It holds nothing itself. The DNA entries are the protocol's `sequence`
 * modules, which are kept at the head of the module list and shown inside
 * this section instead of as steps of their own, so there is one place where
 * DNA comes in and the steps below only choose from it.
 */
export interface DnaUsedModule extends Base { type: 'dna_used'; note?: string }

/**
 * The mice a protocol works on (V2.M2.0): the "Mice" element.
 *
 * It names the animals from the Mouse House, splits them into the study's
 * groups, and says what they are given. Starting a run from a protocol that
 * holds one links those mice to the experiment, and when `infection` is set
 * the day of the run becomes their infection day, which is day 0 of their
 * counts and of their tail bleeds.
 */
export interface MiceModule extends Base {
  type: 'mice'
  /** Mice from the Mouse House, by record id. */
  mouseIds: string[]
  /** The arms of the study. A mouse in no group is simply ungrouped. */
  groups: { id: string; name: string; mouseIds: string[] }[]
  /** This step is the infection: the run's day becomes each mouse's day 0. */
  infection: boolean
  /** What they are infected with. */
  parasite?: string
  /** The cell line given, and whether that line came out of a transfection. */
  cellLine?: string
  transfection: boolean
  /** Tail bleeds every so many days, where this study differs from Settings. */
  bleedEveryDays?: number
  note?: string
}

/** A machine from the instrument list, attached to a step or standing alone (V2.20.0). */
export interface InstrumentModule extends Base {
  type: 'instrument'
  instrumentId?: string
  /** What to set on it for this step. */
  settings?: string
  note?: string
  /** Which kinds to offer when nothing is chosen yet. */
  want?: InstrumentType[]
}

export type Module =
  | TextModule
  | ChecklistModule
  | TimerModule
  | TableModule
  | PlateModule
  | ReagentModule
  | CalculatorModule
  | EquipmentModule
  | DayModule
  | CalloutModule
  | IncubationModule
  | ImagingModule
  | GelModule
  | ConditionsModule
  | DnaUsedModule
  | SequenceModule
  | PcrModule
  | DigestModule
  | GibsonModule
  | InstrumentModule
  | MiceModule

export type ModuleType = Module['type']

export const CALC_KINDS = [
  { id: 'molarity', label: 'Molarity' },
  { id: 'stock', label: 'Stock and working solution' },
  { id: 'dilution', label: 'Dilution (C1V1 = C2V2)' },
  { id: 'percent', label: 'Weight/volume %' },
  { id: 'agarose', label: 'Agarose gel' },
  { id: 'rcf', label: 'RCF ↔ RPM' },
  { id: 'sds_page', label: 'SDS-PAGE gel' },
  { id: 'pcr', label: 'PCR master mix' },
  { id: 'gibson', label: 'Gibson assembly' },
  { id: 'master_mix', label: 'Master mix (generic)' },
  { id: 'medium', label: 'Medium / buffer' },
  { id: 'culture_split', label: 'Culture split' },
] as const
export type CalcKind = (typeof CALC_KINDS)[number]['id']

export interface ModuleInfo {
  type: ModuleType
  label: string
  /** One line for the palette. */
  hint: string
  /** CSS colour for the small type square. */
  colour: string
}

export const MODULE_INFO: ModuleInfo[] = [
  { type: 'text', label: 'Text', hint: 'Instruction, with **bold** and - lists', colour: 'var(--k-text)' },
  { type: 'checklist', label: 'Checklist', hint: 'Sub-steps to tick off', colour: 'var(--k-checklist)' },
  { type: 'timer', label: 'Timer', hint: 'Named duration to start at the bench', colour: 'var(--k-timer)' },
  { type: 'table', label: 'Table', hint: 'Values, editable during the run', colour: 'var(--k-table)' },
  { type: 'plate', label: 'Plate', hint: '6 / 24 / 96 / 384 wells with a legend', colour: 'var(--k-plate)' },
  { type: 'reagent', label: 'Reagent', hint: 'From your reagents; the run records the lot', colour: 'var(--k-reagent)' },
  { type: 'calculator', label: 'Calculator', hint: 'Result saved with the run', colour: 'var(--k-calc)' },
  { type: 'equipment', label: 'Equipment booking', hint: 'Kit to reserve in advance', colour: 'var(--k-equip)' },
  { type: 'day', label: 'Day marker', hint: 'Splits the protocol across days', colour: 'var(--k-day)' },
  { type: 'callout', label: 'Callout', hint: 'Warning, note or tip', colour: 'var(--k-warning)' },
  { type: 'incubation', label: 'Incubation', hint: 'Incubator, temperature and how long', colour: 'var(--k-incub)' },
  { type: 'imaging', label: 'Imaging', hint: 'Which microscope, and its settings', colour: 'var(--k-imaging)' },
  { type: 'gel', label: 'Gel / blot loading', hint: 'Lanes, samples and a ladder', colour: 'var(--k-gel)' },
  { type: 'conditions', label: 'Conditions', hint: 'The arms: vehicle, 5 mM, 10 mM…', colour: 'var(--k-plate)' },
  { type: 'dna_used', label: 'Plasmids/DNA used', hint: 'The section at the top: everything this protocol works on', colour: 'var(--k-seq)' },
  { type: 'sequence', label: 'DNA sequence', hint: 'A plasmid or sequence the DNA tools work on', colour: 'var(--k-seq)' },
  { type: 'pcr', label: 'PCR', hint: 'Primers on a sequence: product, Tm and cycling', colour: 'var(--k-pcr)' },
  { type: 'digest', label: 'Restriction digest', hint: 'Enzymes, cut sites, fragments and the reaction', colour: 'var(--k-digest)' },
  { type: 'gibson', label: 'Gibson assembly', hint: 'Join the fragments you kept, in picomoles', colour: 'var(--k-gibson)' },
  { type: 'instrument', label: 'Instrument', hint: 'Which machine, and what to set on it', colour: 'var(--k-instrument)' },
  { type: 'mice', label: 'Mice', hint: 'Which mice, their groups, and what they are given', colour: 'var(--k-mice)' },
]

/**
 * How the builder's palette is laid out. Calculators and tools are lists you
 * open, so you pick the exact calculator (or tool) instead of adding a
 * generic one and choosing inside it.
 */
export const PALETTE_GROUPS: { id: string; label: string; types: ModuleType[]; folded?: boolean }[] = [
  { id: 'write', label: 'Write', types: ['text', 'checklist', 'callout', 'day', 'conditions'] },
  { id: 'bench', label: 'At the bench', types: ['timer', 'incubation', 'imaging', 'reagent', 'equipment', 'instrument'] },
  { id: 'animals', label: 'Animals', types: ['mice'], folded: true },
  { id: 'dna', label: 'DNA', types: ['dna_used', 'sequence', 'pcr', 'digest', 'gibson'], folded: true },
  { id: 'tools', label: 'Tools', types: ['table', 'plate', 'gel'], folded: true },
]

export const moduleInfo = (t: ModuleType) => MODULE_INFO.find((m) => m.type === t)!

/** Colours for plate conditions and project chips. Never the signal orange. */
export const SWATCHES = ['#00a9cc', '#7b5cff', '#ffb800', '#00875a', '#ff3b30', '#2f6fed', '#e0469a', '#8a6d3b', '#6e6e6e', '#0b0b0b']

const newId = () => crypto.randomUUID()

export function newModule(type: ModuleType, id: string = newId()): Module {
  switch (type) {
    case 'text':
      return { id, type, body: '' }
    case 'checklist':
      return { id, type, items: [''] }
    case 'timer':
      return { id, type, label: 'Incubate', seconds: 10 * 60 }
    case 'table':
      return { id, type, columns: ['Sample', 'Value'], rows: [['', '']], editableAtRun: true }
    case 'plate':
      return { id, type, format: 96, conditions: [{ id: newId(), name: 'Condition 1', colour: SWATCHES[0] }], wells: {} }
    case 'reagent':
      return { id, type, name: '', amount: '', unit: 'µl' }
    case 'calculator':
      return { id, type, calc: 'dilution', inputs: {} }
    case 'equipment':
      return { id, type, name: '', leadDays: 1 }
    case 'day':
      return { id, type, label: 'Day 1', day: 1 }
    case 'callout':
      return { id, type, tone: 'warning', body: '' }
    case 'incubation':
      return { id, type, incubator: '', temperature: '37 °C', seconds: 60 * 60, timer: false }
    case 'imaging':
      return { id, type, microscope: '' }
    case 'gel':
      return { id, type, gel: newGel('agarose') }
    case 'conditions':
      return { id, type, set: newConditionSet() }
    case 'dna_used':
      return { id, type }
    case 'sequence':
      return { id, type, name: '', circular: true, view: 'map' }
    case 'pcr':
      return { id, type, polymeraseId: 'q5', reactions: 1, controls: PCR_CONTROLS.filter((c) => c.byDefault).map((c) => c.id), keepProduct: true }
    case 'digest':
      return { id, type, enzymes: [], dnaUg: DIGEST_DEFAULTS.dnaUg, dnaNgPerUl: DIGEST_DEFAULTS.dnaNgPerUl, reactionUl: DIGEST_DEFAULTS.reactionUl, keep: [], includeControls: true }
    case 'gibson':
      return {
        id,
        type,
        inserts: [],
        concentrations: {},
        reactionUl: GIBSON_DEFAULTS.reactionUl,
        vectorPmol: GIBSON_DEFAULTS.vectorPmol,
        insertRatio: GIBSON_DEFAULTS.insertRatio,
        includeControls: true,
      }
    case 'instrument':
      return { id, type }
    case 'mice':
      return { id, type, mouseIds: [], groups: [], infection: false, transfection: false }
  }
}

/**
 * The day marker a new one should be: one day on from the markers already in
 * the protocol, keeping whatever wording they use ("Day 2" → "Day 3",
 * "Harvest 1" → "Harvest 2"). Still editable by hand afterwards.
 */
export function nextDayMarker(modules: Module[]): { day: number; label: string } {
  const days = modules.filter((m): m is DayModule => m.type === 'day')
  if (!days.length) return { day: 1, label: 'Day 1' }
  const day = Math.max(...days.map((d) => d.day || 0)) + 1
  const last = days[days.length - 1]
  const m = /^(.*?)(\d+)(\D*)$/.exec(last.label ?? '')
  return { day, label: m ? `${m[1]}${day}${m[3]}` : `Day ${day}` }
}

/** A copy with fresh ids (module and plate conditions), for "Duplicate". */
export function cloneModule(m: Module): Module {
  const copy = JSON.parse(JSON.stringify(m)) as Module
  copy.id = newId()
  if (m.type !== 'day') copy.step = stepKey(m) // the copy joins the same step
  if (copy.type === 'plate') {
    const map = new Map(copy.conditions.map((c) => [c.id, newId()]))
    copy.conditions = copy.conditions.map((c) => ({ ...c, id: map.get(c.id)! }))
    copy.wells = Object.fromEntries(Object.entries(copy.wells).map(([w, c]) => [w, map.get(c) ?? c]))
  }
  return copy
}

// ------------------------------------------------------------------ plates

export const PLATE_SHAPE: Record<PlateFormat, { rows: number; cols: number }> = {
  6: { rows: 2, cols: 3 },
  24: { rows: 4, cols: 6 },
  96: { rows: 8, cols: 12 },
  384: { rows: 16, cols: 24 },
}

export const rowLetter = (r: number) => String.fromCharCode(65 + r)
export const wellName = (r: number, c: number) => `${rowLetter(r)}${c + 1}`

/** Every well name of a plate, row by row. */
export function plateWells(format: PlateFormat): string[] {
  const { rows, cols } = PLATE_SHAPE[format]
  const out: string[] = []
  for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) out.push(wellName(r, c))
  return out
}

/** Wells in the rectangle between two wells (inclusive), for drag-painting. */
export function wellRange(a: string, b: string): string[] {
  const parse = (w: string) => ({ r: w.charCodeAt(0) - 65, c: Number(w.slice(1)) - 1 })
  const p = parse(a)
  const q = parse(b)
  const out: string[] = []
  for (let r = Math.min(p.r, q.r); r <= Math.max(p.r, q.r); r++)
    for (let c = Math.min(p.c, q.c); c <= Math.max(p.c, q.c); c++) out.push(wellName(r, c))
  return out
}

/** Changing format drops wells that no longer exist. */
export function setPlateFormat(m: PlateModule, format: PlateFormat): PlateModule {
  const valid = new Set(plateWells(format))
  return { ...m, format, wells: Object.fromEntries(Object.entries(m.wells).filter(([w]) => valid.has(w))) }
}

export function wellCounts(m: PlateModule): Record<string, number> {
  const counts: Record<string, number> = {}
  for (const c of Object.values(m.wells)) counts[c] = (counts[c] ?? 0) + 1
  return counts
}

// ------------------------------------------------------------------ list edits

/** Moves the item at `from` so it ends up before the item that was at index `to` (to may equal length). */
export function moveItem<T>(list: T[], from: number, to: number): T[] {
  if (from < 0 || from >= list.length) return list
  const out = list.slice()
  const [item] = out.splice(from, 1)
  const at = to > from ? to - 1 : to
  out.splice(Math.max(0, Math.min(at, out.length)), 0, item)
  return out
}

export function insertAt<T>(list: T[], index: number, item: T): T[] {
  const out = list.slice()
  out.splice(Math.max(0, Math.min(index, out.length)), 0, item)
  return out
}

// ------------------------------------------------------------------ durations

export function formatDuration(seconds: number): string {
  const s = Math.max(0, Math.round(seconds))
  if (s >= 86400) {
    const d = Math.floor(s / 86400)
    const rest = s % 86400
    return `${d} d${rest ? ` ${formatDuration(rest)}` : ''}`
  }
  const h = Math.floor(s / 3600)
  const m = Math.floor((s % 3600) / 60)
  const sec = s % 60
  if (h) return `${h} h${m ? ` ${m} min` : ''}`
  if (m) return `${m} min${sec ? ` ${sec} s` : ''}`
  return `${sec} s`
}

/** A one-line summary of a module, for outlines and lists. */
export function moduleSummary(m: Module): string {
  const t = m.title?.trim()
  switch (m.type) {
    case 'text':
      return t || tokensToText(m.body.split('\n')[0]).replace(/[*_#-]/g, '').trim() || 'Text'
    case 'checklist':
      return t || `${m.items.filter((i) => i.trim()).length} items`
    case 'timer':
      return `${m.label || 'Timer'} · ${formatDuration(m.seconds)}`
    case 'table':
      return t || `Table ${m.columns.length} × ${m.rows.length}`
    case 'plate':
      return t || `${m.format}-well plate`
    case 'reagent':
      return [m.name || 'Reagent', [m.amount, m.unit].filter(Boolean).join(' ')].filter(Boolean).join(' · ')
    case 'calculator':
      return m.result?.summary || t || CALC_KINDS.find((c) => c.id === m.calc)?.label || 'Calculator'
    case 'equipment':
      return `${m.name || 'Equipment'} · book ${m.leadDays} day${m.leadDays === 1 ? '' : 's'} ahead`
    case 'day':
      return m.label || `Day ${m.day}`
    case 'callout':
      return t || m.body.split('\n')[0] || m.tone
    case 'incubation':
      return [t || m.incubator || 'Incubate', m.temperature, formatDuration(m.seconds)].filter(Boolean).join(' · ')
    case 'imaging':
      return t || `Image${m.microscope ? ` on ${m.microscope}` : ''}`
    case 'gel':
      return t || `${m.gel.kind === 'western' ? 'Western blot' : 'Gel'} · ${m.gel.lanes.length} lanes`
    case 'dna_used':
      return t || 'Plasmids/DNA used in this protocol'
    case 'sequence':
      return t || m.name || 'DNA sequence'
    case 'pcr':
      return t || 'PCR'
    case 'digest':
      return t || (m.enzymes.length ? `Digest · ${m.enzymes.join(' + ')}` : 'Restriction digest')
    case 'gibson':
      return t || `Gibson · ${m.inserts.length + (m.vector ? 1 : 0)} pieces`
    case 'instrument':
      return t || 'Instrument'
    case 'mice':
      return t || `${m.mouseIds.length} ${m.mouseIds.length === 1 ? 'mouse' : 'mice'}${m.groups.length ? ` · ${m.groups.map((g) => g.name).join(', ')}` : ''}`
    case 'conditions':
      return t || `${m.set.arms.length} condition${m.set.arms.length === 1 ? '' : 's'}${m.set.replicates > 1 ? ` × ${m.set.replicates}` : ''} · ${m.set.arms.map((a) => a.name).join(', ')}`
  }
}

/** Reads a modules array from storage, keeping only modules this version understands. */
export function readModules(raw: unknown): Module[] {
  if (!Array.isArray(raw)) return []
  const types = new Set(MODULE_INFO.map((m) => m.type))
  return raw.filter((m): m is Module => !!m && typeof m === 'object' && types.has((m as Module).type) && typeof (m as Module).id === 'string')
}

// ------------------------------------------------------------------ steps

export const stepKey = (m: Module) => m.step ?? m.id

export interface StepGroup {
  key: string
  /** Index in the flat module list of the first module. */
  start: number
  modules: Module[]
}

/** Splits the flat module list into steps. Day markers are always on their own. */
export function groupSteps(modules: Module[]): StepGroup[] {
  const out: StepGroup[] = []
  modules.forEach((m, i) => {
    const last = out[out.length - 1]
    if (last && m.type !== 'day' && last.modules[0].type !== 'day' && last.key === stepKey(m)) last.modules.push(m)
    else out.push({ key: m.type === 'day' ? m.id : stepKey(m), start: i, modules: [m] })
  })
  return out
}

// ------------------------------------------------- the DNA used at the top

/**
 * The module types that belong to the "Plasmids/DNA used" section rather than
 * to the steps: the section itself, and the DNA entries it lists.
 */
export const DNA_HEAD_TYPES: ModuleType[] = ['dna_used', 'sequence']
export const isDnaHead = (m: Module) => DNA_HEAD_TYPES.includes(m.type)

/** The section and its DNA entries, in order. */
export const dnaHead = (modules: Module[]): Module[] => modules.filter(isDnaHead)

/** The DNA entries themselves. */
export const dnaEntries = (modules: Module[]): SequenceModule[] => modules.filter((m): m is SequenceModule => m.type === 'sequence')

/**
 * Moves the section and its DNA entries to the head of the list, the section
 * first, each as a step of its own. Everything else keeps its order, so a
 * protocol reads the same with its DNA gathered at the top.
 */
export function hoistDnaHead(modules: Module[]): Module[] {
  const head = modules.filter(isDnaHead)
  if (!head.length) return modules
  const section = head.filter((m) => m.type === 'dna_used')
  const entries = head.filter((m) => m.type === 'sequence')
  const rest = modules.filter((m) => !isDnaHead(m))
  // Only one section: a second dragged in from the palette folds into the first.
  const order = [...section.slice(0, 1), ...entries].map((m) => {
    const copy = { ...m } as Module
    delete copy.step
    delete copy.shiftMinutes
    delete copy.estimateMinutes
    return copy
  })
  return [...order, ...rest]
}

/**
 * The section appears by itself as soon as the protocol has any DNA in it, so
 * nobody has to know it exists to get one.
 */
export function ensureDnaUsed(modules: Module[]): Module[] {
  const wants = modules.some((m) => m.type === 'sequence' || m.type === 'pcr' || m.type === 'digest' || m.type === 'gibson')
  if (!wants || modules.some((m) => m.type === 'dna_used')) return modules
  return [newModule('dna_used'), ...modules]
}

/**
 * The section to show above the steps, for a protocol written before the
 * section existed too: a locked version cannot be rewritten, so where it has
 * DNA entries but no section of its own it gets one to be read through.
 */
export function dnaSectionOf(modules: Module[]): DnaUsedModule | null {
  const own = modules.find((m): m is DnaUsedModule => m.type === 'dna_used')
  if (own) return own
  return modules.some((m) => m.type === 'sequence') ? { id: 'dna-used', type: 'dna_used' } : null
}

/** The steps proper: everything the DNA section covers is not a step. */
export const stepGroups = (modules: Module[]): StepGroup[] => groupSteps(modules).filter((g) => !isDnaHead(g.modules[0]))

/**
 * Makes step keys consistent after any edit: each step gets a key no other
 * step uses, and a module that is a step on its own carries no key.
 */
export function normaliseSteps(modules: Module[]): Module[] {
  const used = new Set<string>()
  const out: Module[] = []
  for (const g of groupSteps(modules)) {
    let key = g.key
    if (used.has(key)) key = g.modules[0].id
    if (used.has(key)) key = newId()
    used.add(key)
    for (const m of g.modules) {
      const copy = { ...m } as Module
      if (m.type === 'day' || (g.modules.length === 1 && key === m.id)) delete copy.step
      else copy.step = key
      out.push(copy)
    }
  }
  return out
}

/** Adds a module at the end of a step, or, with no step, as a new one at the end. */
export function addToStep(modules: Module[], key: string | null, m: Module): Module[] {
  const g = key === null ? undefined : groupSteps(modules).find((g) => g.key === key)
  if (!g) return normaliseSteps([...modules, m])
  const at = g.start + g.modules.length
  return normaliseSteps([...modules.slice(0, at), { ...m, step: g.key }, ...modules.slice(at)])
}

/** Puts module `index` and the rest of its step into a new step of their own. */
export function splitStepAt(modules: Module[], index: number): Module[] {
  const key = stepKey(modules[index])
  const newKey = modules[index].id
  return normaliseSteps(modules.map((m, i) => (i >= index && stepKey(m) === key && groupOf(modules, i) === groupOf(modules, index) ? { ...m, step: newKey } : m)))
}

/** Joins the step starting at module `index` onto the step before it. */
export function joinStepAbove(modules: Module[], index: number): Module[] {
  if (index === 0 || modules[index - 1].type === 'day' || modules[index].type === 'day') return modules
  const target = stepKey(modules[index - 1])
  const g = groupOf(modules, index)
  return normaliseSteps(modules.map((m, i) => (groupOf(modules, i) === g ? { ...m, step: target } : m)))
}

function groupOf(modules: Module[], index: number): number {
  return groupSteps(modules).findIndex((g) => index >= g.start && index < g.start + g.modules.length)
}

/** Step key a module dropped before position `at` should get: joins a step only when dropped inside it. */
export function keyForDrop(modules: Module[], at: number): string | undefined {
  if (at <= 0 || at >= modules.length) return undefined
  const a = modules[at - 1]
  const b = modules[at]
  return a.type !== 'day' && b.type !== 'day' && stepKey(a) === stepKey(b) ? stepKey(a) : undefined
}
