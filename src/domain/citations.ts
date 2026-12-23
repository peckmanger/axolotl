import { cleanDoi, cleanPmcid, cleanPmid, emptyMeta, parseKeywords, type Author, type Paper, type PaperForm, type PaperMeta, type PaperType } from './papers'

// Reading citations (V2.31.0): whatever you paste or drop, down to entries.
//
//   RIS       what most journals and Web of Science offer
//   BibTeX    from Google Scholar, LaTeX users, JabRef
//   .enw      EndNote's tagged format
//   .nbib     PubMed's "Citation manager" file
//   text      a DOI, a PMID, a PMCID, or a reference copied out of a paper
//
// The first four are complete in themselves. Text is only enough to look the
// paper up with, so it comes back as a query for papers/lookup.ts.

export type CitationFormat = 'ris' | 'bibtex' | 'enw' | 'nbib' | 'text'

/** What a line of text gives to look a paper up by. */
export interface CitationQuery {
  /** The text as pasted, for showing beside the match. */
  text: string
  doi?: string
  pmid?: string
  pmcid?: string
}

export type Parsed = { meta: PaperMeta } | { query: CitationQuery }

export function detectFormat(text: string): CitationFormat {
  if (/^\s*TY\s{2}- /m.test(text)) return 'ris'
  if (/^\s*@\w+\s*[{(]/m.test(text)) return 'bibtex'
  if (/^PMID- ?\d/m.test(text) || (/^TI {2}- /m.test(text) && /^(FAU|AU {2})- /m.test(text))) return 'nbib'
  if (/^%0 /m.test(text) || (/^%T /m.test(text) && /^%A /m.test(text))) return 'enw'
  return 'text'
}

export function readCitations(text: string): Parsed[] {
  const clean = text.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n')
  switch (detectFormat(clean)) {
    case 'ris':
      return parseRis(clean).map((meta) => ({ meta }))
    case 'bibtex':
      return parseBibtex(clean).map((meta) => ({ meta }))
    case 'nbib':
      return parseNbib(clean).map((meta) => ({ meta }))
    case 'enw':
      return parseEnw(clean).map((meta) => ({ meta }))
    case 'text':
      return splitReferences(clean).map((t) => ({ query: queryOf(t) }))
  }
}

// ------------------------------------------------------------------ pieces

/** Tags and entities out of a title or an abstract, and the spaces they leave tidied. */
export function plainText(s: string | null | undefined): string {
  return (s ?? '')
    .replace(/<\/?(jats:)?(p|title|sec|h\d|br|div)\b[^>]*>/gi, ' ')
    .replace(/<\/?[a-z][^>]*>/gi, '')
    .replace(/&#x([0-9a-f]+);/gi, (_, h: string) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, n: string) => String.fromCodePoint(Number(n)))
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/\s+/g, ' ')
    .trim()
}

const PARTICLE = /^(van|von|der|den|de|del|della|di|da|dos|du|la|le|ten|ter|zu|zur|af|al|el|bin|ibn)$/i

/** "Ariey, Frédéric", "Ariey F", "Frédéric Ariey" or a group's name. */
export function parseAuthor(raw: string): Author {
  const s = raw.replace(/\s+/g, ' ').trim().replace(/[,;]$/, '')
  if (!s) return { family: '', given: '' }
  if (s.includes(',')) {
    const [family, given = '', suffix = ''] = s.split(',').map((x) => x.trim())
    return { family: /^(jr|sr|i{2,3}|iv)\.?$/i.test(suffix) ? `${family} ${suffix}` : family, given: given || '' }
  }
  const parts = s.split(' ')
  if (parts.length === 1) return { family: s, given: '' }
  // "Trager W", "Le Roch KG": a last word that is all initials.
  const last = parts.at(-1)!
  if (/^[\p{Lu}](?:[.-]?[\p{Lu}]){0,3}\.?$/u.test(last) && !/^[\p{Lu}]\.?$/u.test(parts[0])) return { family: parts.slice(0, -1).join(' '), given: last }
  // A group is not a person with a surname.
  if (parts.length > 4 || /\b(consortium|group|network|team|collaboration|investigators|committee|project|organi[sz]ation|initiative)\b/i.test(s)) return { family: s, given: '' }
  let i = parts.length - 1
  while (i > 1 && PARTICLE.test(parts[i - 1])) i--
  return { family: parts.slice(i).join(' '), given: parts.slice(0, i).join(' ') }
}

const yearOf = (s: string | null | undefined): string | null => /\b(1[5-9]\d\d|20\d\d)\b/.exec(s ?? '')?.[1] ?? null

/** "673-5" and "673--675" as 673–675: written out, so any style can shorten it its own way. */
export function fullPages(raw: string | null | undefined): string | null {
  const s = (raw ?? '').replace(/\s+/g, '').replace(/^pp?\.?/i, '')
  if (!s) return null
  const m = /^([A-Za-z]*)(\d+)(?:-+|–|—)([A-Za-z]*)(\d+)(.*)$/.exec(s)
  if (!m) return s.replace(/-+$/, '')
  const [, a, from, b, to, rest] = m
  const end = to.length < from.length ? from.slice(0, from.length - to.length) + to : to
  if (a + from === (b || a) + end) return a + from
  return `${a}${from}–${b || a}${end}${rest}`
}

/** A review, a methods paper or neither, from what the record says about itself. */
export function guessType(title: string, journal: string | null, says: string[] = []): PaperType {
  if (says.some((s) => /review/i.test(s) && !/peer/i.test(s))) return 'review'
  const j = journal ?? ''
  if (/^(annual review|trends in|current opinion|nature reviews)|\breviews?$/i.test(j)) return 'review'
  if (/\b(methods?|protocols?|biotechniques|bio-protocol|visualized experiments|jove)\b/i.test(j)) return 'methods'
  if (/\b(systematic|a|an? \w+) review\b|: review$/i.test(title)) return 'review'
  if (/\b(protocol for|step-by-step|a (new |novel |simple |rapid )*method (for|to)|methods? for)\b/i.test(title)) return 'methods'
  return 'paper'
}

const many = (m: Map<string, string[]>, ...keys: string[]) => keys.flatMap((k) => m.get(k) ?? [])
const one = (m: Map<string, string[]>, ...keys: string[]): string | null => many(m, ...keys).map((v) => v.trim()).find(Boolean) ?? null

function finish(m: PaperMeta, says: string[] = []): PaperMeta {
  const title = plainText(m.title).replace(/\.$/, '')
  return { ...m, title, abstract: m.abstract ? plainText(m.abstract) : null, authors: m.authors.filter((a) => a.family || a.given), keywords: parseKeywords(m.keywords.join(';')), type: guessType(title, m.journal, says) }
}

// ------------------------------------------------------------------ RIS

const RIS_FORMS: Record<string, PaperForm> = { JOUR: 'article', JFULL: 'article', MGZN: 'article', EJOU: 'article', ABST: 'article', INPR: 'article', CHAP: 'chapter', ECHAP: 'chapter', BOOK: 'book', EBOOK: 'book', THES: 'thesis', UNPB: 'preprint', PREPRINT: 'preprint' }

export function parseRis(text: string): PaperMeta[] {
  const out: PaperMeta[] = []
  let fields: Map<string, string[]> | null = null
  let last = ''
  const flush = () => {
    if (fields) out.push(risMeta(fields))
    fields = null
  }
  for (const line of text.split('\n')) {
    const m = /^\s*([A-Z][A-Z0-9])\s{1,2}-(?:\s(.*))?$/.exec(line)
    if (m) {
      const [, tag, value = ''] = m
      if (tag === 'TY') flush()
      if (tag === 'ER') {
        flush()
        continue
      }
      fields ??= new Map()
      fields.set(tag, [...(fields.get(tag) ?? []), value.trim()])
      last = tag
    } else if (fields && last && line.trim()) {
      const f: string[] = (fields as Map<string, string[]>).get(last) ?? []
      f[f.length - 1] = `${f.at(-1) ?? ''} ${line.trim()}`.trim()
    }
  }
  flush()
  return out.filter((m) => m.title || m.doi)
}

function risMeta(f: Map<string, string[]>): PaperMeta {
  const form = RIS_FORMS[one(f, 'TY')?.toUpperCase() ?? ''] ?? 'other'
  const from = one(f, 'SP')
  const to = one(f, 'EP')
  const doi = many(f, 'DO', 'M3', 'UR', 'L3').map(cleanDoi).find(Boolean) ?? null
  const url = many(f, 'UR').find((u) => /^https?:/i.test(u) && !/doi\.org/i.test(u)) ?? null
  return finish(
    {
      ...emptyMeta(),
      form,
      title: one(f, 'TI', 'T1', 'CT', ...(form === 'book' ? ['BT'] : [])) ?? '',
      authors: many(f, 'AU', 'A1').map(parseAuthor),
      year: yearOf(one(f, 'PY', 'Y1', 'DA')),
      journal: plainText(one(f, 'JF', 'T2', 'JO', 'BT', 'JA', 'J2')) || null,
      journal_abbrev: plainText(one(f, 'J2', 'JA', ...(f.has('JF') || f.has('T2') ? ['JO'] : []))) || null,
      volume: one(f, 'VL'),
      issue: one(f, 'IS'),
      pages: fullPages(from && to && !from.includes('-') ? `${from}-${to}` : (from ?? one(f, 'C7', 'AR'))),
      publisher: one(f, 'PB'),
      doi,
      pmid: many(f, 'AN', 'C2').map((x) => (/^\d{6,9}$/.test(x) ? x : null)).find(Boolean) ?? null,
      pmcid: many(f, 'C2', 'AN').map(cleanPmcid).find(Boolean) ?? null,
      url,
      abstract: one(f, 'AB', 'N2'),
      keywords: many(f, 'KW'),
    },
    many(f, 'M3', 'PT'),
  )
}

// ------------------------------------------------------------------ EndNote tagged (.enw)

export function parseEnw(text: string): PaperMeta[] {
  const out: PaperMeta[] = []
  for (const block of text.split(/\n(?=%0 )|\n\s*\n+(?=%)/)) {
    const f = new Map<string, string[]>()
    let last = ''
    for (const line of block.split('\n')) {
      const m = /^%(\S)\s?(.*)$/.exec(line)
      if (m) {
        last = m[1]
        f.set(last, [...(f.get(last) ?? []), m[2].trim()])
      } else if (last && line.trim()) {
        const v = f.get(last)!
        v[v.length - 1] += ` ${line.trim()}`
      }
    }
    if (!f.size) continue
    const kind = one(f, '0') ?? 'Journal Article'
    const form: PaperForm = /section|chapter/i.test(kind) ? 'chapter' : /book/i.test(kind) ? 'book' : /thesis/i.test(kind) ? 'thesis' : /journal/i.test(kind) ? 'article' : 'other'
    const meta = finish({
      ...emptyMeta(),
      form,
      title: one(f, 'T') ?? '',
      authors: many(f, 'A').map(parseAuthor),
      year: yearOf(one(f, 'D', '8')),
      journal: form === 'chapter' ? one(f, 'B', 'J') : one(f, 'J', 'B'),
      volume: one(f, 'V'),
      issue: one(f, 'N'),
      pages: fullPages(one(f, 'P')),
      publisher: one(f, 'I'),
      doi: many(f, 'R', 'U', 'M').map(cleanDoi).find(Boolean) ?? null,
      url: many(f, 'U').find((u) => /^https?:/i.test(u) && !/doi\.org/i.test(u)) ?? null,
      abstract: one(f, 'X'),
      keywords: many(f, 'K'),
    })
    if (meta.title || meta.doi) out.push(meta)
  }
  return out
}

// ------------------------------------------------------------------ PubMed (.nbib)

export function parseNbib(text: string): PaperMeta[] {
  const records: Map<string, string[]>[] = []
  let f: Map<string, string[]> | null = null
  let last = ''
  for (const line of text.split('\n')) {
    const m = /^([A-Z]{2,4}) *- ?(.*)$/.exec(line)
    if (m && m[1].length + (line.indexOf('-') - m[1].length) === 4) {
      const [, tag, value] = m
      if (tag === 'PMID' || !f) records.push((f = new Map()))
      f.set(tag, [...(f.get(tag) ?? []), value.trim()])
      last = tag
    } else if (f && last && /^\s{4,}\S/.test(line)) {
      const v = f.get(last)!
      v[v.length - 1] += ` ${line.trim()}`
    }
  }
  return records
    .map((r) => {
      const journal = plainText(one(r, 'JT', 'TA'))
      return finish(
        {
          ...emptyMeta(),
          form: many(r, 'PT').some((t) => /preprint/i.test(t)) ? 'preprint' : 'article',
          title: one(r, 'TI', 'BTI') ?? '',
          authors: [...many(r, r.has('FAU') ? 'FAU' : 'AU').map(parseAuthor), ...many(r, 'CN').map((n) => ({ family: n, given: '' }))],
          year: yearOf(one(r, 'DP', 'DEP')),
          // "Nature methods" and "PloS one", as the catalogue has them.
          journal: journal || null,
          journal_abbrev: one(r, 'TA'),
          volume: one(r, 'VI'),
          issue: one(r, 'IP'),
          pages: fullPages(one(r, 'PG') ?? many(r, 'LID', 'AID').map((x) => /^(\S+) \[pii\]$/.exec(x)?.[1]).find((x) => x && /^e?\d+$/.test(x))),
          doi: many(r, 'LID', 'AID').filter((x) => /\[doi\]/.test(x)).map(cleanDoi).find(Boolean) ?? null,
          pmid: one(r, 'PMID'),
          pmcid: cleanPmcid(one(r, 'PMC')),
          abstract: one(r, 'AB'),
          keywords: many(r, 'OT'),
        },
        many(r, 'PT'),
      )
    })
    .filter((m) => m.title || m.doi)
}

// ------------------------------------------------------------------ BibTeX

const ACCENTS: Record<string, string> = { '`': '\u0300', "'": '\u0301', '^': '\u0302', '~': '\u0303', '"': '\u0308', '=': '\u0304', '.': '\u0307', u: '\u0306', v: '\u030c', H: '\u030b', c: '\u0327', k: '\u0328', r: '\u030a' }
const LETTERS: Record<string, string> = { ss: 'ß', o: 'ø', O: 'Ø', ae: 'æ', AE: 'Æ', oe: 'œ', OE: 'Œ', aa: 'å', AA: 'Å', l: 'ł', L: 'Ł', i: 'i', j: 'j', alpha: 'α', beta: 'β', gamma: 'γ', delta: 'δ', Delta: 'Δ', mu: 'µ', kappa: 'κ', textmu: 'µ', textendash: '–', textemdash: '—', times: '×', textit: '', emph: '', textbf: '', textsuperscript: '', textsubscript: '', mathrm: '', it: '', em: '' }

/** LaTeX as it is meant to be read: accents joined to their letters, commands and braces gone. */
export function fromLatex(s: string): string {
  return s
    .replace(/\\([`'^~"=.])\s*(?:\{\s*\\?([A-Za-z])\s*\}|\\?([A-Za-z]))/g, (_, a: string, x?: string, y?: string) => (x ?? y ?? '') + ACCENTS[a])
    .replace(/\\([uvHckr])\s*\{\s*\\?([A-Za-z])\s*\}/g, (_, a: string, x: string) => x + ACCENTS[a])
    .replace(/\\([uvHckr])\s+([A-Za-z])/g, (_, a: string, x: string) => x + ACCENTS[a])
    .replace(/\\([A-Za-z]+)(?:\{\}|\s+)?/g, (all, name: string) => LETTERS[name] ?? (name in ACCENTS ? '' : all.slice(1)))
    .replace(/\\([&%$#_{}])/g, '$1')
    .replace(/---/g, '—')
    .replace(/--/g, '–')
    .replace(/~/g, ' ')
    .replace(/[{}$]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .normalize('NFC')
}

export function parseBibtex(text: string): PaperMeta[] {
  const strings = new Map<string, string>()
  const out: PaperMeta[] = []
  const start = /@(\w+)\s*([{(])/g
  let m: RegExpExecArray | null
  while ((m = start.exec(text))) {
    const kind = m[1].toLowerCase()
    const close = m[2] === '{' ? '}' : ')'
    if (kind === 'comment' || kind === 'preamble') continue
    let i = start.lastIndex
    if (kind !== 'string') {
      const comma = text.indexOf(',', i)
      if (comma < 0) break
      i = comma + 1
    }
    const fields = new Map<string, string>()
    // name = value, name = value } — a value being {…}, "…", a number or a @string, joined with #.
    for (;;) {
      while (i < text.length && /[\s,]/.test(text[i])) i++
      if (i >= text.length || text[i] === close) break
      const name = /^([\w:.+-]+)\s*=\s*/.exec(text.slice(i, i + 200))
      if (!name) break
      i += name[0].length
      let value = ''
      for (;;) {
        const read = bibValue(text, i, strings)
        value += read.value
        i = read.next
        while (i < text.length && /\s/.test(text[i])) i++
        if (text[i] !== '#') break
        i++
        while (i < text.length && /\s/.test(text[i])) i++
      }
      fields.set(name[1].toLowerCase(), value)
    }
    start.lastIndex = Math.max(i, start.lastIndex)
    if (kind === 'string') for (const [k, v] of fields) strings.set(k, v)
    else out.push(bibMeta(kind, fields))
  }
  return out.filter((b) => b.title || b.doi)
}

function bibValue(text: string, at: number, strings: Map<string, string>): { value: string; next: number } {
  const open = text[at]
  if (open === '{' || open === '"') {
    let depth = 0
    for (let i = at; i < text.length; i++) {
      const c = text[i]
      if (c === '\\') {
        i++
        continue
      }
      if (c === '{') depth++
      else if (c === '}') {
        depth--
        if (open === '{' && depth === 0) return { value: text.slice(at + 1, i), next: i + 1 }
      } else if (c === '"' && open === '"' && depth === 0 && i > at) return { value: text.slice(at + 1, i), next: i + 1 }
    }
    return { value: text.slice(at + 1), next: text.length }
  }
  const word = /^[^\s,#})]+/.exec(text.slice(at, at + 200))?.[0] ?? ''
  return { value: strings.get(word.toLowerCase()) ?? word, next: at + Math.max(1, word.length) }
}

/** Splits at " and ", but not inside braces: {Food and Drug Administration} is one author. */
function bibAuthors(raw: string): Author[] {
  const parts: string[] = []
  let depth = 0
  let from = 0
  for (let i = 0; i < raw.length; i++) {
    if (raw[i] === '{') depth++
    else if (raw[i] === '}') depth--
    else if (depth === 0 && /^\sand\s/i.test(raw.slice(i, i + 5))) {
      parts.push(raw.slice(from, i))
      from = i + 5
      i += 4
    }
  }
  parts.push(raw.slice(from))
  return parts
    .map((p) => p.trim())
    .filter((p) => p && !/^others$/i.test(p))
    .map((p) => (/^\{[^{}]+\}$/.test(p) ? { family: fromLatex(p), given: '' } : parseAuthor(fromLatex(p))))
}

function bibMeta(kind: string, f: Map<string, string>): PaperMeta {
  const get = (...keys: string[]) => keys.map((k) => fromLatex(f.get(k) ?? '')).find(Boolean) ?? null
  const form: PaperForm = kind === 'article' ? 'article' : /^(incollection|inbook)$/.test(kind) ? 'chapter' : /^(book|proceedings)$/.test(kind) ? 'book' : /thesis/.test(kind) ? 'thesis' : kind === 'unpublished' || /arxiv|biorxiv|medrxiv/i.test(`${f.get('journal') ?? ''} ${f.get('archiveprefix') ?? ''}`) ? 'preprint' : 'other'
  const raw = (...keys: string[]) => keys.map((k) => f.get(k)).find(Boolean) ?? null
  return finish({
    ...emptyMeta(),
    form,
    title: get('title') ?? '',
    authors: bibAuthors(f.get('author') ?? ''),
    year: yearOf(get('year', 'date')),
    journal: get('journal', 'journaltitle', 'booktitle'),
    journal_abbrev: get('shortjournal', 'journal-abbrev'),
    volume: get('volume'),
    issue: get('number', 'issue'),
    pages: fullPages(get('pages', 'article-number', 'eid')),
    publisher: get('publisher', 'school', 'institution'),
    doi: cleanDoi((raw('doi') ?? '').replace(/\\/g, '')) ?? cleanDoi(raw('url')),
    pmid: cleanPmid(raw('pmid')),
    pmcid: cleanPmcid(raw('pmcid', 'pmc')),
    url: /doi\.org/i.test(raw('url') ?? '') ? null : (raw('url')?.replace(/\\/g, '') ?? null),
    abstract: get('abstract'),
    keywords: parseKeywords(get('keywords') ?? ''),
  })
}

// ------------------------------------------------------------------ plain text

const NUMBERED = /^\s*(?:\[\d{1,3}\]|\(\d{1,3}\)|\d{1,3}[.)])\s+/

/**
 * Pasted text into references. A reference copied out of a PDF comes broken
 * over several lines, while a list of DOIs has one to a line, so: numbers at
 * the start of lines win; then an empty line between references; then each
 * line on its own if each could be one; and otherwise it is all one.
 */
export function splitReferences(text: string): string[] {
  const tidy = (s: string) => s.replace(/(\p{Ll})-\n\s*(\p{Ll})/gu, '$1$2').replace(/\s+/g, ' ').trim()
  const out: string[] = []
  for (const block of text.split(/\n\s*\n/)) {
    const lines = block.split('\n').filter((l) => l.trim())
    if (!lines.length) continue
    if (lines.filter((l) => NUMBERED.test(l)).length > 1) {
      let at: string[] = []
      for (const l of lines) {
        if (NUMBERED.test(l) && at.length) {
          out.push(tidy(at.join('\n')))
          at = []
        }
        at.push(l)
      }
      out.push(tidy(at.join('\n')))
    } else if (lines.length > 1 && lines.every(standsAlone)) out.push(...lines.map(tidy))
    else out.push(tidy(lines.join('\n')))
  }
  return out.map((s) => s.replace(NUMBERED, '').trim()).filter((s) => /[\p{L}\p{N}]{3}/u.test(s))
}

const standsAlone = (line: string) => {
  const q = queryOf(line)
  if (q.doi || q.pmid || q.pmcid) return true
  return line.trim().length > 40 && !!yearOf(line) && /^\s*(?:[-•*]\s*)?[\p{Lu}]/u.test(line)
}

/** The surest thing in a line of text to look a paper up by. */
export function queryOf(text: string): CitationQuery {
  const doi = cleanDoi(text)
  if (doi) return { text, doi }
  const pmcid = cleanPmcid(text)
  if (pmcid) return { text, pmcid }
  const pmid = /\bPMID:?\s*(\d{4,9})\b/i.exec(text)?.[1] ?? /pubmed(?:\.ncbi\.nlm\.nih\.gov|\/)\/?(\d{4,9})/i.exec(text)?.[1] ?? cleanPmid(text)
  if (pmid) return { text, pmid }
  return { text }
}

/**
 * What can be read out of a reference without looking it up: for when the
 * lookup is off or offline. Rough on purpose; you correct it by hand.
 */
export function guessFromText(text: string): PaperMeta {
  const q = queryOf(text)
  const s = text.replace(/https?:\S+|\bdoi:?\s*\S+|\bPMID:?\s*\d+|\bPMC\d+/gi, '').trim()
  const year = yearOf(s)
  const meta: PaperMeta = { ...emptyMeta(), year, doi: q.doi ?? null, pmid: q.pmid ?? null, pmcid: q.pmcid ?? null }
  // APA: Authors (Year). Title. Rest.   Others: Authors. Title. Rest.
  const apa = /^(.{3,400}?)\s*\((?:1[5-9]|20)\d\d[^)]*\)[.,]?\s*(.+?)[.?!]\s+(.+)$/.exec(s)
  const plain = /^(.{3,400}?[\p{L}])\.\s+(.{10,}?)[.?!]\s+(.+)$/u.exec(s)
  const [who, title, rest] = apa ? [apa[1], apa[2], apa[3]] : plain ? [plain[1], plain[2], plain[3]] : ['', s, '']
  const names = who.replace(/\bet al\.?/i, '').replace(/\s*(&|\band\b)\s*/g, ', ')
  const people = apa ? (names.match(/[^,]+,\s*(?:\p{Lu}\.[\s-]*)+/gu) ?? [names]) : names.split(',')
  meta.authors = people.map((p) => parseAuthor(p.replace(/^,\s*/, ''))).filter((a) => a.family)
  meta.title = title.trim() || q.doi || text.slice(0, 120)
  const where = /^([^\d;(]+?)[\s,.;]*(?:(?:1[5-9]|20)\d\d[;,\s]*)?(\d+)?\s*(?:\((\d+[^)]*)\))?\s*[:,]\s*([A-Za-z]?\d+(?:\s*[-–]\s*[A-Za-z]?\d+)?)/.exec(rest)
  if (where) Object.assign(meta, { journal: where[1].trim() || null, volume: where[2] ?? null, issue: where[3] ?? null, pages: fullPages(where[4]) })
  return meta
}

// ------------------------------------------------------------------ writing them out

/** "ariey2014molecular": the key other people's scripts expect, each one unique. */
function bibKeys(papers: Paper[]): string[] {
  const used = new Set<string>()
  return papers.map((p) => {
    const word = (s: string) => s.normalize('NFD').replace(/[^A-Za-z0-9]/g, '').toLowerCase()
    const first = p.title.split(/\s+/).map(word).find((w) => w.length > 3 && !/^(with|from|that|this|into)$/.test(w)) ?? ''
    const stem = `${word(p.authors[0]?.family ?? '')}${p.year ?? ''}${first}` || 'paper'
    let key = stem
    for (let n = 2; used.has(key); n++) key = `${stem}${n}`
    used.add(key)
    return key
  })
}

const latex = (s: string) => s.replace(/\\/g, '').replace(/([&%$#_{}])/g, '\\$1')

export function toBibtex(papers: Paper[]): string {
  const keys = bibKeys(papers)
  const KINDS: Record<PaperForm, string> = { article: 'article', preprint: 'article', chapter: 'incollection', book: 'book', thesis: 'phdthesis', other: 'misc' }
  return papers
    .map((p, i) => {
      const f: [string, string | null][] = [
        // A name in braces is a group's, and is not to be split into first and last.
        ['author', p.authors.map((a) => (a.given ? `${latex(a.family)}, ${latex(a.given)}` : `{${latex(a.family)}}`)).join(' and ') || null],
        ['title', `{${latex(p.title)}}`],
        [p.form === 'chapter' ? 'booktitle' : 'journal', p.journal && latex(p.journal)],
        ['year', p.year],
        ['volume', p.volume],
        ['number', p.issue],
        ['pages', p.pages && p.pages.replace(/–/g, '--')],
        [p.form === 'thesis' ? 'school' : 'publisher', p.publisher && latex(p.publisher)],
        ['doi', p.doi],
        ['pmid', p.pmid],
        ['pmcid', p.pmcid],
        ['url', p.url],
        ['keywords', p.keywords.map(latex).join(', ') || null],
        ['abstract', p.abstract && latex(p.abstract)],
      ]
      return `@${KINDS[p.form]}{${keys[i]},\n${f.filter(([, v]) => v).map(([k, v]) => `  ${k} = {${v}}`).join(',\n')}\n}\n`
    })
    .join('\n')
}

export function toRis(papers: Paper[]): string {
  const KINDS: Record<PaperForm, string> = { article: 'JOUR', preprint: 'UNPB', chapter: 'CHAP', book: 'BOOK', thesis: 'THES', other: 'GEN' }
  const line = (tag: string, v: string | null | undefined) => (v ? [`${tag}  - ${v.replace(/\s+/g, ' ')}`] : [])
  return papers
    .map((p) => {
      const [from, to] = (p.pages ?? '').split('–')
      return [
        `TY  - ${KINDS[p.form]}`,
        ...p.authors.flatMap((a) => line('AU', a.given ? `${a.family}, ${a.given}` : a.family)),
        ...line('TI', p.title),
        ...line('T2', p.journal),
        ...line('J2', p.journal_abbrev),
        ...line('PY', p.year),
        ...line('VL', p.volume),
        ...line('IS', p.issue),
        ...line('SP', from),
        ...line('EP', to),
        ...line('PB', p.publisher),
        ...line('DO', p.doi),
        ...line('AN', p.pmid),
        ...line('C2', p.pmcid),
        ...line('UR', p.url),
        ...p.keywords.flatMap((k) => line('KW', k)),
        ...line('AB', p.abstract),
        'ER  - ',
      ].join('\r\n')
    })
    .join('\r\n\r\n')
    .concat(papers.length ? '\r\n' : '')
}
