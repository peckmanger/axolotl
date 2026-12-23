import { fullPages, guessType, parseAuthor, plainText } from './citations'
import { cleanDoi, cleanPmcid, emptyMeta, parseKeywords, type PaperForm, type PaperMeta } from './papers'

// A whole library from Zotero or EndNote (V2.31.0). Both come as an XML file
// beside a folder of PDFs. This reads the XML into entries, folders and the
// path of each PDF; papers/ImportLibrary.tsx does the copying.
//
// The source is only ever read. Nodes are matched by their name without the
// namespace in front, because the two programs have changed those over the
// years and the names have stayed.

export interface ImportedPaper {
  /** What the source calls it, for matching folders to entries. */
  key: string
  meta: PaperMeta
  notes: string | null
  /** Where its PDF is, as the source writes it: relative to the export, or to the .Data folder. */
  pdf: string | null
  /** Folders it is in, by key. */
  folders: string[]
}
export interface ImportedFolder {
  key: string
  name: string
  parent: string | null
}
export interface ImportedLibrary {
  source: 'zotero' | 'endnote'
  papers: ImportedPaper[]
  folders: ImportedFolder[]
}

export class NotALibraryError extends Error {
  constructor(why: string) {
    super(why)
    this.name = 'NotALibraryError'
  }
}

function xml(text: string): Element {
  const doc = new DOMParser().parseFromString(text.replace(/^\uFEFF/, ''), 'text/xml')
  if (doc.querySelector('parsererror')) throw new NotALibraryError('That file could not be read: it is not complete XML. Export it again and choose the new file.')
  return doc.documentElement
}

const kids = (el: Element, name?: string) => Array.from(el.children).filter((c) => !name || c.localName === name)
const kid = (el: Element | null | undefined, ...path: string[]): Element | null => path.reduce<Element | null>((at, name) => (at ? (kids(at, name)[0] ?? null) : null), el ?? null)
const text = (el: Element | null | undefined) => (el?.textContent ?? '').replace(/\s+/g, ' ').trim() || null
/** rdf:about="…" and rdf:resource="…", whatever the prefix. */
const attr = (el: Element, name: string) => Array.from(el.attributes).find((a) => a.localName === name || a.name === name)?.value ?? null

/** A note is HTML in both programs; here it is kept as plain lines. */
export function noteText(html: string): string {
  return html
    .replace(/<li[^>]*>/gi, '- ')
    .replace(/<\/(p|div|li|h\d|blockquote|tr)>|<br\s*\/?>/gi, '\n')
    .split('\n')
    .map((l) => plainText(l))
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
}

export function readLibrary(source: string): ImportedLibrary {
  const root = xml(source)
  if (root.localName === 'RDF') return readZotero(root)
  if (root.localName === 'xml' || root.getElementsByTagName('record').length) return readEndnote(root)
  throw new NotALibraryError('That file is neither a Zotero RDF export nor an EndNote XML export.')
}

// ------------------------------------------------------------------ Zotero

const ZOTERO_FORMS: Record<string, PaperForm> = { journalArticle: 'article', magazineArticle: 'article', newspaperArticle: 'article', conferencePaper: 'article', preprint: 'preprint', bookSection: 'chapter', encyclopediaArticle: 'chapter', book: 'book', thesis: 'thesis', Article: 'article', BookSection: 'chapter', Book: 'book', Thesis: 'thesis' }
/** Nodes that are parts of an entry, not entries. */
const ZOTERO_PARTS = new Set(['Attachment', 'Memo', 'Collection', 'Journal', 'Series', 'Seq', 'Organization', 'Person'])

function readZotero(root: Element): ImportedLibrary {
  const nodes = kids(root)
  const byAbout = new Map<string, Element[]>()
  for (const n of nodes) {
    const about = attr(n, 'about')
    if (about) byAbout.set(about, [...(byAbout.get(about) ?? []), n])
  }
  const linked = (el: Element, name: string) =>
    kids(el, name).flatMap((l) => {
      const to = attr(l, 'resource')
      return to ? (byAbout.get(to) ?? []) : kids(l)
    })

  const folders: ImportedFolder[] = []
  const inFolders = new Map<string, string[]>()
  const collections = nodes.filter((n) => n.localName === 'Collection')
  const parentOf = new Map<string, string>()
  for (const c of collections) {
    const key = attr(c, 'about') ?? ''
    for (const part of kids(c, 'hasPart')) {
      const to = attr(part, 'resource')
      if (!to) continue
      if (collections.some((x) => attr(x, 'about') === to)) parentOf.set(to, key)
      else inFolders.set(to, [...(inFolders.get(to) ?? []), key])
    }
  }
  for (const c of collections) {
    const key = attr(c, 'about') ?? ''
    folders.push({ key, name: text(kid(c, 'title')) ?? 'Collection', parent: parentOf.get(key) ?? null })
  }

  const papers: ImportedPaper[] = []
  for (const n of nodes) {
    const type = text(kid(n, 'itemType')) ?? n.localName
    if (ZOTERO_PARTS.has(n.localName) || type === 'attachment' || type === 'note') continue
    const title = plainText(text(kid(n, 'title')))
    if (!title) continue
    const key = attr(n, 'about') ?? ''
    // The journal, the volume and often the DOI are on the thing it is part of.
    const partOf = linked(n, 'isPartOf')
    const journal = partOf.find((p) => p.localName !== 'Series') ?? null
    const both = [n, ...partOf]
    const ids = both.flatMap((e) => kids(e, 'identifier')).map((i) => text(i) ?? '')
    const extra = text(kid(n, 'description')) ?? ''
    const first = (name: string) => both.map((e) => text(kid(e, name))).find(Boolean) ?? null
    const journalName = plainText(text(kid(journal, 'title'))) || null
    const attachments = linked(n, 'link').filter((a) => a.localName === 'Attachment')
    // Older exports put attachments inside the entry.
    const pdfs = [...attachments, ...kids(n, 'Attachment')]
      .map((a) => ({ path: attr(kid(a, 'resource') ?? a, 'resource'), mime: text(kid(a, 'type')) ?? '' }))
      .filter((a) => a.path && !/^https?:/i.test(a.path) && (/pdf/i.test(a.mime) || /\.pdf$/i.test(a.path)))
    const memos = [...linked(n, 'isReferencedBy'), ...kids(n, 'Memo')].filter((m) => m.localName === 'Memo').map((m) => noteText(kid(m, 'value')?.textContent ?? ''))
    const subjects = kids(n, 'subject').map((s) => text(s) ?? '')
    const meta: PaperMeta = {
      ...emptyMeta(),
      form: ZOTERO_FORMS[type] ?? 'other',
      title,
      authors: kids(kid(n, 'authors', 'Seq') ?? n, 'li')
        .map((li) => kid(li, 'Person') ?? li)
        .map((p) => ({ family: text(kid(p, 'surname')) ?? text(kid(p, 'name')) ?? '', given: text(kid(p, 'givenName')) ?? text(kid(p, 'givenname')) ?? '' }))
        .filter((a) => a.family || a.given),
      year: /\b(1[5-9]\d\d|20\d\d)\b/.exec(text(kid(n, 'date')) ?? '')?.[1] ?? null,
      journal: journalName,
      journal_abbrev: text(kid(journal, 'alternative')),
      volume: first('volume'),
      issue: first('number'),
      pages: fullPages(text(kid(n, 'pages'))),
      publisher: text(kid(n, 'publisher', 'Organization', 'name')) ?? text(kid(n, 'publisher')),
      doi: [...ids, extra, key].map(cleanDoi).find(Boolean) ?? null,
      pmid: /PMID:?\s*(\d{4,9})/i.exec(extra)?.[1] ?? null,
      pmcid: cleanPmcid(extra),
      url: [text(kid(n, 'identifier', 'URI', 'value')), key].find((u) => u && /^https?:/i.test(u) && !/doi\.org/i.test(u)) ?? null,
      abstract: plainText(text(kid(n, 'abstract'))) || null,
      keywords: parseKeywords(subjects.join(';')),
      type: guessType(title, journalName),
    }
    papers.push({ key, meta, notes: memos.filter(Boolean).join('\n\n') || null, pdf: pdfs[0]?.path ?? null, folders: inFolders.get(key) ?? [] })
  }
  if (!papers.length) throw new NotALibraryError('There are no papers in that Zotero export.')
  return { source: 'zotero', papers, folders }
}

// ------------------------------------------------------------------ EndNote

function readEndnote(root: Element): ImportedLibrary {
  const papers: ImportedPaper[] = []
  Array.from(root.getElementsByTagName('record')).forEach((r, i) => {
    const kind = attr(kid(r, 'ref-type') ?? r, 'name') ?? 'Journal Article'
    const form: PaperForm = /electronic article|journal/i.test(kind) ? 'article' : /section|chapter/i.test(kind) ? 'chapter' : /thesis/i.test(kind) ? 'thesis' : /preprint/i.test(kind) ? 'preprint' : /book/i.test(kind) ? 'book' : 'other'
    const title = plainText(text(kid(r, 'titles', 'title')))
    if (!title) return
    const journal = plainText(text(kid(r, 'periodical', 'full-title')) ?? text(kid(r, 'titles', 'secondary-title'))) || null
    const urls = Array.from(kid(r, 'urls')?.getElementsByTagName('url') ?? []).map((u) => text(u) ?? '')
    const accession = text(kid(r, 'accession-num'))
    const meta: PaperMeta = {
      ...emptyMeta(),
      form,
      title,
      authors: kids(kid(r, 'contributors', 'authors') ?? r, 'author').map((a) => parseAuthor(text(a) ?? '')).filter((a) => a.family),
      year: /\b(1[5-9]\d\d|20\d\d)\b/.exec(text(kid(r, 'dates', 'year')) ?? '')?.[1] ?? null,
      journal,
      journal_abbrev: text(kid(r, 'periodical', 'abbr-1')) ?? text(kid(r, 'titles', 'alt-title')),
      volume: text(kid(r, 'volume')),
      issue: text(kid(r, 'number')),
      pages: fullPages(text(kid(r, 'pages')) ?? text(kid(r, 'electronic-resource-num-article'))),
      publisher: text(kid(r, 'publisher')),
      doi: cleanDoi(text(kid(r, 'electronic-resource-num'))) ?? urls.filter((u) => /doi\.org/i.test(u)).map(cleanDoi).find(Boolean) ?? null,
      pmid: accession && /^\d{6,9}$/.test(accession) ? accession : null,
      pmcid: cleanPmcid(text(kid(r, 'custom2'))),
      url: urls.find((u) => /^https?:/i.test(u) && !/doi\.org/i.test(u)) ?? null,
      abstract: plainText(text(kid(r, 'abstract'))) || null,
      // EndNote may put several keywords in one field, on lines of their own.
      keywords: parseKeywords(kids(kid(r, 'keywords') ?? r, 'keyword').map((k) => (k.textContent ?? '').trim()).join('\n')),
      type: guessType(title, journal, [kind]),
    }
    const pdf = urls.find((u) => /^internal-pdf:/i.test(u)) ?? urls.find((u) => /\.pdf$/i.test(u) && !/^https?:/i.test(u)) ?? null
    const notes = [text(kid(r, 'research-notes'))].filter(Boolean).join('\n\n')
    papers.push({ key: text(kid(r, 'rec-number')) ?? String(i), meta, notes: notes || null, pdf, folders: [] })
  })
  if (!papers.length) throw new NotALibraryError('There are no papers in that EndNote export.')
  // EndNote's XML says nothing about its groups, so there are no folders to bring.
  return { source: 'endnote', papers, folders: [] }
}

// ------------------------------------------------------------------ finding the PDFs

const unescape = (s: string) => {
  try {
    return decodeURIComponent(s)
  } catch {
    return s
  }
}
/** A Mac writes ü as u + ¨ in a file name and an export may not, so both are compared the same way. */
const norm = (s: string) => unescape(s).normalize('NFC').replace(/\\/g, '/').toLowerCase()

/**
 * The file a source means, among those in the folder you chose. Zotero says
 * "files/12/Ariey 2014.pdf" from beside the RDF; EndNote says
 * "internal-pdf://3176/Ariey-2014.pdf", which is PDF/3176/Ariey-2014.pdf in
 * the .Data folder. Either way the last two parts are enough to be sure.
 */
export function fileFinder<T extends { path: string }>(files: T[]): (pdf: string) => T | null {
  const byTail = new Map<string, T>()
  for (const f of files) {
    const parts = norm(f.path).split('/')
    byTail.set(parts.slice(-2).join('/'), f)
  }
  return (pdf) => {
    const parts = norm(pdf.replace(/^internal-pdf:\/\//i, '')).split('/').filter(Boolean)
    return byTail.get(parts.slice(-2).join('/')) ?? null
  }
}
