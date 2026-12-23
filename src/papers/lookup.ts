import { fullPages, guessFromText, guessType, plainText, type CitationQuery } from '../domain/citations'
import { cleanDoi, emptyMeta, mergeMissing, parseKeywords, titleKey, type PaperForm, type PaperMeta } from '../domain/papers'

// Looking a paper up (V2.31.0), at two public catalogues: Crossref, which
// knows every DOI a publisher registers, and Europe PMC, which knows PubMed
// numbers, abstracts and keywords. Only the DOI, the number or the citation
// text you pasted is sent. Settings → Papers switches it off.

export interface Match {
  meta: PaperMeta
  /** Certain: found by its own number. Otherwise a best match for text, to be checked by you. */
  sure: boolean
  /** The next best ones, for "Other match". */
  others: PaperMeta[]
}

export class LookupError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'LookupError'
  }
}

type Json = Record<string, unknown>
export type Fetcher = (url: string) => Promise<{ ok: boolean; status: number; json(): Promise<unknown> }>
const browserFetch: Fetcher = (url) => fetch(url, { credentials: 'omit', referrerPolicy: 'no-referrer', signal: AbortSignal.timeout(20_000) })

/** Crossref asks for no more than one text search a second and five lookups a second. */
export function spacer(ms: number, wait = (n: number) => new Promise<void>((r) => setTimeout(r, n)), now = () => Date.now()) {
  let next = 0
  return async () => {
    const at = Math.max(now(), next)
    next = at + ms
    if (at > now()) await wait(at - now())
  }
}
const searchTurn = spacer(1100)
const doiTurn = spacer(220)

async function get(fetcher: Fetcher, url: string): Promise<Json | null> {
  let res
  try {
    res = await fetcher(url)
    // Crossref counts everyone behind one address together, so a whole
    // institute can be over its limit for a moment. Once more is usually enough.
    if (res.status === 429) {
      await new Promise((r) => setTimeout(r, 2500))
      res = await fetcher(url)
    }
  } catch {
    throw new LookupError('The catalogue could not be reached. Check the internet connection and try again.')
  }
  if (res.status === 404) return null
  if (res.status === 429) throw new LookupError('The catalogue asks for a short break. Try again in a minute.')
  if (!res.ok) throw new LookupError(`The catalogue did not answer (${res.status}). Try again later.`)
  return (await res.json()) as Json
}

const CROSSREF = 'https://api.crossref.org/works'
const EPMC = 'https://www.ebi.ac.uk/europepmc/webservices/rest/search'

const first = (v: unknown): string | null => {
  const s = Array.isArray(v) ? v[0] : v
  return typeof s === 'string' || typeof s === 'number' ? plainText(String(s)) || null : null
}

const FORMS: Record<string, PaperForm> = {
  'journal-article': 'article',
  'proceedings-article': 'article',
  'posted-content': 'preprint',
  'book-chapter': 'chapter',
  'book-section': 'chapter',
  book: 'book',
  monograph: 'book',
  'edited-book': 'book',
  'reference-book': 'book',
  dissertation: 'thesis',
}

export function fromCrossref(w: Json): PaperMeta {
  const title = [first(w.title) ?? '', first(w.subtitle)].filter(Boolean).join(': ')
  const journal = first(w['container-title']) ?? first((w.institution as Json[] | undefined)?.[0]?.name)
  const date = (k: string) => ((w[k] as Json | undefined)?.['date-parts'] as unknown[][] | undefined)?.[0]?.[0]
  // The year of the issue is the one that is cited; "issued" is whichever came first.
  const year = date('published-print') ?? date('issued') ?? date('published') ?? date('published-online')
  const people = (w.author as Json[] | undefined) ?? []
  return {
    ...emptyMeta(),
    form: FORMS[String(w.type)] ?? 'other',
    title,
    authors: people
      .map((a) => (a.family ? { family: plainText(String(a.family)), given: plainText(String(a.given ?? '')) } : { family: plainText(String(a.name ?? a.given ?? '')), given: '' }))
      .filter((a) => a.family),
    year: year ? String(year) : null,
    journal,
    journal_abbrev: first(w['short-container-title']),
    volume: first(w.volume),
    issue: first(w.issue),
    pages: fullPages(first(w.page) ?? first(w['article-number'])),
    publisher: first(w.publisher),
    doi: cleanDoi(String(w.DOI ?? '')),
    abstract: first(w.abstract)?.replace(/^abstract\s*/i, '') || null,
    type: guessType(title, journal),
  }
}

export function fromEuropePmc(r: Json): PaperMeta {
  const info = (r.journalInfo as Json | undefined) ?? {}
  const journal = (info.journal as Json | undefined) ?? {}
  const people = ((r.authorList as Json | undefined)?.author as Json[] | undefined) ?? []
  const types = ((r.pubTypeList as Json | undefined)?.pubType as string[] | undefined) ?? []
  const words = ((r.keywordList as Json | undefined)?.keyword as string[] | undefined) ?? []
  const title = (first(r.title) ?? '').replace(/\.$/, '')
  // "Science (New York, N.Y.)" is the catalogue's own way of telling two apart.
  const name = first(journal.title)?.replace(/^([^(]+?)\s*\(.*\)$/, '$1') ?? null
  return {
    ...emptyMeta(),
    form: types.some((t) => /preprint/i.test(t)) || r.source === 'PPR' ? 'preprint' : 'article',
    title,
    authors: people
      .map((a) => (a.lastName ? { family: String(a.lastName), given: String(a.firstName ?? a.initials ?? '') } : { family: plainText(String(a.collectiveName ?? a.fullName ?? '')), given: '' }))
      .filter((a) => a.family),
    year: first(info.yearOfPublication) ?? first(r.pubYear),
    journal: name,
    journal_abbrev: first(journal.isoabbreviation) ?? first(journal.medlineAbbreviation),
    volume: first(info.volume),
    issue: first(info.issue),
    pages: fullPages(first(r.pageInfo)),
    doi: cleanDoi(first(r.doi)),
    pmid: r.source === 'MED' ? first(r.pmid ?? r.id) : first(r.pmid),
    pmcid: first(r.pmcid),
    abstract: first(r.abstractText),
    keywords: parseKeywords(words.map(plainText).join(';')),
    type: guessType(title, name, types),
  }
}

async function europePmc(fetcher: Fetcher, query: string): Promise<PaperMeta | null> {
  const res = await get(fetcher, `${EPMC}?query=${encodeURIComponent(query)}&resultType=core&format=json&pageSize=1`)
  const r = ((res?.resultList as Json | undefined)?.result as Json[] | undefined)?.[0]
  return r ? fromEuropePmc(r) : null
}

/** Null when neither catalogue knows it. */
export async function lookUp(q: CitationQuery, fetcher: Fetcher = browserFetch): Promise<Match | null> {
  const sure = (meta: PaperMeta | null): Match | null => (meta?.title ? { meta, sure: true, others: [] } : null)
  if (q.doi) return sure(await byDoi(q.doi, fetcher))
  if (q.pmid || q.pmcid) return sure(await europePmc(fetcher, q.pmid ? `EXT_ID:${q.pmid} AND SRC:MED` : `PMCID:${q.pmcid}`))
  await searchTurn()
  let res: Json | null
  try {
    res = await get(fetcher, `${CROSSREF}?query.bibliographic=${encodeURIComponent(q.text.slice(0, 400))}&rows=4`)
  } catch (e) {
    // Crossref is busy: Europe PMC finds it by its title, if the title can be told apart.
    const title = guessFromText(q.text).title.replace(/["\\]/g, ' ')
    const found = title.length > 20 ? await europePmc(fetcher, `TITLE:"${title}"`).catch(() => null) : null
    if (!found) throw e
    return { meta: found, sure: false, others: [] }
  }
  const items = (((res?.message as Json | undefined)?.items as Json[] | undefined) ?? []).filter((w) => first(w.title)).map(fromCrossref)
  if (!items.length) return null
  const [best, ...others] = rank(items, q.text)
  return { meta: best, sure: false, others }
}

/** The one the text really names goes first: its title is in the text, and so is its year. */
function rank(items: PaperMeta[], text: string): PaperMeta[] {
  const key = titleKey(text)
  const year = guessFromText(text).year
  const score = (m: PaperMeta) => (titleKey(m.title).length > 8 && key.includes(titleKey(m.title)) ? 2 : 0) + (year && m.year === year ? 1 : 0)
  return items.slice().sort((a, b) => score(b) - score(a))
}

/**
 * A DOI is asked for at both, so the entry gets its abstract and PubMed
 * number too. If one of them is down, the other's answer is enough.
 */
async function byDoi(doi: string, fetcher: Fetcher): Promise<PaperMeta | null> {
  await doiTurn()
  const [a, b] = await Promise.allSettled([
    get(fetcher, `${CROSSREF}/${encodeURIComponent(doi)}`).then((r) => (r?.message ? fromCrossref(r.message as Json) : null)),
    europePmc(fetcher, `DOI:"${doi.replace(/"/g, '')}"`),
  ])
  const crossref = a.status === 'fulfilled' ? a.value : null
  // A search that finds something else is no answer.
  const epmc = b.status === 'fulfilled' && b.value?.doi === doi ? b.value : null
  if (!crossref && !epmc) {
    if (a.status === 'rejected') throw a.reason
    return null
  }
  if (!crossref || !epmc) return crossref ?? epmc
  // Europe PMC has the proper ISO abbreviation and knows a review when it sees one.
  const joined = mergeMissing(crossref, epmc)
  return { ...joined, journal_abbrev: epmc.journal_abbrev ?? joined.journal_abbrev, ...(epmc.type !== 'paper' ? { type: epmc.type } : {}) }
}
