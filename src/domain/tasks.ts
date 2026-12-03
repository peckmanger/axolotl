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

// ------------------------------------------------------------------ scheduled view

export interface TaskGroup {
  id: string
  title: string
  /** A date under the title ("Wed 3 Dec"), when the group is one day. */
  sub?: string
  tasks: Task[]
  /** The due date a to-do added to this group gets; null = no date; false = nothing can be added here. */
  add: string | null | false
  late?: boolean
}

const d12 = (day: string) => new Date(`${day}T12:00:00`)
const plus = (day: string, n: number) => {
  const d = d12(day)
  d.setDate(d.getDate() + n)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}
const monthStart = (day: string, n: number) => {
  const d = d12(`${day.slice(0, 7)}-01`)
  d.setMonth(d.getMonth() + n)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-01`
}
const monthLabel = (day: string, withYear: boolean) => d12(day).toLocaleDateString('en-GB', withYear ? { month: 'long', year: 'numeric' } : { month: 'long' })
const shortDay = (day: string) => d12(day).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' })

/**
 * The to-dos laid out like a diary, the way Reminders' "Scheduled" does it:
 * anything overdue, today, tomorrow, each of the five days after, the rest of
 * this month, the next few months one by one, then later and undated. The
 * near days are there even when empty, so you can add straight to them.
 */
export function scheduleGroups(tasks: Task[], day: string, monthsAhead = 3): TaskGroup[] {
  const groups: TaskGroup[] = []
  const byDue = (from: string, to: string) => sortTasks(tasks.filter((t) => t.due && t.due >= from && t.due <= to))
  const late = sortTasks(tasks.filter((t) => t.due && t.due < day && !t.done))
  if (late.length) groups.push({ id: 'overdue', title: 'Overdue', tasks: late, add: false, late: true })
  for (let i = 0; i < 7; i++) {
    const d = plus(day, i)
    const title = i === 0 ? 'Today' : i === 1 ? 'Tomorrow' : d12(d).toLocaleDateString('en-GB', { weekday: 'long' })
    groups.push({ id: d, title, sub: shortDay(d), tasks: byDue(d, d), add: d })
  }
  const after = plus(day, 7)
  const nextMonth = monthStart(day, 1)
  if (after < nextMonth) groups.push({ id: 'rest', title: `Rest of ${monthLabel(day, false)}`, tasks: byDue(after, plus(nextMonth, -1)), add: after })
  let edge = nextMonth
  for (let m = 1; m <= monthsAhead; m++) {
    const start = monthStart(day, m)
    const end = plus(monthStart(day, m + 1), -1)
    const from = start < after ? after : start
    if (from > end) continue
    groups.push({ id: start.slice(0, 7), title: monthLabel(start, start.slice(0, 4) !== day.slice(0, 4)), tasks: byDue(from, end), add: from })
    edge = monthStart(day, m + 1)
  }
  const later = sortTasks(tasks.filter((t) => t.due && t.due >= edge && t.due >= after))
  if (later.length) groups.push({ id: 'later', title: 'Later', tasks: later, add: false })
  groups.push({ id: 'none', title: 'No date', tasks: sortTasks(tasks.filter((t) => !t.due)), add: null })
  const doneEarlier = sortTasks(tasks.filter((t) => t.due && t.due < day && t.done)).reverse()
  if (doneEarlier.length) groups.push({ id: 'earlier', title: 'Done earlier', tasks: doneEarlier, add: false })
  return groups
}

/** Search over title and notes, every word must match. */
export function matchTask(t: Task, query: string): boolean {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean)
  const hay = `${t.title} ${t.notes ?? ''}`.toLowerCase()
  return words.every((w) => hay.includes(w))
}
