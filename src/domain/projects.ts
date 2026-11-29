// Projects get whole-number codes (1, 2, 3 …). Experiments inside a project
// get the project code plus a running number (1-1, 1-2 …). Codes are never
// reused, so a deleted experiment's code stays retired.

export type ProjectStatus = 'active' | 'paused' | 'done'
export type ExperimentStatus = 'planned' | 'running' | 'done' | 'cancelled'

export const PROJECT_STATUSES: ProjectStatus[] = ['active', 'paused', 'done']
export const EXPERIMENT_STATUSES: ExperimentStatus[] = ['planned', 'running', 'done', 'cancelled']

export interface Project {
  id: string
  code: string
  name: string
  colour: string
  status: ProjectStatus
  due_date: string | null
  notes: string | null
  deleted_at?: string | null
}

export interface Experiment {
  id: string
  project_id: string
  code: string
  name: string
  status: ExperimentStatus
  planned_date: string | null
  protocol_template_id: string | null
  notes: string | null
  deleted_at?: string | null
}

const str = (v: unknown) => (v == null ? '' : String(v))
const opt = (v: unknown) => (v == null || v === '' ? null : String(v))

export function toProject(d: Record<string, unknown>): Project {
  return {
    id: str(d.id),
    code: str(d.code),
    name: str(d.name) || 'Untitled project',
    colour: str(d.colour) || '#0b0b0b',
    status: (PROJECT_STATUSES as string[]).includes(str(d.status)) ? (d.status as ProjectStatus) : 'active',
    due_date: opt(d.due_date),
    notes: opt(d.notes),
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
    deleted_at: opt(d.deleted_at),
  }
}

/** Next free project code. Counts deleted projects too, so codes are not reused. */
export function nextProjectCode(all: { code: string }[]): string {
  const max = all.reduce((m, p) => Math.max(m, /^\d+$/.test(p.code) ? Number(p.code) : 0), 0)
  return String(max + 1)
}

/** Next free experiment code in a project ("1-3"). Counts deleted experiments too. */
export function nextExperimentCode(projectCode: string, inProject: { code: string }[]): string {
  const prefix = `${projectCode}-`
  const max = inProject.reduce((m, e) => {
    const rest = e.code.startsWith(prefix) ? e.code.slice(prefix.length) : ''
    return Math.max(m, /^\d+$/.test(rest) ? Number(rest) : 0)
  }, 0)
  return `${prefix}${max + 1}`
}

/** Sorts codes like 1, 2, 10 and 1-2, 1-10 in number order. */
export function compareCodes(a: string, b: string): number {
  const pa = a.split('-').map(Number)
  const pb = b.split('-').map(Number)
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const d = (pa[i] ?? -1) - (pb[i] ?? -1)
    if (d) return Number.isNaN(d) ? a.localeCompare(b) : d
  }
  return 0
}

export function projectRow(p: Project) {
  return { id: p.id, code: p.code, name: p.name, colour: p.colour, status: p.status, due_date: p.due_date, notes: p.notes, deleted_at: p.deleted_at ?? null }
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
    deleted_at: e.deleted_at ?? null,
  }
}
