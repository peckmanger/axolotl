import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { showCode } from '../domain/codes'
import {
  allNoteCategories,
  allNoteTags,
  filterNotes,
  groupNotes,
  newNote,
  NOTE_GROUPS,
  NOTE_SORTS,
  noteRow,
  noteTitle,
  notePreview,
  parseNoteTags,
  sortNotes,
  toNote,
  type Note,
  type NoteGroup,
  type NoteSort,
} from '../domain/notes'
import { toTask } from '../domain/tasks'
import { useAction } from '../lib/useAction'
import { useShown } from '../lib/useShown'
import { Empty, PageHead } from '../pages/Page'
import { Chip, useExperiments, useProjects } from '../projects/ProjectsPages'
import { useCanWrite, useRecords, useStorage } from '../storage/StorageProvider'
import { Shared } from '../sharing/Shared'
import { useOpenTab } from '../shell/tabs'
import { Editor } from './Editor'
import { plainText, RichText } from './RichText'

// Notes: everything that is not a protocol, an experiment or a date. The list
// is the same set of notes seen two ways — cards, which is how you recognise
// a note you wrote, and rows, which is how you find one of two hundred.

const SAVE_AFTER_MS = 600

export function useNotes(): Note[] {
  const records = useRecords('notes')
  return useMemo(() => records.map((r) => toNote(r.data)), [records])
}

// ------------------------------------------------------------------ the list

export function NotesPage() {
  const { storage } = useStorage()
  const { canWrite, reason } = useCanWrite('notes')
  const notes = useNotes()
  const projects = useProjects().live
  const { busy, error, run } = useAction()
  const navigate = useNavigate()
  const [params, setParams] = useSearchParams()

  const [view, setView] = useState<'cards' | 'list'>('cards')
  const [search, setSearch] = useState('')
  const [category, setCategory] = useState<string | 'all'>('all')
  const [project, setProject] = useState<string | 'all' | 'none'>(params.get('project') ?? 'all')
  const [tags, setTags] = useState<string[]>([])
  const [sort, setSort] = useState<NoteSort>('recent')
  const [group, setGroup] = useState<NoteGroup>('none')

  const tagList = useMemo(() => allNoteTags(notes), [notes])
  const categories = useMemo(() => allNoteCategories(notes), [notes])
  const label = useCallback((id: string) => {
    const p = projects.find((x) => x.id === id)
    return p ? `${showCode(p.code)} ${p.name}` : 'Unknown project'
  }, [projects])

  const shown = sortNotes(filterNotes(notes, { search, category, project, tags }), sort)
  const pinned = shown.filter((n) => n.pinned)
  const rest = shown.filter((n) => !n.pinned)
  const groups = groupNotes(rest, group, label)

  const create = () =>
    run(async () => {
      const n = newNote({ project_id: project !== 'all' && project !== 'none' ? project : null })
      await storage.save('notes', noteRow(n))
      navigate(`/notes/${n.id}`)
    })

  const setProjectFilter = (v: string) => {
    setProject(v)
    setParams(v === 'all' ? {} : { project: v }, { replace: true })
  }

  return (
    <>
      <PageHead
        crumb="Notes"
        title="Notes"
        actions={
          canWrite ? (
            <button className="btn primary" disabled={busy} onClick={() => void create()}>
              New note
            </button>
          ) : null
        }
      />
      <div className="page wide">
        {error && (
          <p className="error" role="alert">
            {error}
          </p>
        )}
        {!canWrite && reason && <p className="notice">{reason}</p>}

        <div className="filterbar">
          <input className="input grow" type="search" aria-label="Search notes" placeholder="Search notes" value={search} onChange={(e) => setSearch(e.target.value)} />
          <select className="input" aria-label="Category" value={category} onChange={(e) => setCategory(e.target.value)}>
            <option value="all">Any category</option>
            {categories.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>
          <select className="input" aria-label="Project" value={project} onChange={(e) => setProjectFilter(e.target.value)}>
            <option value="all">Any project</option>
            <option value="none">No project</option>
            {projects.map((p) => (
              <option key={p.id} value={p.id}>
                {showCode(p.code)} {p.name}
              </option>
            ))}
          </select>
          <select className="input" aria-label="Sort notes" value={sort} onChange={(e) => setSort(e.target.value as NoteSort)}>
            {NOTE_SORTS.map((s) => (
              <option key={s.id} value={s.id}>
                Sort: {s.label}
              </option>
            ))}
          </select>
          <select className="input" aria-label="Group notes" value={group} onChange={(e) => setGroup(e.target.value as NoteGroup)}>
            {NOTE_GROUPS.map((g) => (
              <option key={g.id} value={g.id}>
                Group: {g.label}
              </option>
            ))}
          </select>
          <div className="seg" role="group" aria-label="View">
            <button type="button" className={view === 'cards' ? 'on' : ''} aria-pressed={view === 'cards'} onClick={() => setView('cards')}>
              Cards
            </button>
            <button type="button" className={view === 'list' ? 'on' : ''} aria-pressed={view === 'list'} onClick={() => setView('list')}>
              List
            </button>
          </div>
        </div>

        {tagList.length > 0 && (
          <div className="tagpicks" aria-label="Filter by tag">
            {tagList.map((t) => (
              <button key={t} type="button" className={`tagpick${tags.includes(t) ? ' on' : ''}`} aria-pressed={tags.includes(t)} onClick={() => setTags((s) => (s.includes(t) ? s.filter((x) => x !== t) : [...s, t]))}>
                #{t}
              </button>
            ))}
          </div>
        )}

        {notes.length === 0 ? (
          <Empty title="No notes yet">
            {storage.role === 'master'
              ? 'A note is for everything that is not a protocol or an experiment: an idea, a result to write up, what somebody said in a meeting.'
              : 'Notes you write on either device appear here.'}
          </Empty>
        ) : shown.length === 0 ? (
          <Empty title="Nothing matches">Try a shorter search, or clear the filters above.</Empty>
        ) : (
          <>
            {pinned.length > 0 && (
              <Section title="Pinned" notes={pinned} view={view} projects={projects} />
            )}
            {groups.map((g) => (
              <Section key={g.key} title={g.label} notes={g.notes} view={view} projects={projects} />
            ))}
          </>
        )}
      </div>
    </>
  )
}

function Section({ title, notes, view, projects }: { title: string; notes: Note[]; view: 'cards' | 'list'; projects: ReturnType<typeof useProjects>['live'] }) {
  const colourOf = (id: string | null) => projects.find((p) => p.id === id)?.colour
  return (
    <section className="section" aria-label={title || 'Notes'}>
      {title && <h2 className="h2">{title}</h2>}
      {view === 'cards' ? (
        <div className="bento">
          {notes.map((n) => (
            <Link key={n.id} className="notecard" to={`/notes/${n.id}`}>
              <div className="notecard-top">
                {colourOf(n.project_id) && <Chip colour={colourOf(n.project_id)!} />}
                {n.category && <span className="tag idle">{n.category}</span>}
                {n.pinned && <span className="pinmark" aria-label="Pinned">★</span>}
              </div>
              <strong className="notecard-title">{noteTitle(n)}</strong>
              <p className="notecard-body">{notePreview(n)}</p>
              <div className="notecard-tags">
                {n.tags.map((t) => (
                  <span key={t} className="tagpick">
                    #{t}
                  </span>
                ))}
                {n.due && <span className="num muted">{n.due}</span>}
              </div>
            </Link>
          ))}
        </div>
      ) : (
        <div className="rule-top">
          {notes.map((n) => (
            <Link key={n.id} className="row link" to={`/notes/${n.id}`}>
              {colourOf(n.project_id) && <Chip colour={colourOf(n.project_id)!} />}
              <span className="grow">
                <span className="strong">{noteTitle(n)}</span>
                <span className="muted small">
                  {n.category ? `${n.category} · ` : ''}
                  {n.tags.map((t) => `#${t}`).join(' ')}
                </span>
              </span>
              {n.due && <span className="end num">{n.due}</span>}
            </Link>
          ))}
        </div>
      )}
    </section>
  )
}

// ------------------------------------------------------------------ one note

export function NotePage() {
  const { id } = useParams()
  // One page per note: going from one note to the next starts afresh.
  return (
    <Shared kind="notes" id={id}>
      <NoteEditor key={id} id={id} />
    </Shared>
  )
}

function NoteEditor({ id }: { id: string | undefined }) {
  const notes = useNotes()
  const stored = notes.find((n) => n.id === id)
  const { storage } = useStorage()
  const { canWrite, reason } = useCanWrite('notes')
  const projects = useProjects().live
  const experiments = useExperiments().live
  const tasks = useRecords('tasks').map((r) => toTask(r.data))
  const openTab = useOpenTab()
  const navigate = useNavigate()

  const [draft, setDraft] = useState<Note | null>(null)
  const [tagText, setTagText] = useState('')
  const [state, setState] = useState<'saved' | 'pending' | 'saving' | 'error'>('saved')
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined)
  const latest = useRef<Note | null>(null)
  const shown = useShown()

  // The stored note is the starting point; after that the draft on screen is
  // what matters, so a save coming back does not undo what is being typed.
  useEffect(() => {
    if (stored && !draft) {
      setDraft(stored)
      latest.current = stored
      setTagText(stored.tags.map((t) => `#${t}`).join(' '))
    }
  }, [stored, draft])

  const flush = useCallback(async () => {
    // Nothing is waiting any more, so leaving the page has nothing to save again.
    clearTimeout(timer.current)
    timer.current = undefined
    const n = latest.current
    if (!n) return
    const show = (s: 'saved' | 'saving' | 'error') => shown.current && setState(s)
    show('saving')
    try {
      await storage.save('notes', noteRow({ ...n, edited_at: new Date().toISOString() }))
      show('saved')
    } catch {
      show('error')
    }
  }, [storage, shown])

  useEffect(
    () => () => {
      if (timer.current) void flush()
    },
    [flush],
  )

  const change = (patch: Partial<Note>) => {
    const next = { ...(latest.current ?? stored!), ...patch }
    latest.current = next
    setDraft(next)
    setState('pending')
    clearTimeout(timer.current)
    timer.current = setTimeout(() => void flush(), SAVE_AFTER_MS)
  }

  const remove = () => {
    if (!draft) return
    if (!confirm(`Delete the note “${noteTitle(draft)}”? It can be brought back from the folder.`)) return
    clearTimeout(timer.current)
    void storage.save('notes', noteRow({ ...draft, deleted_at: new Date().toISOString() })).then(() => navigate('/notes'))
  }

  const copy = () => {
    if (!draft) return
    const text = [noteTitle(draft), '', plainText(draft.body)].join('\n')
    void navigator.clipboard?.writeText(text)
  }

  if (!stored && !draft)
    return (
      <>
        <PageHead crumb="Notes" title="Note" />
        <div className="page">
          <Empty title="Not here">This note has been deleted, or has not reached this device yet.</Empty>
        </div>
      </>
    )

  const n = draft ?? stored!
  const project = projects.find((p) => p.id === n.project_id)
  const experiment = experiments.find((x) => x.id === n.experiment_ref)
  const task = tasks.find((t) => t.id === n.task_ref)
  // Anything still open, plus whatever this note is already tied to, so a
  // finished to-do does not vanish out of the select underneath you.
  const openTasks = tasks.filter((t) => !t.done || t.id === n.task_ref)

  if (!canWrite)
    return (
      <>
        <PageHead crumb="Notes" title={noteTitle(n)} tabTitle={noteTitle(n)} />
        <div className="page">
          {reason && <p className="notice">{reason}</p>}
          <RichText text={n.body} />
        </div>
      </>
    )

  return (
    <>
      <PageHead
        crumb="Notes"
        title={noteTitle(n)}
        tabTitle={noteTitle(n)}
        actions={
          <>
            <span className={`tag ${state === 'error' ? 'warn' : state === 'saved' ? 'ok' : 'live'}`} role="status">
              {state === 'saved' ? 'Saved' : state === 'error' ? 'Not saved' : 'Saving…'}
            </span>
            <button className="btn" onClick={copy}>
              Copy as text
            </button>
            <button className="btn danger" onClick={remove}>
              Delete
            </button>
          </>
        }
      />
      <div className="page">
        {/* The block at the top of a new note: what it is, what it belongs to,
            and what it is about. Filled in once, then mostly left alone. */}
        <section className="section props">
          <div className="field">
            <label htmlFor="note-title">Title</label>
            <input id="note-title" className="input title-input" autoFocus={!n.title} placeholder="Untitled note" value={n.title} onChange={(e) => change({ title: e.target.value })} />
          </div>
          <div className="grid2">
            <div className="field">
              <label htmlFor="note-category">Category</label>
              <input id="note-category" className="input" list="note-categories" placeholder="Idea, Result, Method…" value={n.category ?? ''} onChange={(e) => change({ category: e.target.value || null })} />
              <datalist id="note-categories">
                {allNoteCategories(notes).map((c) => (
                  <option key={c} value={c} />
                ))}
              </datalist>
            </div>
            <div className="field">
              <label htmlFor="note-due">Due</label>
              <input id="note-due" className="input" type="date" value={n.due ?? ''} onChange={(e) => change({ due: e.target.value || null })} />
            </div>
          </div>
          <div className="grid2">
            <div className="field">
              <label htmlFor="note-project">Project</label>
              <select id="note-project" className="input" value={n.project_id ?? ''} onChange={(e) => change({ project_id: e.target.value || null })}>
                <option value="">None</option>
                {projects.map((p) => (
                  <option key={p.id} value={p.id}>
                    {showCode(p.code)} {p.name}
                  </option>
                ))}
              </select>
            </div>
            <div className="field">
              <label htmlFor="note-exp">Experiment</label>
              <select id="note-exp" className="input" value={n.experiment_ref ?? ''} onChange={(e) => change({ experiment_ref: e.target.value || null })}>
                <option value="">None</option>
                {experiments
                  .filter((x) => !n.project_id || x.project_id === n.project_id)
                  .map((x) => (
                    <option key={x.id} value={x.id}>
                      {showCode(x.code)} {x.name}
                    </option>
                  ))}
              </select>
            </div>
          </div>
          <div className="grid2">
            <div className="field">
              <label htmlFor="note-task">To-do</label>
              <select id="note-task" className="input" value={n.task_ref ?? ''} onChange={(e) => change({ task_ref: e.target.value || null })}>
                <option value="">None</option>
                {openTasks.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.title}
                    {t.due ? ` · ${t.due}` : ''}
                  </option>
                ))}
              </select>
            </div>
            <div className="field">
              <label htmlFor="note-tags">Tags</label>
              <input
                id="note-tags"
                className="input"
                placeholder="#pcr #3d7"
                value={tagText}
                onChange={(e) => {
                  setTagText(e.target.value)
                  change({ tags: parseNoteTags(e.target.value) })
                }}
              />
              <p className="hint">Separated by spaces or commas. They show on the card and filter the list.</p>
            </div>
          </div>
          <div className="field">
            <label className="checkline">
              <input type="checkbox" checked={n.pinned} onChange={(e) => change({ pinned: e.target.checked })} /> Pin to the top of the list
            </label>
          </div>
          {(project || experiment || task) && (
            <div className="chiprow">
              {project && (
                <Link className="tagpick" to={`/projects/${project.id}`}>
                  {showCode(project.code)} {project.name}
                </Link>
              )}
              {experiment && (
                <button type="button" className="tagpick" onClick={() => openTab(`/experiments/${experiment.id}`, showCode(experiment.code))}>
                  {showCode(experiment.code)} {experiment.name}
                </button>
              )}
              {task && <Link className="tagpick" to="/todos">{task.title}</Link>}
            </div>
          )}
        </section>

        <section className="section">
          <h2 className="h2">The note</h2>
          <Editor id="note-body" label="Note" value={n.body} onChange={(body) => change({ body })} placeholder="Write it the way you would in a lab book. The bar above adds headings, callouts, tables and checklists." />
        </section>
      </div>
    </>
  )
}
