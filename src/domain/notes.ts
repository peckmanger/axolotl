// Notes: the lab notebook's loose pages. A note is a title, a Markdown body
// and its filing — a category, an optional project, tags, and links to an
// experiment or a to-do.
//
// The body is Markdown (see `src/notes/RichText.tsx` for the subset the
// editor writes and the app renders) because the same text then copies into
// an eLN, prints, and goes in the folder with nothing to convert.

export interface Note {
  id: string
  title: string
  body: string
  category: string | null
  project_id: string | null
  experiment_ref: string | null
  task_ref: string | null
  tags: string[]
  pinned: boolean
  due: string | null
  /** When the app last saved it. Set on the device, so it works offline. */
  edited_at: string
  deleted_at?: string | null
}

/** The starting categories. Any text is allowed; these are the suggestions. */
export const NOTE_CATEGORIES = ['Idea', 'Result', 'Method', 'Meeting', 'Reading', 'Admin'] as const

const str = (v: unknown) => (v == null ? '' : String(v))
const opt = (v: unknown) => (v == null || v === '' ? null : String(v))

export function toNote(d: Record<string, unknown>): Note {
  return {
    id: str(d.id),
    title: str(d.title),
    body: str(d.body),
    category: opt(d.category),
    project_id: opt(d.project_id),
    experiment_ref: opt(d.experiment_ref),
    task_ref: opt(d.task_ref),
    tags: Array.isArray(d.tags) ? (d.tags as unknown[]).map(String) : [],
    pinned: d.pinned === true,
    due: opt(d.due),
    edited_at: str(d.edited_at) || new Date(0).toISOString(),
    deleted_at: opt(d.deleted_at),
  }
}

/** Row to save: only columns the notes table has. */
export function noteRow(n: Note): Record<string, unknown> & { id: string } {
  return {
    id: n.id,
    title: n.title.trim(),
    body: n.body,
    category: n.category,
    project_id: n.project_id,
    experiment_ref: n.experiment_ref,
    task_ref: n.task_ref,
    tags: n.tags,
    pinned: n.pinned,
    due: n.due,
    edited_at: n.edited_at,
    deleted_at: n.deleted_at ?? null,
  }
}

export function newNote(partial: Partial<Note> = {}, newId: () => string = () => crypto.randomUUID()): Note {
  return {
    id: newId(),
    title: '',
    body: '',
    category: null,
    project_id: null,
    experiment_ref: null,
    task_ref: null,
    tags: [],
    pinned: false,
    due: null,
    edited_at: new Date().toISOString(),
    ...partial,
  }
}

/** "PCR, Cloning , ,q5" → ["pcr", "cloning", "q5"], de-duplicated. */
export function parseNoteTags(text: string): string[] {
  return [...new Set(text.split(/[,\s]+/).map((t) => t.trim().replace(/^#/, '').toLowerCase()).filter(Boolean))]
}

export function allNoteTags(notes: Note[]): string[] {
  return [...new Set(notes.flatMap((n) => n.tags))].sort((a, b) => a.localeCompare(b, 'en', { sensitivity: 'base' }))
}

export function allNoteCategories(notes: Note[]): string[] {
  const used = new Set(notes.map((n) => n.category).filter((c): c is string => !!c))
  return [...new Set([...NOTE_CATEGORIES, ...used])]
}

/** The first line that is not a heading, for the card. */
export function notePreview(n: Note, max = 220): string {
  const text = n.body
    .replace(/```[\s\S]*?```/g, ' ')
    .split('\n')
    .map((l) => l.replace(/^\s*(#{1,3}\s+|>\s*(\[![a-z]+\]\s*)?|[-*]\s+(\[[ x]\]\s*)?|\d+[.)]\s+|\|)/i, '').replace(/\|\s*$/, '').trim())
    .filter(Boolean)
    .join(' · ')
    .replace(/[*_`=]{1,2}/g, '')
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
  return text.length > max ? `${text.slice(0, max).trimEnd()}…` : text
}

export const noteTitle = (n: Note) => n.title.trim() || notePreview(n, 60) || 'Untitled note'

// ------------------------------------------------------------------ filtering

export interface NoteFilter {
  search: string
  category: string | 'all'
  project: string | 'all' | 'none'
  tags: string[]
}

export type NoteSort = 'recent' | 'title' | 'due' | 'category'
export type NoteGroup = 'none' | 'project' | 'due' | 'category'

export const NOTE_SORTS: { id: NoteSort; label: string }[] = [
  { id: 'recent', label: 'Newest first' },
  { id: 'title', label: 'Title' },
  { id: 'due', label: 'Due date' },
  { id: 'category', label: 'Category' },
]

export const NOTE_GROUPS: { id: NoteGroup; label: string }[] = [
  { id: 'none', label: 'Nothing' },
  { id: 'project', label: 'Project' },
  { id: 'due', label: 'Due date' },
  { id: 'category', label: 'Category' },
]

export function filterNotes(notes: Note[], f: NoteFilter): Note[] {
  const q = f.search.trim().toLowerCase()
  return notes.filter((n) => {
    if (f.category !== 'all' && (n.category ?? '') !== f.category) return false
    if (f.project === 'none' && n.project_id) return false
    if (f.project !== 'all' && f.project !== 'none' && n.project_id !== f.project) return false
    if (f.tags.length && !f.tags.every((t) => n.tags.includes(t))) return false
    if (q && !`${n.title} ${n.body} ${n.category ?? ''} ${n.tags.join(' ')}`.toLowerCase().includes(q)) return false
    return true
  })
}

/**
 * Sorted for the library. Pinned notes are not moved here: the page shows
 * them in a section of their own, so the order inside each section is the
 * one that was asked for.
 */
export function sortNotes(notes: Note[], sort: NoteSort): Note[] {
  const out = notes.slice()
  const byTitle = (a: Note, b: Note) => noteTitle(a).localeCompare(noteTitle(b), 'en', { sensitivity: 'base' })
  switch (sort) {
    case 'title':
      return out.sort(byTitle)
    case 'due':
      // No due date means nothing is owed, so those go last.
      return out.sort((a, b) => (!a.due !== !b.due ? (a.due ? -1 : 1) : (a.due ?? '').localeCompare(b.due ?? '') || byTitle(a, b)))
    case 'category':
      return out.sort((a, b) => (a.category ?? '~').localeCompare(b.category ?? '~', 'en', { sensitivity: 'base' }) || byTitle(a, b))
    case 'recent':
      return out.sort((a, b) => b.edited_at.localeCompare(a.edited_at) || byTitle(a, b))
  }
}

export interface NoteGroupView {
  key: string
  label: string
  notes: Note[]
}

/** Splits the list into the sections the page draws, keeping the sort inside each. */
export function groupNotes(notes: Note[], group: NoteGroup, labelOf: (projectId: string) => string = (id) => id): NoteGroupView[] {
  if (group === 'none') return notes.length ? [{ key: 'all', label: '', notes }] : []
  const out: NoteGroupView[] = []
  const put = (key: string, label: string, n: Note) => {
    const found = out.find((g) => g.key === key)
    if (found) found.notes.push(n)
    else out.push({ key, label, notes: [n] })
  }
  for (const n of notes) {
    if (group === 'project') put(n.project_id ?? 'none', n.project_id ? labelOf(n.project_id) : 'No project', n)
    else if (group === 'category') put(n.category ?? 'none', n.category ?? 'No category', n)
    else put(n.due ?? 'none', n.due ?? 'No due date', n)
  }
  return out
}
