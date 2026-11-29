// To-dos. Optionally tied to a project, an experiment and a due date.

export interface Task {
  id: string
  project_id: string | null
  experiment_ref: string | null
  title: string
  due: string | null
  done: boolean
  done_at: string | null
  notes: string | null
  deleted_at?: string | null
}

export function toTask(d: Record<string, unknown>): Task {
  return {
    id: String(d.id),
    project_id: (d.project_id as string | null) ?? null,
    experiment_ref: (d.experiment_ref as string | null) ?? null,
    title: String(d.title ?? ''),
    due: (d.due as string | null) || null,
    done: d.done === true,
    done_at: (d.done_at as string | null) ?? null,
    notes: (d.notes as string | null) ?? null,
    deleted_at: (d.deleted_at as string | null) ?? null,
  }
}

export function taskRow(t: Task) {
  return { id: t.id, project_id: t.project_id, experiment_ref: t.experiment_ref, title: t.title, due: t.due, done: t.done, done_at: t.done_at, notes: t.notes, deleted_at: t.deleted_at ?? null }
}

export function newTask(title: string, projectId: string | null, due: string | null = null, experimentRef: string | null = null): Task {
  return { id: crypto.randomUUID(), project_id: projectId, experiment_ref: experimentRef, title: title.trim(), due, done: false, done_at: null, notes: null }
}

/** Open and due on or before `day`, soonest first. What "today" owes you. */
export function dueBy(tasks: Task[], day: string): Task[] {
  return sortTasks(tasks.filter((t) => !t.done && t.due && t.due <= day))
}

/** Open, dated, and overdue. */
export const overdue = (tasks: Task[], day: string) => dueBy(tasks, day).filter((t) => (t.due ?? '') < day)

export const toggleTask = (t: Task, now = new Date()): Task => ({ ...t, done: !t.done, done_at: t.done ? null : now.toISOString() })

/** Open first (by due date, undated last), then done. */
export function sortTasks(tasks: Task[]): Task[] {
  return [...tasks].sort((a, b) => Number(a.done) - Number(b.done) || (a.due ?? '9999').localeCompare(b.due ?? '9999') || a.title.localeCompare(b.title))
}
