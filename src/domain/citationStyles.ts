import { CITATION_STYLES, type Author, type CitationStyle, type PaperMeta } from './papers'

// The four citation styles (V2.31.0), written out here rather than run by a
// citation engine: the usual one's licence does not fit this app, and four
// styles are a page of rules.
//
//   APA 7th     Publication Manual, 7th ed., sections 9.8, 9.25 and 10.1
//   Vancouver   ICMJE / NLM "Citing Medicine", six authors and then et al.
//   Nature      Nature's own guide: more than five authors is first et al.
//   Cell        Cell Press's: ten authors and then et al.

/** A run of text in one face. Copied as rich text and as plain text. */
export interface Span {
  t: string
  i?: true
  b?: true
}

export const spansText = (s: Span[]) => s.map((x) => x.t).join('')
const escape = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
export const spansHtml = (s: Span[]) => s.map((x) => (x.i ? `<i>${escape(x.t)}</i>` : x.b ? `<b>${escape(x.t)}</b>` : escape(x.t))).join('')
export const styleLabel = (s: CitationStyle) => CITATION_STYLES.find((x) => x.id === s)!.label

/** "Marie-Louise A" → ["M-L", "A"]: one entry per given name. */
function initials(given: string): string[] {
  return given
    .replace(/\./g, ' ')
    .split(/\s+/)
    .filter(Boolean)
    .flatMap((n) => {
      // "WH" typed as initials already.
      if (/^\p{Lu}{2,4}$/u.test(n)) return [...n]
      return [n.split('-').filter(Boolean).map((x) => [...x][0].toUpperCase()).join('-')]
    })
}
const dotted = (a: Author, gap: string) => initials(a.given).map((n) => n.split('-').map((x) => `${x}.`).join('-')).join(gap)
const bare = (a: Author) => initials(a.given).join('').replace(/-/g, '')

const end = (s: string) => (/[.?!]$/.test(s) ? s : `${s}.`)
const doiUrl = (doi: string) => `https://doi.org/${doi}`

/** 673–675 as 673-5, the way Vancouver shortens it. */
function shortPages(pages: string): string {
  const m = /^(\D*)(\d+)–(\D*)(\d+)(.*)$/.exec(pages)
  if (!m || m[1] !== m[3] || m[2].length !== m[4].length) return pages.replace('–', '-')
  let i = 0
  while (i < m[2].length - 1 && m[2][i] === m[4][i]) i++
  return `${m[1]}${m[2]}-${m[4].slice(i)}${m[5]}`
}

const abbrev = (p: PaperMeta) => p.journal_abbrev || p.journal || ''

export function cite(p: PaperMeta, style: CitationStyle): Span[] {
  const spans = { apa, vancouver, nature, cell }[style](p)
  // No gaps where something was missing, and one full stop at a join.
  return spans.filter((s) => s.t)
}

function apa(p: PaperMeta): Span[] {
  const names = p.authors.map((a) => [a.family, dotted(a, ' ')].filter(Boolean).join(', '))
  const who =
    names.length > 20 ? `${names.slice(0, 19).join(', ')}, … ${names.at(-1)}` : names.length > 1 ? `${names.slice(0, -1).join(', ')}, & ${names.at(-1)}` : (names[0] ?? '')
  const when = `(${p.year ?? 'n.d.'}). `
  const out: Span[] = [{ t: who ? `${end(who)} ${when}` : '' }]
  // Without an author the title moves to the front.
  const title: Span[] = p.form === 'article' || p.form === 'chapter' || p.form === 'preprint' ? [{ t: `${end(p.title)} ` }] : [{ t: p.title, i: true }, { t: /[.?!]$/.test(p.title) ? ' ' : '. ' }]
  if (who) out.push(...title)
  else out.push(...title, { t: when })
  if (p.form === 'chapter') {
    if (p.journal) out.push({ t: 'In ' }, { t: p.journal, i: true }, { t: p.pages ? ` (${p.pages.includes('–') ? 'pp.' : 'p.'} ${p.pages}). ` : '. ' })
    if (p.publisher) out.push({ t: `${end(p.publisher)} ` })
  } else if (p.form === 'article' || p.form === 'preprint' || p.journal) {
    if (p.journal) {
      out.push({ t: p.journal, i: true })
      if (p.volume) out.push({ t: ', ' }, { t: p.volume, i: true })
      if (p.issue) out.push({ t: `${p.volume ? '' : ', '}(${p.issue})` })
      // An article number is named as one: "Article e0235798".
      if (p.pages) out.push({ t: `, ${/^e\d/i.test(p.pages) && !p.pages.includes('–') ? 'Article ' : ''}${p.pages}` })
      out.push({ t: '. ' })
    }
  } else if (p.publisher) out.push({ t: `${end(p.publisher)} ` })
  out.push({ t: p.doi ? doiUrl(p.doi) : (p.url ?? '') })
  return tidyEnd(out)
}

function vancouver(p: PaperMeta): Span[] {
  const names = p.authors.map((a) => [a.family, bare(a)].filter(Boolean).join(' '))
  const who = names.length > 6 ? `${names.slice(0, 6).join(', ')}, et al.` : names.length ? `${names.join(', ')}.` : ''
  const j = (p.journal_abbrev ? p.journal_abbrev.replace(/\./g, '') : (p.journal ?? '')).trim()
  let where = ''
  if (p.form === 'book' || p.form === 'thesis') where = [p.publisher, p.year].filter(Boolean).join('; ')
  else {
    const at = `${p.volume ?? ''}${p.issue ? `(${p.issue})` : ''}${p.pages ? `:${shortPages(p.pages)}` : ''}`
    where = `${p.form === 'chapter' && j ? 'In: ' : ''}${[j && end(j), [p.year, at].filter(Boolean).join(';')].filter(Boolean).join(' ')}`
  }
  return tidyEnd([{ t: who ? `${who} ` : '' }, { t: `${end(p.title)} ` }, { t: where ? `${end(where)} ` : '' }, { t: p.doi ? `doi: ${p.doi}` : (p.url ?? '') }], !!p.doi)
}

function nature(p: PaperMeta): Span[] {
  const names = p.authors.map((a) => [a.family, dotted(a, ' ')].filter(Boolean).join(', '))
  const out: Span[] = []
  if (names.length > 5) out.push({ t: `${names[0]} ` }, { t: 'et al.', i: true }, { t: ' ' })
  else if (names.length) out.push({ t: `${end(names.length > 1 ? `${names.slice(0, -1).join(', ')} & ${names.at(-1)}` : names[0])} ` })
  const year = p.year ? `(${p.year})` : ''
  if (p.form === 'book' || p.form === 'thesis') return tidyEnd([...out, { t: p.title, i: true }, { t: ` ${[p.publisher && `(${[p.publisher, p.year].filter(Boolean).join(', ')})`].filter(Boolean).join('') || year}` }], true)
  out.push({ t: `${end(p.title)} ` })
  if (p.form === 'chapter' && p.journal) out.push({ t: 'in ' })
  out.push({ t: abbrev(p), i: true }, { t: abbrev(p) && (p.volume || p.pages || year) ? ' ' : '' })
  if (p.volume) out.push({ t: p.volume, b: true }, { t: p.pages ? ', ' : ' ' })
  if (p.pages) out.push({ t: `${p.pages} ` })
  // Nature leaves the DOI out of a paper with a place in a volume.
  if (!p.volume && p.doi) return tidyEnd([...out, { t: `${doiUrl(p.doi)} ${year}` }], true)
  return tidyEnd([...out, { t: year }], true)
}

function cell(p: PaperMeta): Span[] {
  const names = p.authors.map((a) => [a.family, dotted(a, '')].filter(Boolean).join(', '))
  const who =
    names.length > 10 ? `${names.slice(0, 10).join(', ')}, et al.` : names.length > 2 ? `${names.slice(0, -1).join(', ')}, and ${names.at(-1)}` : names.join(', and ')
  const out: Span[] = [{ t: who ? `${who} ` : '' }, { t: `(${p.year ?? 'n.d.'}). ` }]
  if (p.form === 'book' || p.form === 'thesis') out.push({ t: p.title, i: true }, { t: p.publisher ? ` (${p.publisher}). ` : '. ' })
  else {
    out.push({ t: `${end(p.title)} ` })
    if (p.form === 'chapter' && p.journal) out.push({ t: 'In ' })
    const j = abbrev(p)
    if (j) {
      out.push({ t: j, i: true })
      if (p.volume) out.push({ t: ' ' }, { t: p.volume, i: true })
      out.push({ t: p.pages ? `, ${p.pages}. ` : j.endsWith('.') && !p.volume ? ' ' : '. ' })
    }
  }
  out.push({ t: p.doi ? `${doiUrl(p.doi)}.` : (p.url ?? '') })
  return tidyEnd(out)
}

/** Trims the space the last missing part left behind, and closes with a full stop where the style does. */
function tidyEnd(spans: Span[], stop = false): Span[] {
  const out = spans.filter((s) => s.t)
  while (out.length && !out.at(-1)!.t.trim()) out.pop()
  const last = out.at(-1)
  if (!last) return out
  out[out.length - 1] = { ...last, t: last.t.trimEnd() }
  if (stop && !/[.?!]$/.test(last.t.trimEnd())) out.push({ t: '.' })
  return out
}

/** In the running text: (Ariey et al., 2014). The same in every style, since a quote on its own has no numbered list. */
export function inText(p: PaperMeta): string {
  const who = p.authors.map((a) => a.family || a.given)
  const names = who.length > 2 ? `${who[0]} et al.` : who.length === 2 ? `${who[0]} & ${who[1]}` : who[0] || p.title.split(/\s+/).slice(0, 4).join(' ')
  return `(${names}, ${p.year ?? 'n.d.'})`
}
