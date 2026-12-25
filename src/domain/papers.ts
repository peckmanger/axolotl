// The paper library (V2.31.0): what a paper is, which folder it sits in, how
// the table is filtered and what counts as the same paper twice.
//
// Everything here lives in the lab book folder on the computer and nowhere
// else. What leaves it is only what you send yourself: a quote with its
// citation, as plain text, into a protocol, an experiment or a note.

import { compareCodes } from './codes'
import type { Project } from './projects'

export interface Author {
  /** The family name, or the whole name of a group ("MalariaGEN"). */
  family: string
  given: string
}

/** What kind of publication it is. It decides how the citation is written. */
export const PAPER_FORMS = [
  { id: 'article', label: 'Journal article' },
  { id: 'preprint', label: 'Preprint' },
  { id: 'chapter', label: 'Book chapter' },
  { id: 'book', label: 'Book' },
  { id: 'thesis', label: 'Thesis' },
  { id: 'other', label: 'Other' },
] as const
export type PaperForm = (typeof PAPER_FORMS)[number]['id']

/** What you read it for: the Type column. */
export const PAPER_TYPES = [
  { id: 'paper', label: 'Paper' },
  { id: 'review', label: 'Review' },
  { id: 'methods', label: 'Methods' },
] as const
export type PaperType = (typeof PAPER_TYPES)[number]['id']

export const RELEVANCES = [
  { id: 'high', label: 'High' },
  { id: 'medium', label: 'Medium' },
  { id: 'low', label: 'Low' },
] as const
export type Relevance = (typeof RELEVANCES)[number]['id']

export const PAPER_STATUSES = [
  { id: 'todo', label: 'To read' },
  { id: 'reading', label: 'Reading' },
  { id: 'done', label: 'Done' },
] as const
export type PaperStatus = (typeof PAPER_STATUSES)[number]['id']

export interface PaperFile {
  /** Its name in papers/files. */
  name: string
  /** What it was called when you added it. */
  original: string
  bytes: number
}

/** The part a citation is made of: what a lookup or a citation file fills in. */
export interface PaperMeta {
  form: PaperForm
  title: string
  authors: Author[]
  year: string | null
  /** The journal, or the book a chapter is in. */
  journal: string | null
  journal_abbrev: string | null
  volume: string | null
  issue: string | null
  pages: string | null
  publisher: string | null
  doi: string | null
  pmid: string | null
  pmcid: string | null
  url: string | null
  abstract: string | null
  type: PaperType
  keywords: string[]
}

export interface Paper extends PaperMeta {
  id: string
  relevance: Relevance | null
  status: PaperStatus
  comments: string | null
  notes: string | null
  /** Ids of projects and of your own folders: a paper can be in several. */
  folders: string[]
  file: PaperFile | null
  added_at: string
  deleted_at?: string | null
}

export interface PaperFolder {
  id: string
  name: string
  /** A project or another folder, or null at the top. */
  parent_id: string | null
  deleted_at?: string | null
}

export const paperPath = (f: PaperFile) => `papers/files/${f.name}`

const str = (v: unknown) => (v == null ? '' : String(v))
const opt = (v: unknown) => (v == null || String(v).trim() === '' ? null : String(v).trim())
const list = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string' && !!x.trim()) : [])
const oneOf = <T extends string>(options: readonly { id: T }[], v: unknown, otherwise: T): T => options.find((o) => o.id === v)?.id ?? otherwise

export function toPaper(d: Record<string, unknown>): Paper {
  const f = d.file as Partial<PaperFile> | null | undefined
  return {
    id: str(d.id),
    form: oneOf(PAPER_FORMS, d.form, 'article'),
    title: cleanTitle(str(d.title)),
    authors: Array.isArray(d.authors) ? (d.authors as Partial<Author>[]).map((a) => ({ family: str(a?.family), given: str(a?.given) })).filter((a) => a.family || a.given) : [],
    year: opt(d.year),
    journal: opt(d.journal),
    journal_abbrev: opt(d.journal_abbrev),
    volume: opt(d.volume),
    issue: opt(d.issue),
    pages: opt(d.pages),
    publisher: opt(d.publisher),
    doi: opt(d.doi),
    pmid: opt(d.pmid),
    pmcid: opt(d.pmcid),
    url: webUrl(opt(d.url)),
    abstract: opt(d.abstract),
    type: oneOf(PAPER_TYPES, d.type, 'paper'),
    keywords: list(d.keywords),
    relevance: RELEVANCES.find((r) => r.id === d.relevance)?.id ?? null,
    status: oneOf(PAPER_STATUSES, d.status, 'todo'),
    comments: opt(d.comments),
    notes: d.notes == null || d.notes === '' ? null : String(d.notes),
    folders: list(d.folders),
    file: f && typeof f.name === 'string' && f.name ? { name: f.name, original: str(f.original) || f.name, bytes: Number(f.bytes) || 0 } : null,
    added_at: str(d.added_at) || new Date(0).toISOString(),
    deleted_at: opt(d.deleted_at),
  }
}

export const paperRow = (p: Paper): Record<string, unknown> & { id: string } => ({ ...p, deleted_at: p.deleted_at ?? null })

export const emptyMeta = (): PaperMeta => ({
  form: 'article',
  title: '',
  authors: [],
  year: null,
  journal: null,
  journal_abbrev: null,
  volume: null,
  issue: null,
  pages: null,
  publisher: null,
  doi: null,
  pmid: null,
  pmcid: null,
  url: null,
  abstract: null,
  type: 'paper',
  keywords: [],
})

export function newPaper(meta: Partial<PaperMeta> = {}, fields: Partial<Paper> = {}): Paper {
  return {
    ...emptyMeta(),
    ...meta,
    id: crypto.randomUUID(),
    relevance: null,
    status: 'todo',
    comments: null,
    notes: null,
    folders: [],
    file: null,
    added_at: new Date().toISOString(),
    deleted_at: null,
    ...fields,
  }
}

export function toPaperFolder(d: Record<string, unknown>): PaperFolder {
  return { id: str(d.id), name: str(d.name) || 'Folder', parent_id: opt(d.parent_id), deleted_at: opt(d.deleted_at) }
}

/** "Ariey 2014": how a paper is named everywhere a title is too long. */
export function shortName(p: Pick<PaperMeta, 'authors' | 'year' | 'title'>): string {
  const who = p.authors[0]?.family || p.authors[0]?.given
  if (!who) return p.title.split(/\s+/).slice(0, 5).join(' ') || 'Untitled paper'
  return p.year ? `${who} ${p.year}` : who
}

// ------------------------------------------------------------------ files

const ascii = (s: string) =>
  s
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/ß/g, 'ss')
    .replace(/[øØ]/g, 'o')
    .replace(/[æÆ]/g, 'ae')
    .replace(/[łŁ]/g, 'l')
    .replace(/[đĐ]/g, 'd')
    .replace(/[^A-Za-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')

/**
 * The name a PDF gets in the folder: who, when, the start of the title, and
 * a few characters that make it unique. Readable in Finder or Explorer, and
 * plain enough for both.
 */
export function pdfFileName(p: Pick<PaperMeta, 'authors' | 'year' | 'title'>, unique: string = crypto.randomUUID().slice(0, 8)): string {
  const stem = [ascii(p.authors[0]?.family ?? '').slice(0, 30), ascii(p.year ?? ''), ascii(p.title).slice(0, 50).replace(/-+$/, '')].filter(Boolean).join('-')
  return `${stem || 'paper'}-${unique}.pdf`
}

// ------------------------------------------------------------------ identifiers

/** A DOI as it is written in a reference, stripped of its address and of the full stop after it. */
export function cleanDoi(raw: string | null | undefined): string | null {
  const m = /10\.\d{4,9}\/[^\s"<>{}|\\^`]+/i.exec(decode(raw ?? ''))
  if (!m) return null
  let doi = m[0].replace(/[.,;:'’”\]]+$/, '')
  // "(doi: 10.1000/abc(1)2)" closes one bracket more than it opens.
  while (doi.endsWith(')') && (doi.match(/\)/g)?.length ?? 0) > (doi.match(/\(/g)?.length ?? 0)) doi = doi.slice(0, -1).replace(/[.,;:]+$/, '')
  return doi.toLowerCase()
}

function decode(s: string): string {
  if (!s.includes('%')) return s
  try {
    return decodeURIComponent(s)
  } catch {
    return s
  }
}

export const cleanPmid = (raw: string | null | undefined): string | null => /^\s*(?:PMID:?\s*)?(\d{4,9})\s*$/i.exec(raw ?? '')?.[1] ?? null
export const cleanPmcid = (raw: string | null | undefined): string | null => {
  const m = /PMC\s*(\d{4,9})/i.exec(raw ?? '')
  return m ? `PMC${m[1]}` : null
}

// ------------------------------------------------------------------ the same paper twice

/**
 * Text without its HTML or JATS tags. Taking a tag out can leave a new one
 * behind ("<<i>b>"), so it goes on until nothing changes.
 */
export function stripTags(s: string): string {
  let was: string
  do {
    was = s
    s = s.replace(/<\/?(jats:)?(p|title|sec|h\d|br|div)\b[^>]*>/gi, ' ').replace(/<\/?[a-z][^>]*>/gi, '')
  } while (s !== was)
  return s
}

/** A web address, or nothing: a file from elsewhere may hold "javascript:…" where a link belongs. */
export const webUrl = (raw: string | null | undefined): string | null => {
  const url = (raw ?? '').trim()
  return /^https?:\/\//i.test(url) ? url : null
}

/** Catalogues sometimes hand out a title with its tags spelled out, as "CD4<sup>+</sup>". */
export function cleanTitle(title: string): string {
  let before
  let t = title
  // Again until nothing changes: taking one tag out can leave another behind.
  do {
    before = t
    t = t.replace(/<\/?(sup|sub|i|b|em|strong|scp|sc|u|span|italic|bold)\b[^<>]*>/gi, '')
  } while (t !== before)
  return t.replace(/\s+/g, ' ')
}

export const titleKey = (t: string) =>
  stripTags(t)
    .normalize('NFKD')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, '')

/** The entry this is already in the library as, if any. */
export function findDuplicate<T extends PaperMeta>(p: PaperMeta, papers: T[]): T | null {
  const doi = cleanDoi(p.doi)
  const key = titleKey(p.title)
  return (
    papers.find((q) => {
      if (doi && cleanDoi(q.doi) === doi) return true
      if (p.pmid && q.pmid === p.pmid) return true
      if (p.pmcid && q.pmcid === p.pmcid) return true
      // Two different DOIs are two different papers, whatever they are called:
      // a preprint and its published version, or two "Editorial"s.
      if (doi && cleanDoi(q.doi)) return false
      if (key.length < 12 || titleKey(q.title) !== key) return false
      return !p.year || !q.year || Math.abs(Number(p.year) - Number(q.year)) <= 1
    }) ?? null
  )
}

/** Fills in what is missing and overwrites nothing. */
export function mergeMissing<T extends PaperMeta>(have: T, extra: PaperMeta): T {
  const out = { ...have }
  for (const key of ['title', 'year', 'journal', 'journal_abbrev', 'volume', 'issue', 'pages', 'publisher', 'doi', 'pmid', 'pmcid', 'url', 'abstract'] as const) {
    if (!out[key] && extra[key]) (out as Record<string, unknown>)[key] = extra[key]
  }
  if (!out.authors.length) out.authors = extra.authors
  if (!out.keywords.length) out.keywords = extra.keywords
  if (out.type === 'paper') out.type = extra.type
  return out
}

/** Whether merging would change anything, so an import only writes what it has to. */
export const addsSomething = (have: PaperMeta, extra: PaperMeta) => JSON.stringify(mergeMissing(have, extra)) !== JSON.stringify(have)

// ------------------------------------------------------------------ folders

export interface FolderNode {
  id: string
  name: string
  kind: 'project' | 'folder'
  depth: number
  colour?: string
  /** This folder and everything under it. */
  within: string[]
}

export const ALL_PAPERS = 'all'
export const UNFILED = 'none'

/**
 * The tree on the left: your projects with their sub-projects, as they are
 * under Projects, and your own folders, inside a project or beside them.
 * Every folder is listed exactly once, even when what it hung under is gone.
 */
export function folderTree(projects: Project[], folders: PaperFolder[]): FolderNode[] {
  const items = [
    ...projects.slice().sort((a, b) => compareCodes(a.code, b.code)).map((p) => ({ id: p.id, name: p.name, parent: p.parent_id, kind: 'project' as const, colour: p.colour })),
    ...folders.slice().sort((a, b) => a.name.localeCompare(b.name, 'en', { sensitivity: 'base' })).map((f) => ({ id: f.id, name: f.name, parent: f.parent_id, kind: 'folder' as const, colour: undefined })),
  ]
  const known = new Set(items.map((i) => i.id))
  const out: FolderNode[] = []
  const seen = new Set<string>()
  const walk = (parent: string | null, depth: number): string[] => {
    const ids: string[] = []
    for (const i of items) {
      const under = i.parent && known.has(i.parent) ? i.parent : null
      if (under !== parent || seen.has(i.id)) continue
      seen.add(i.id)
      const node: FolderNode = { id: i.id, name: i.name, kind: i.kind, depth, ...(i.colour ? { colour: i.colour } : {}), within: [i.id] }
      out.push(node)
      node.within.push(...walk(i.id, depth + 1))
      ids.push(...node.within)
    }
    return ids
  }
  walk(null, 0)
  // Two folders each inside the other are reachable from nowhere: show them at the top.
  for (const i of items) if (!seen.has(i.id)) (seen.add(i.id), out.push({ id: i.id, name: i.name, kind: i.kind, depth: 0, within: [i.id] }))
  return out
}

export function inFolder(p: Paper, folder: string, tree: FolderNode[]): boolean {
  if (folder === ALL_PAPERS) return true
  if (folder === UNFILED) return !p.folders.some((id) => tree.some((n) => n.id === id))
  const node = tree.find((n) => n.id === folder)
  return p.folders.some((id) => (node?.within ?? [folder]).includes(id))
}

export const folderNames = (p: Paper, tree: FolderNode[]) => tree.filter((n) => p.folders.includes(n.id)).map((n) => n.name)

export function allKeywords(papers: Paper[]): string[] {
  const seen = new Map<string, string>()
  for (const p of papers) for (const k of p.keywords) if (!seen.has(k.toLowerCase())) seen.set(k.toLowerCase(), k)
  return [...seen.values()].sort((a, b) => a.localeCompare(b, 'en', { sensitivity: 'base' }))
}

/** "synchronization, #ML10" as tags, each once. */
export function parseKeywords(text: string): string[] {
  const out: string[] = []
  for (const part of text.split(/[,;\n]+/)) {
    const t = part.trim().replace(/^#/, '').trim()
    if (t && !out.some((x) => x.toLowerCase() === t.toLowerCase())) out.push(t)
  }
  return out
}

// ------------------------------------------------------------------ views, filter and sort

export interface PaperFilter {
  folder?: string
  keywords?: string[]
  q?: string
  relevance?: Relevance
  type?: PaperType
  status?: PaperStatus
}

export interface PaperView {
  id: string
  name: string
  filter: PaperFilter
  shown: boolean
  /** One of the four that come with the app: it can be hidden, not deleted. */
  builtIn?: boolean
}

const fold = (s: string) =>
  s
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')

const searchText = (p: Paper) =>
  fold([p.title, ...p.authors.map((a) => `${a.given} ${a.family}`), p.year, p.journal, p.journal_abbrev, p.doi, p.pmid, p.pmcid, ...p.keywords, p.comments, p.notes, p.abstract].filter(Boolean).join(' '))

/** `pdfText` holds the words of each PDF, where they have been read. */
export function filterPapers(papers: Paper[], filters: PaperFilter[], tree: FolderNode[], pdfText?: Map<string, string>): Paper[] {
  return papers.filter((p) =>
    filters.every((f) => {
      if (f.folder && !inFolder(p, f.folder, tree)) return false
      if (f.keywords?.length && !f.keywords.every((k) => p.keywords.some((x) => x.toLowerCase() === k.toLowerCase()))) return false
      if (f.relevance && p.relevance !== f.relevance) return false
      if (f.type && p.type !== f.type) return false
      if (f.status && p.status !== f.status) return false
      const terms = fold(f.q ?? '').split(/\s+/).filter(Boolean)
      if (terms.length) {
        const text = `${searchText(p)} ${pdfText?.get(p.id) ?? ''}`
        if (!terms.every((t) => text.includes(t))) return false
      }
      return true
    }),
  )
}

/** Two filters as one, for saving what is on screen as a view. The second wins where both say something. */
export function joinFilters(a: PaperFilter, b: PaperFilter): PaperFilter {
  const out: PaperFilter = { ...a }
  if (b.folder && b.folder !== ALL_PAPERS) out.folder = b.folder
  const keywords = parseKeywords([...(a.keywords ?? []), ...(b.keywords ?? [])].join(','))
  if (keywords.length) out.keywords = keywords
  const q = [a.q, b.q].filter((x) => x?.trim()).join(' ')
  if (q) out.q = q
  return out
}

export const isFiltering = (f: PaperFilter) => !!((f.folder && f.folder !== ALL_PAPERS) || f.keywords?.length || f.q?.trim())

export const PAPER_COLUMNS = [
  { id: 'file', label: 'PDF', hint: 'An icon in front, for papers that have one', width: 34 },
  { id: 'status', label: 'Status', hint: 'To read, reading, done', width: 100 },
  { id: 'author', label: 'Author, year', hint: '', width: 116 },
  { id: 'title', label: 'Title', hint: 'Always shown', width: 0 },
  { id: 'keywords', label: 'Keywords', hint: '', width: 130 },
  { id: 'type', label: 'Type', hint: 'Paper, review, methods', width: 78 },
  { id: 'relevance', label: 'Relevance', hint: 'High, medium, low', width: 92 },
  { id: 'comments', label: 'Comments', hint: '', width: 142 },
  { id: 'journal', label: 'Journal', hint: '', width: 140 },
  { id: 'added', label: 'Date added', hint: '', width: 104 },
] as const
export type PaperColumn = (typeof PAPER_COLUMNS)[number]['id']

export interface PaperSort {
  column: PaperColumn
  down: boolean
}

const order = (options: readonly { id: string }[], v: string | null) => (v === null ? options.length : options.findIndex((o) => o.id === v))

export function sortPapers(papers: Paper[], sort: PaperSort): Paper[] {
  const text = (a: string | null, b: string | null) => (!a || !b ? (a ? -1 : b ? 1 : 0) : a.localeCompare(b, 'en', { sensitivity: 'base', numeric: true }))
  const by: Record<PaperColumn, (a: Paper, b: Paper) => number> = {
    status: (a, b) => order(PAPER_STATUSES, a.status) - order(PAPER_STATUSES, b.status),
    author: (a, b) => text(shortName(a), shortName(b)),
    title: (a, b) => text(a.title, b.title),
    keywords: (a, b) => text(a.keywords.join(' '), b.keywords.join(' ')),
    type: (a, b) => order(PAPER_TYPES, a.type) - order(PAPER_TYPES, b.type),
    relevance: (a, b) => order(RELEVANCES, a.relevance) - order(RELEVANCES, b.relevance),
    comments: (a, b) => text(a.comments, b.comments),
    file: (a, b) => Number(!a.file) - Number(!b.file),
    journal: (a, b) => text(a.journal, b.journal),
    added: (a, b) => a.added_at.localeCompare(b.added_at),
  }
  const dir = sort.down ? -1 : 1
  return papers.slice().sort((a, b) => dir * by[sort.column](a, b) || text(shortName(a), shortName(b)) || text(a.title, b.title))
}

// ------------------------------------------------------------------ settings

export interface PaperLabel {
  id: string
  name: string
  colour: string
}

export const CITATION_STYLES = [
  { id: 'apa', label: 'APA 7th' },
  { id: 'vancouver', label: 'Vancouver' },
  { id: 'nature', label: 'Nature' },
  { id: 'cell', label: 'Cell' },
] as const
export type CitationStyle = (typeof CITATION_STYLES)[number]['id']

export interface PaperSettings {
  /** In the order the table shows them. Title is always shown. */
  columns: { id: PaperColumn; shown: boolean }[]
  views: PaperView[]
  labels: PaperLabel[]
  style: CitationStyle
  /** Ask Crossref and Europe PMC for the details of what you add. */
  lookup: boolean
  /** Links inside a PDF, to a figure, a reference or a web page, can be clicked. */
  links: boolean
  sort: PaperSort
}

const BUILT_IN_VIEWS: PaperView[] = [
  { id: 'all', name: 'All', filter: {}, shown: true, builtIn: true },
  { id: 'high', name: 'High relevance', filter: { relevance: 'high' }, shown: true, builtIn: true },
  { id: 'methods', name: 'Methods', filter: { type: 'methods' }, shown: true, builtIn: true },
  { id: 'toread', name: 'To read', filter: { status: 'todo' }, shown: false, builtIn: true },
]

export const PAPER_SETTINGS_DEFAULTS: PaperSettings = {
  columns: PAPER_COLUMNS.map((c) => ({ id: c.id, shown: !['status', 'journal', 'added'].includes(c.id) })),
  views: BUILT_IN_VIEWS,
  labels: [
    { id: 'key', name: 'Key point', colour: '#ffe27a' },
    { id: 'methods', name: 'Methods', colour: '#b5d6ff' },
    { id: 'result', name: 'Result', colour: '#b4e8c1' },
    { id: 'cite', name: 'To cite', colour: '#ffc2dc' },
  ],
  style: 'apa',
  lookup: true,
  links: true,
  sort: { column: 'added', down: true },
}

/** Settings as saved, made whole: a column or a view a later version adds simply turns up. */
export function toPaperSettings(d: Record<string, unknown> | null | undefined): PaperSettings {
  const base = PAPER_SETTINGS_DEFAULTS
  if (!d) return base
  const columns = (Array.isArray(d.columns) ? (d.columns as { id?: unknown; shown?: unknown }[]) : [])
    .filter((c) => PAPER_COLUMNS.some((x) => x.id === c?.id))
    .map((c) => ({ id: c.id as PaperColumn, shown: c.id === 'title' || c.shown === true }))
  for (const c of base.columns) if (!columns.some((x) => x.id === c.id)) columns.push(c)
  // The PDF's icon stands in front of the row, whatever the order (V2.36.0).
  columns.sort((a, b) => Number(b.id === 'file') - Number(a.id === 'file'))
  const views = (Array.isArray(d.views) ? (d.views as Partial<PaperView>[]) : [])
    .filter((v) => v && typeof v.id === 'string')
    .map((v) => {
      const builtIn = BUILT_IN_VIEWS.find((b) => b.id === v.id)
      return builtIn ? { ...builtIn, shown: v.shown !== false } : { id: v.id!, name: str(v.name) || 'View', filter: (v.filter ?? {}) as PaperFilter, shown: v.shown !== false }
    })
  for (const v of BUILT_IN_VIEWS) if (!views.some((x) => x.id === v.id)) views.push(v)
  const labels = (Array.isArray(d.labels) ? (d.labels as Partial<PaperLabel>[]) : [])
    .filter((l) => l && typeof l.id === 'string' && /^#[0-9a-f]{6}$/i.test(str(l.colour)))
    .map((l) => ({ id: l.id!, name: str(l.name), colour: l.colour! }))
  const sort = d.sort as Partial<PaperSort> | undefined
  return {
    columns,
    views,
    labels: labels.length ? labels : base.labels,
    style: oneOf(CITATION_STYLES, d.style, base.style),
    lookup: d.lookup !== false,
    links: d.links !== false,
    sort: sort && PAPER_COLUMNS.some((c) => c.id === sort.column) ? { column: sort.column!, down: sort.down === true } : base.sort,
  }
}

/** "Trager and Jensen 1976, Science": enough to know which paper it is. */
export function citeLine(p: PaperMeta): string {
  const [a, b, c] = p.authors
  const who = a ? (b && !c ? `${a.family} and ${b.family} ${p.year ?? ''}`.trim() : shortName(p)) : (p.year ?? '')
  return [who, p.journal].filter(Boolean).join(', ')
}
