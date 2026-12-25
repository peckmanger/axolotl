import type { CalendarEvent } from './calendar'
import type { CultureLine } from './cultures'
import { showCage, showMouse, type Cage, type Mouse } from './mice'
import { moduleSummary } from './modules'
import type { Note } from './notes'
import type { Plasmid, Primer } from './plasmids'
import type { Experiment, Project } from './projects'
import type { Template } from './protocols'
import type { Reagent } from './reagents'
import { recipeLine, type Recipe } from './recipes'
import type { Task } from './tasks'
import type { PlanView } from './planView'
import { citeLine, type Paper } from './papers'
import { showCode } from './codes'

// Search (V2.4.0): everything in Axolotl, searched as you type. Each record
// becomes one item with a title, a few named fields and its body text; a
// query matches when every word in it is found somewhere in the item, and
// the score prefers the title, then tags and codes, then the rest.

export type SearchKind = 'project' | 'experiment' | 'protocol' | 'reagent' | 'recipe' | 'plasmid' | 'primer' | 'note' | 'culture' | 'mouse' | 'event' | 'task' | 'paper' | 'overview'

export const SEARCH_KINDS: { id: SearchKind; label: string }[] = [
  { id: 'experiment', label: 'Experiment' },
  { id: 'project', label: 'Project' },
  { id: 'protocol', label: 'Protocol' },
  { id: 'reagent', label: 'Reagent' },
  { id: 'recipe', label: 'Recipe' },
  { id: 'plasmid', label: 'Plasmid' },
  { id: 'primer', label: 'Primer' },
  { id: 'note', label: 'Note' },
  { id: 'culture', label: 'Culture' },
  { id: 'mouse', label: 'Mouse' },
  { id: 'event', label: 'Calendar' },
  { id: 'task', label: 'To-do' },
  { id: 'paper', label: 'Paper' },
  { id: 'overview', label: 'Overview' },
]
export const kindLabel = (k: SearchKind) => SEARCH_KINDS.find((x) => x.id === k)?.label ?? k

export interface SearchItem {
  kind: SearchKind
  id: string
  title: string
  /** Codes, tags, folder: short things that should rank above the body. */
  keys: string[]
  body: string
  /** Where the button goes. */
  path: string
  /** A day to sort by (planned, due, thawed), when there is one. */
  date?: string | null
  /** Shown under the title. */
  sub?: string
}

export type SearchSort = 'best' | 'az' | 'newest'
export const SEARCH_SORTS: { id: SearchSort; label: string }[] = [
  { id: 'best', label: 'Best match' },
  { id: 'newest', label: 'Date' },
  { id: 'az', label: 'A–Z' },
]

export interface SearchHit {
  item: SearchItem
  score: number
  /** A piece of the body around the first match, when the match is there. */
  snippet?: string
}

const fold = (s: string) =>
  s
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/µ/g, 'u')

/** Markdown and HTML down to words, so a match is not on a tag or a bracket. */
export const plain = (s: string) =>
  s
    .replace(/<[^>]+>/g, ' ')
    .replace(/[#*_`>[\]{}|]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()

export const words = (q: string) => fold(q).split(/\s+/).filter(Boolean)

/** Every word somewhere in the item, scored; null when one is missing. */
export function scoreItem(item: SearchItem, terms: string[]): SearchHit | null {
  if (!terms.length) return null
  const title = fold(item.title)
  const keys = fold(item.keys.join(' '))
  const body = fold(item.body)
  let score = 0
  let first = -1
  for (const t of terms) {
    const inTitle = title.indexOf(t)
    const inKeys = keys.indexOf(t)
    const inBody = body.indexOf(t)
    if (inTitle < 0 && inKeys < 0 && inBody < 0) return null
    if (inTitle >= 0) score += inTitle === 0 ? 14 : /\W/.test(title[inTitle - 1]) ? 12 : 8
    else if (inKeys >= 0) score += 6
    else {
      score += 2
      if (first < 0) first = inBody
    }
  }
  if (title === terms.join(' ')) score += 10
  const snippet = first >= 0 ? cut(item.body, first) : undefined
  return { item, score, snippet }
}

/** About 120 characters of the body around a match. */
function cut(text: string, at: number): string {
  const from = Math.max(0, at - 50)
  const to = Math.min(text.length, at + 70)
  return `${from > 0 ? '…' : ''}${text.slice(from, to).trim()}${to < text.length ? '…' : ''}`
}

export function search(items: SearchItem[], q: string, opts: { kinds?: SearchKind[]; sort?: SearchSort } = {}): SearchHit[] {
  const terms = words(q)
  const kinds = opts.kinds?.length ? new Set(opts.kinds) : null
  const hits = [...overviewHits(q), ...items.map((i) => scoreItem(i, terms)).filter((h): h is SearchHit => !!h)].filter((h) => !kinds || kinds.has(h.item.kind))
  const sort = opts.sort ?? 'best'
  return hits.sort((a, b) => {
    if (a.item.kind === 'overview' || b.item.kind === 'overview') return a.item.kind === 'overview' ? -1 : b.item.kind === 'overview' ? 1 : 0
    if (sort === 'az') return a.item.title.localeCompare(b.item.title)
    if (sort === 'newest') return (b.item.date ?? '').localeCompare(a.item.date ?? '') || b.score - a.score
    return b.score - a.score || a.item.title.localeCompare(b.item.title)
  })
}

/** How many hits of each kind, for the filter buttons. */
export function countKinds(hits: SearchHit[]): Map<SearchKind, number> {
  const out = new Map<SearchKind, number>()
  for (const h of hits) out.set(h.item.kind, (out.get(h.item.kind) ?? 0) + 1)
  return out
}

// ------------------------------------------------------------------ days

const OVERVIEWS: { words: string[]; view: PlanView; title: string }[] = [
  { words: ['yesterday'], view: 'yesterday', title: 'Yesterday' },
  { words: ['today'], view: 'today', title: 'Today' },
  { words: ['tomorrow'], view: 'tomorrow', title: 'Tomorrow' },
  { words: ['this week'], view: 'thisweek', title: 'This week' },
  { words: ['next week'], view: 'nextweek', title: 'Next week' },
  { words: ['last week'], view: 'lastweek', title: 'Last week' },
]

/** "last week", "today", "tomorrow", "next week" → the matching overview. */
export function overviewHits(q: string): SearchHit[] {
  const f = fold(q).trim().replace(/\s+/g, ' ')
  if (f.length < 3) return []
  return OVERVIEWS.filter((o) => o.words.some((w) => w.startsWith(f) || f === w)).map((o) => ({
    item: { kind: 'overview' as const, id: o.view, title: `${o.title} overview`, keys: [], body: '', path: o.view === 'today' ? '/?view=today' : `/?view=${o.view}`, sub: 'Everything planned, due and done' },
    score: 100,
  }))
}

// ------------------------------------------------------------------ items

export interface SearchSources {
  projects: Project[]
  experiments: Experiment[]
  templates: Template[]
  reagents: Reagent[]
  recipes: Recipe[]
  plasmids: Plasmid[]
  primers: Primer[]
  notes: Note[]
  cultures: CultureLine[]
  mice?: Mouse[]
  cages?: Cage[]
  events: CalendarEvent[]
  tasks: Task[]
  /** Empty on the phone, which has no papers. */
  papers: Paper[]
}

const joined = (...xs: (string | null | undefined)[]) => xs.filter((x): x is string => !!x && !!x.trim()).join(' · ')

export function searchItems(s: SearchSources): SearchItem[] {
  const projectName = (id: string | null) => s.projects.find((p) => p.id === id)?.name
  const out: SearchItem[] = []
  for (const p of s.projects) out.push({ kind: 'project', id: p.id, title: p.name, keys: [p.code, showCode(p.code), p.status], body: plain(p.notes ?? ''), path: `/projects/${p.id}`, date: p.due_date, sub: joined(showCode(p.code), p.status) })
  for (const x of s.experiments)
    out.push({
      kind: 'experiment',
      id: x.id,
      title: x.name,
      keys: [x.code, showCode(x.code), x.status],
      body: plain(joined(x.notes, x.results)),
      path: `/experiments/${x.id}`,
      date: x.planned_date,
      sub: joined(showCode(x.code), projectName(x.project_id), x.planned_date, x.status),
    })
  for (const t of s.templates.filter((t) => !t.archived)) {
    const v = t.latest
    out.push({
      kind: 'protocol',
      id: t.templateId,
      title: v.name,
      keys: [...v.tags, ...v.tags.map((x) => `#${x}`), v.folder ?? ''],
      body: plain(v.modules.map((m) => joined(m.title, moduleText(m))).join(' ')),
      path: `/protocols/${t.templateId}`,
      sub: joined(v.folder, `v${v.version_no}`, v.tags.map((x) => `#${x}`).join(' ')),
    })
  }
  for (const r of s.reagents) out.push({ kind: 'reagent', id: r.id, title: r.name, keys: [r.catalogue_no ?? '', r.cas ?? '', r.formula ?? '', r.supplier ?? ''], body: plain(joined(r.location, r.storage, r.notes)), path: `/reagents/${r.id}`, sub: joined(r.supplier, r.catalogue_no, r.location) })
  for (const r of s.recipes)
    out.push({
      kind: 'recipe',
      id: r.id,
      title: r.name,
      keys: [...r.tags, ...r.tags.map((t) => `#${t}`), r.kind, ...r.components.map((c) => c.name)],
      body: plain(joined(r.steps, r.notes, r.source, r.storage)),
      path: `/recipes/${r.id}`,
      sub: recipeLine(r),
    })
  for (const p of s.plasmids)
    out.push({ kind: 'plasmid', id: p.id, title: p.name, keys: [p.selection ?? '', ...p.features.map((f) => f.name)], body: plain(joined(p.source, p.notes)), path: `/plasmids/${p.id}`, sub: joined(p.length ? `${p.length} bp` : null, p.selection) })
  for (const p of s.primers) out.push({ kind: 'primer', id: p.id, title: p.name, keys: [p.sequence, p.binds ?? ''], body: plain(p.notes ?? ''), path: `/primers/${p.id}`, sub: joined(p.direction === 'fwd' ? 'Forward' : 'Reverse', p.binds) })
  for (const n of s.notes) out.push({ kind: 'note', id: n.id, title: n.title || 'Untitled note', keys: [...n.tags, ...n.tags.map((t) => `#${t}`), n.category ?? ''], body: plain(n.body), path: `/notes/${n.id}`, date: n.due, sub: joined(n.category, projectName(n.project_id)) })
  for (const c of s.cultures) out.push({ kind: 'culture', id: c.id, title: c.name, keys: [c.organism ?? '', c.strain ?? ''], body: plain(c.source ?? ''), path: `/cultures/${c.id}`, date: c.thawed_on, sub: joined(c.organism, c.strain) })
  for (const m of s.mice ?? []) {
    const cage = (s.cages ?? []).find((c) => c.id === m.cage_id)
    out.push({
      kind: 'mouse',
      id: m.id,
      title: showMouse(m.number),
      keys: [m.lab_no ?? '', m.ear_tag ?? '', m.strain ?? '', m.line ?? '', m.genotype ?? '', m.litter ?? '', m.study_group ?? '', m.infecting_parasite ?? '', m.cell_line ?? '', cage ? showCage(cage.number) : ''],
      body: plain(joined(m.features, m.notes, m.responsible)),
      path: `/mice/${m.id}`,
      date: m.born_on,
      sub: joined(cage ? showCage(cage.number) : null, m.strain, m.fur, m.study_group),
    })
  }
  for (const e of s.events) out.push({ kind: 'event', id: e.id, title: e.title, keys: [], body: '', path: `/calendar?day=${e.day}`, date: e.day, sub: joined(e.day, e.time, projectName(e.project_id)) })
  for (const t of s.tasks) out.push({ kind: 'task', id: t.id, title: t.title, keys: [], body: plain(t.notes ?? ''), path: '/todos', date: t.due, sub: joined(t.due ? `due ${t.due}` : null, t.done ? 'done' : null, projectName(t.project_id)) })
  for (const p of s.papers)
    out.push({
      kind: 'paper',
      id: p.id,
      title: p.title || 'Untitled paper',
      keys: [...p.keywords, ...p.keywords.map((k) => `#${k}`), ...p.authors.map((a) => a.family), p.year ?? '', p.doi ?? '', p.pmid ?? '', p.journal ?? '', p.journal_abbrev ?? ''],
      body: plain(joined(p.comments, p.notes, p.abstract)),
      path: `/papers?paper=${p.id}`,
      date: p.added_at.slice(0, 10),
      sub: joined(citeLine(p), p.keywords.join(', ')),
    })
  return out
}

/** The words in a protocol step, for search. */
function moduleText(m: Parameters<typeof moduleSummary>[0]): string {
  switch (m.type) {
    case 'text':
    case 'callout':
      return m.body
    case 'checklist':
      return m.items.join(' ')
    default:
      return moduleSummary(m)
  }
}
