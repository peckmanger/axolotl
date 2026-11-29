// To-dos. Optionally tied to a project and a due date.

export interface Task {
  id: string
  project_id: string | null
  title: string
  due: string | null
  done: boolean
  done_at: string | null
  deleted_at?: string | null
}

export function toTask(d: Record<string, unknown>): Task {
  return {
    id: String(d.id),
    project_id: (d.project_id as string | null) ?? null,
    title: String(d.title ?? ''),
    due: (d.due as string | null) || null,
    done: d.done === true,
    done_at: (d.done_at as string | null) ?? null,
    deleted_at: (d.deleted_at as string | null) ?? null,
  }
}

export function taskRow(t: Task) {
  return { id: t.id, project_id: t.project_id, title: t.title, due: t.due, done: t.done, done_at: t.done_at, deleted_at: t.deleted_at ?? null }
}

export function newTask(title: string, projectId: string | null, due: string | null = null): Task {
  return { id: crypto.randomUUID(), project_id: projectId, title: title.trim(), due, done: false, done_at: null }
}

export const toggleTask = (t: Task, now = new Date()): Task => ({ ...t, done: !t.done, done_at: t.done ? null : now.toISOString() })

/** Open first (by due date, undated last), then done. */
export function sortTasks(tasks: Task[]): Task[] {
  return [...tasks].sort((a, b) => Number(a.done) - Number(b.done) || (a.due ?? '9999').localeCompare(b.due ?? '9999') || a.title.localeCompare(b.title))
}
