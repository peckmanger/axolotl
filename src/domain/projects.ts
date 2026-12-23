// Projects and experiments. The numbering they carry lives in `codes.ts`;
// it is re-exported here because every caller wants both together.

export { compareCodes, nextExperimentCode, nextProjectCode, showCode, storeCode } from './codes'
import { compareCodes } from './codes'
import { CALC_KINDS, type CalcKind, type CalcSaved } from './modules'
import { toSignature, type Signature } from './signing'

export type ProjectStatus = 'active' | 'paused' | 'done'
export type ExperimentStatus = 'planned' | 'running' | 'done' | 'cancelled'

export const PROJECT_STATUSES: ProjectStatus[] = ['active', 'paused', 'done']
export const EXPERIMENT_STATUSES: ExperimentStatus[] = ['planned', 'running', 'done', 'cancelled']

export interface Project {
  id: string
  parent_id: string | null
  code: string
  name: string
  colour: string
  status: ProjectStatus
  due_date: string | null
  notes: string | null
  /**
   * Set when the Mac took the project's experiments, runs, notes and to-dos
   * out of the cloud because nobody had touched them for two months. They
   * are all still in the folder; the phone says so.
   */
  offloaded_at?: string | null
  /** Whose it was before an admin handed it over (V2.35.0). */
  handed_from?: string | null
  deleted_at?: string | null
}

/**
 * How this experiment is to be run. Which of these apply depends on what the
 * chosen protocol contains, so the page asks only for the ones it can use.
 */
export interface ExperimentSettings {
  /** How many times each condition is done. 1 = no replicates. */
  replicates?: number
  /** What is going in, one per line in the UI. */
  samples?: string[]
  /** Put a booking on the calendar for each equipment module, ahead of the day. */
  bookEquipment?: boolean
  /** A reminder this many days before the planned date. 0 = none. */
  remindDaysBefore?: number
  /** Anything about the setup that is not covered above. */
  setupNotes?: string
  /**
   * Calculations changed or added for this experiment. They are deviations
   * from the protocol: the protocol itself is never touched, and a run started
   * from the experiment records each one in its lab book entry.
   */
  calcs?: ExperimentCalc[]
  /**
   * Every protocol the experiment runs, in order. The first is also kept in
   * protocol_template_id, so anything that only knows one protocol still works.
   * Missing on experiments from before there could be several.
   */
  protocols?: { templateId: string }[]
  /** Several protocols one after the other (default), or all starting together. */
  layout?: 'sequence' | 'parallel'
  /** When the first day starts, HH:MM. Missing = 10:00 or what the protocol says. */
  startTime?: string
  /** Culture lines this experiment uses. The experiment page shows how each one is doing. */
  cultureIds?: string[]
  /**
   * The experiment's own blocks (V2.18.0): aim, background, the protocols it
   * runs, deviations and the result elements. Shaped in experimentBuild.ts,
   * kept here because settings is already JSON and needs no migration. The
   * protocol blocks are the truth about `protocols` above, which is written
   * back out of them.
   */
  blocks?: unknown[]
}

export interface ExperimentCalc {
  id: string
  /** The protocol's calculator module this replaces; null for one added here. */
  moduleId: string | null
  calc: CalcKind
  title: string
  result: CalcSaved | null
  /** Why it differs from the protocol. Optional. */
  why?: string
}

export interface Experiment extends Signature {
  id: string
  project_id: string
  code: string
  name: string
  status: ExperimentStatus
  planned_date: string | null
  protocol_template_id: string | null
  notes: string | null
  /** The write-up, in the Markdown the notes editor writes. */
  results: string
  settings: ExperimentSettings
  deleted_at?: string | null
}

const str = (v: unknown) => (v == null ? '' : String(v))
const opt = (v: unknown) => (v == null || v === '' ? null : String(v))

export function toProject(d: Record<string, unknown>): Project {
  return {
    id: str(d.id),
    parent_id: opt(d.parent_id),
    code: str(d.code),
    name: str(d.name) || 'Untitled project',
    colour: str(d.colour) || '#0b0b0b',
    status: (PROJECT_STATUSES as string[]).includes(str(d.status)) ? (d.status as ProjectStatus) : 'active',
    due_date: opt(d.due_date),
    notes: opt(d.notes),
    offloaded_at: opt(d.offloaded_at),
    handed_from: opt(d.handed_from),
    deleted_at: opt(d.deleted_at),
  }
}

export function toExperiment(d: Record<string, unknown>): Experiment {
  return {
    id: str(d.id),
    project_id: str(d.project_id),
    code: str(d.code),
    name: str(d.name) || 'Untitled experiment',
    status: (EXPERIMENT_STATUSES as string[]).includes(str(d.status)) ? (d.status as ExperimentStatus) : 'planned',
    planned_date: opt(d.planned_date),
    protocol_template_id: opt(d.protocol_template_id),
    notes: opt(d.notes),
    results: str(d.results),
    settings: toSettings(d.settings),
    ...toSignature(d),
    deleted_at: opt(d.deleted_at),
  }
}

/** Run settings as the app uses them, whatever is in the stored JSON. */
export function toSettings(raw: unknown): ExperimentSettings {
  if (!raw || typeof raw !== 'object') return {}
  const d = raw as Record<string, unknown>
  const out: ExperimentSettings = {}
  const n = Number(d.replicates)
  if (Number.isFinite(n) && n > 0) out.replicates = Math.min(99, Math.floor(n))
  if (Array.isArray(d.samples)) out.samples = d.samples.map(String).filter((x) => x.trim())
  if (typeof d.bookEquipment === 'boolean') out.bookEquipment = d.bookEquipment
  const r = Number(d.remindDaysBefore)
  if (Number.isFinite(r) && r > 0) out.remindDaysBefore = Math.min(60, Math.floor(r))
  if (d.setupNotes) out.setupNotes = String(d.setupNotes)
  if (Array.isArray(d.protocols)) {
    const seen = new Set<string>()
    const list = d.protocols
      .map((p) => (p && typeof p === 'object' ? String((p as { templateId?: unknown }).templateId ?? '') : typeof p === 'string' ? p : ''))
      .filter((id) => id && !seen.has(id) && (seen.add(id), true))
      .map((templateId) => ({ templateId }))
    if (list.length) out.protocols = list
  }
  if (d.layout === 'parallel' || d.layout === 'sequence') out.layout = d.layout
  if (typeof d.startTime === 'string' && /^\d{2}:\d{2}$/.test(d.startTime)) out.startTime = d.startTime
  if (Array.isArray(d.calcs)) {
    const calcs = d.calcs.map(toExperimentCalc).filter((c): c is ExperimentCalc => c !== null)
    if (calcs.length) out.calcs = calcs
  }
  // The experiment's blocks (V2.18.0). Kept as they come: their shape is
  // checked in experimentBuild.ts, which is the only thing that reads them.
  if (Array.isArray(d.blocks) && d.blocks.length) out.blocks = d.blocks as unknown[]
  if (Array.isArray(d.cultureIds)) {
    const ids = [...new Set(d.cultureIds.map(String).filter((x) => x.trim()))]
    if (ids.length) out.cultureIds = ids
  }
  return out
}

function toExperimentCalc(raw: unknown): ExperimentCalc | null {
  if (!raw || typeof raw !== 'object') return null
  const d = raw as Record<string, unknown>
  const calc = String(d.calc ?? '')
  if (!d.id || !CALC_KINDS.some((k) => k.id === calc)) return null
  const r = d.result as CalcSaved | null | undefined
  return {
    id: String(d.id),
    moduleId: d.moduleId ? String(d.moduleId) : null,
    calc: calc as CalcKind,
    title: String(d.title ?? '') || CALC_KINDS.find((k) => k.id === calc)!.label,
    result: r && typeof r === 'object' && typeof r.summary === 'string' && Array.isArray(r.rows) ? r : null,
    ...(d.why ? { why: String(d.why) } : {}),
  }
}

/** Puts one calculation in, replacing any with the same id. */
export function setExperimentCalc(s: ExperimentSettings, c: ExperimentCalc): ExperimentSettings {
  const list = s.calcs ?? []
  const at = list.findIndex((x) => x.id === c.id)
  return { ...s, calcs: at < 0 ? [...list, c] : list.map((x, i) => (i === at ? c : x)) }
}

export function removeExperimentCalc(s: ExperimentSettings, id: string): ExperimentSettings {
  const calcs = (s.calcs ?? []).filter((x) => x.id !== id)
  const { calcs: _drop, ...rest } = s
  return calcs.length ? { ...rest, calcs } : rest
}

/** A project and every sub-project under it, at any depth. */
export function subtreeIds(projects: Project[], rootId: string): Set<string> {
  const ids = new Set([rootId])
  let grew = true
  while (grew) {
    grew = false
    for (const p of projects) if (p.parent_id && ids.has(p.parent_id) && !ids.has(p.id)) (ids.add(p.id), (grew = true))
  }
  return ids
}

/** Projects in tree order (parent, then its children), with their depth. */
export function projectTree(projects: Project[]): { project: Project; depth: number }[] {
  const out: { project: Project; depth: number }[] = []
  const ids = new Set(projects.map((p) => p.id))
  const walk = (parent: string | null, depth: number) => {
    for (const p of projects.filter((x) => (x.parent_id && ids.has(x.parent_id) ? x.parent_id : null) === parent).sort((a, b) => compareCodes(a.code, b.code))) {
      out.push({ project: p, depth })
      walk(p.id, depth + 1)
    }
  }
  walk(null, 0)
  return out
}

export function projectRow(p: Project) {
  return { id: p.id, parent_id: p.parent_id, code: p.code, name: p.name, colour: p.colour, status: p.status, due_date: p.due_date, notes: p.notes, offloaded_at: p.offloaded_at ?? null, deleted_at: p.deleted_at ?? null }
}

export function experimentRow(e: Experiment) {
  return {
    id: e.id,
    project_id: e.project_id,
    code: e.code,
    name: e.name,
    status: e.status,
    planned_date: e.planned_date,
    protocol_template_id: e.protocol_template_id,
    notes: e.notes,
    results: e.results,
    settings: e.settings,
    signed_at: e.signed_at ?? null,
    signed_by: e.signed_by ?? null,
    corrections: e.corrections ?? [],
    deleted_at: e.deleted_at ?? null,
  }
}

/** The experiment's protocols in run order, as template ids. */
export function experimentProtocols(x: Pick<Experiment, 'protocol_template_id' | 'settings'>): string[] {
  const list = x.settings.protocols?.map((p) => p.templateId) ?? []
  if (list.length) return list
  return x.protocol_template_id ? [x.protocol_template_id] : []
}

/** The change that sets the protocol list, keeping protocol_template_id as the first one. */
export function withProtocols(x: Experiment, templateIds: string[]): Pick<Experiment, 'protocol_template_id' | 'settings'> {
  const ids = templateIds.filter((id, i) => id && templateIds.indexOf(id) === i)
  const { protocols: _drop, ...rest } = x.settings
  return {
    protocol_template_id: ids[0] ?? null,
    settings: ids.length ? { ...rest, protocols: ids.map((templateId) => ({ templateId })) } : rest,
  }
}

/** Links a culture line to the experiment, or unlinks it. */
export function setExperimentCulture(s: ExperimentSettings, lineId: string, on: boolean): ExperimentSettings {
  const ids = (s.cultureIds ?? []).filter((x) => x !== lineId)
  if (on) ids.push(lineId)
  const { cultureIds: _drop, ...rest } = s
  return ids.length ? { ...rest, cultureIds: ids } : rest
}

// ------------------------------------------------------------------ list filters (V2.3.0)

export type ProjectFilter = 'all' | 'open' | ProjectStatus
export type ProjectSort = 'code' | 'name' | 'due' | 'experiments' | 'next'
export const PROJECT_SORTS: { id: ProjectSort; label: string }[] = [
  { id: 'code', label: 'Number' },
  { id: 'name', label: 'Name' },
  { id: 'due', label: 'Due date' },
  { id: 'next', label: 'Next experiment' },
  { id: 'experiments', label: 'Most experiments' },
]

/**
 * The project list as filtered and sorted. Sorted by number it stays a tree,
 * and a sub-project that matches keeps its parents in view so it is not shown
 * out of context; any other order is a flat list.
 */
export function listProjects(
  projects: Project[],
  experiments: Experiment[],
  opts: { search: string; filter: ProjectFilter; sort: ProjectSort },
  day: string,
): { project: Project; depth: number }[] {
  const q = opts.search.trim().toLowerCase()
  const statusOk = (p: Project) => opts.filter === 'all' || (opts.filter === 'open' ? p.status !== 'done' : p.status === opts.filter)
  const textOk = (p: Project) => !q || p.name.toLowerCase().includes(q) || p.code.toLowerCase().includes(q) || (p.notes ?? '').toLowerCase().includes(q)
  const match = projects.filter((p) => statusOk(p) && textOk(p))
  const count = (p: Project) => experiments.filter((x) => x.project_id === p.id).length
  const next = (p: Project) =>
    experiments
      .filter((x) => x.project_id === p.id && x.planned_date && x.planned_date >= day && x.status !== 'done' && x.status !== 'cancelled')
      .map((x) => x.planned_date!)
      .sort()[0] ?? '9999'
  if (opts.sort === 'code') {
    const byId = new Map(projects.map((p) => [p.id, p]))
    const keep = new Set<string>()
    for (const p of match) {
      for (let x: Project | undefined = p; x && !keep.has(x.id); x = x.parent_id ? byId.get(x.parent_id) : undefined) keep.add(x.id)
    }
    return projectTree(projects.filter((p) => keep.has(p.id)))
  }
  const by: Record<Exclude<ProjectSort, 'code'>, (a: Project, b: Project) => number> = {
    name: (a, b) => a.name.localeCompare(b.name),
    due: (a, b) => (a.due_date ?? '9999').localeCompare(b.due_date ?? '9999'),
    next: (a, b) => next(a).localeCompare(next(b)),
    experiments: (a, b) => count(b) - count(a),
  }
  return match.sort((a, b) => by[opts.sort as Exclude<ProjectSort, 'code'>](a, b) || compareCodes(a.code, b.code)).map((project) => ({ project, depth: 0 }))
}
