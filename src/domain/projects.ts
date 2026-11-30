// Projects and experiments. The numbering they carry lives in `codes.ts`;
// it is re-exported here because every caller wants both together.

export { compareCodes, nextExperimentCode, nextProjectCode, showCode, storeCode } from './codes'
import { compareCodes } from './codes'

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
    parent_id: opt(d.parent_id),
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
  return { id: p.id, parent_id: p.parent_id, code: p.code, name: p.name, colour: p.colour, status: p.status, due_date: p.due_date, notes: p.notes, deleted_at: p.deleted_at ?? null }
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
