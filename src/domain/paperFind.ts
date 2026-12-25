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

// ------------------------------------------------------------------ where a citation leads (V2.36.0)

/** A piece of a page's words and where it stands, in fractions of the page. */
export interface PlacedWords {
  str: string
  x: number
  /** The top of the letters. */
  y: number
}

/** What a citation says: a number, a name, or a figure or table and which one. */
function readCitation(words: string): { number?: string; name?: string; caption?: RegExp } | null {
  const said = words.trim()
  const shown = /^(fig|table)[a-z]*\.?\s*(s?\d+)/i.exec(said)
  if (shown) return { caption: new RegExp(`^${shown[1]}[a-z]*\\.?\\s*${shown[2]}\\s*(.?)\\s*(.?)`, 'i') }
  if (/^(supplement|extended|fig|table|box|eq|section|appendix|scheme|movie|video|data)/i.test(said)) return null
  const number = /^[[(]?\s*(\d{1,4})(?!\d)/.exec(said)?.[1]
  if (number) return { number }
  const name = /\p{Lu}[\p{L}'’-]+/u.exec(said)?.[0]
  return name ? { name } : null
}
const entry = (number: string) => new RegExp(`^[[(]?${number}[.)\\]]`)

/**
 * The line a citation means, near where its link points. Publishers place
 * these loosely: PLOS aims about a sixth of a page above the reference, others
 * give a height without saying which column. A number is looked for as "14.",
 * a name as the start of a line. Null when nothing fits, or for a figure,
 * where the link rightly aims above the picture.
 */
export function citedLine(words: string, page: PlacedWords[], down: number): PlacedWords | null {
  const said = readCitation(words)
  if (!said || said.caption) return null
  const { number, name } = said
  const reach = number ? 0.3 : 0.06
  let best: PlacedWords | null = null
  for (const p of page) {
    const line = p.str.trimStart()
    if (number ? !entry(number).test(line) : !(line.startsWith(name!) && !/\p{L}/u.test(line.charAt(name!.length)))) continue
    if (Math.abs(p.y - down) <= reach && (!best || Math.abs(p.y - down) < Math.abs(best.y - down))) best = p
  }
  return best
}

/** The pieces of a page put together to lines, as they follow each other. */
function wholeLines(page: PlacedWords[]): PlacedWords[] {
  const lines: PlacedWords[] = []
  let end = 0
  for (const p of page) {
    const last = lines.at(-1)
    if (last && Math.abs(last.y - p.y) < 0.004 && p.x > end) last.str += ` ${p.str}`
    else lines.push({ ...p })
    end = p.x
  }
  return lines
}

/**
 * For a link whose target the publisher forgot to put in, which happens: the
 * caption a figure's or table's name leads to, or the reference with that
 * number, looked for from the end. Null when it cannot be told.
 */
export function citedAnywhere(words: string, pages: PlacedWords[][]): { page: number; line: PlacedWords; caption: boolean } | null {
  const said = readCitation(words)
  if (!said?.caption && !said?.number) return null
  // "Fig. 1. Growth" or "FIG 1 Growth" is a caption; "Fig. 1A)" and "Fig. 1 shows" are sentences that name it.
  const fits = (line: string) => {
    if (!said.caption) return entry(said.number!).test(line)
    const after = said.caption.exec(line)
    return !!after && (after[1] === '' || /[.:|]/.test(after[1]) || (/\p{Lu}/u.test(after[1]) && /\p{L}/u.test(after[2]) && /\d\s/.test(after[0])))
  }
  const order = pages.map((_, i) => i)
  for (const i of said.caption ? order : order.reverse()) {
    const line = wholeLines(pages[i]).find((p) => fits(p.str.trimStart()))
    if (line) return { page: i + 1, line, caption: !!said.caption }
  }
  return null
}
