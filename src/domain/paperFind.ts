// Finding words in a PDF (V2.31.0). A PDF has no words, only pieces of text
// put at places on a page, so the pieces are strung together first and every
// match remembers which pieces it runs through.

export interface TextItem {
  str: string
  /** The line ends after this piece. */
  hasEOL: boolean
}

export interface PageWords {
  /** Lower case, no accents, single spaces, words broken over two lines joined. */
  text: string
  /** For each character of `text`: the piece it came from and its place in it. */
  at: [item: number, offset: number][]
}

/** One match: the stretch of each piece it covers. */
export type FindHit = { item: number; from: number; to: number }[]

const foldChar = (c: string) => c.normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase()

export function pageWords(items: TextItem[]): PageWords {
  let text = ''
  const at: PageWords['at'] = []
  const add = (s: string, item: number, offset: number) => {
    for (const c of s) {
      if (/\s/.test(c)) {
        if (!text || text.endsWith(' ')) continue
        text += ' '
      } else text += c
      at.push([item, offset])
    }
  }
  items.forEach((it, i) => {
    for (let o = 0; o < it.str.length; o++) add(foldChar(it.str[o]), i, o)
    if (!it.hasEOL) return
    const next = items.slice(i + 1).find((n) => n.str.trim())
    if (/\p{L}-$/u.test(text) && next && /^\s*\p{Ll}/u.test(next.str)) {
      text = text.slice(0, -1)
      at.pop()
    } else add(' ', i, it.str.length)
  })
  return { text, at }
}

export const foldQuery = (q: string) => [...q].map(foldChar).join('').replace(/\s+/g, ' ').trim()

export function findIn(page: PageWords, query: string): FindHit[] {
  const q = foldQuery(query)
  if (!q) return []
  const out: FindHit[] = []
  for (let i = page.text.indexOf(q); i >= 0; i = page.text.indexOf(q, i + q.length)) {
    const hit: FindHit = []
    for (const [item, offset] of page.at.slice(i, i + q.length)) {
      const last = hit.at(-1)
      if (last?.item === item) last.to = offset + 1
      else hit.push({ item, from: offset, to: offset + 1 })
    }
    out.push(hit)
  }
  return out
}

/** Selected text as one would quote it: lines joined, words broken over two lines made whole. */
export const asQuote = (s: string) =>
  s
    .replace(/(\p{L})-\s*\n\s*(?=\p{Ll})/gu, '$1')
    .replace(/\s+/g, ' ')
    .trim()
