// Taking markup out of text that came from a file.
//
// Sequence files are full of little scraps of markup: XML entities, and
// SnapGene's habit of writing a feature's name as a whole HTML document
// (`<html><body>promoter for T7 RNA polymerase</body></html>`). None of that
// belongs on a map, so it is taken out here, once, for every parser.

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' }

export function unescapeXml(s: string): string {
  return s.replace(/&(#x?[0-9a-fA-F]+|[a-zA-Z]+);/g, (whole, name: string) => {
    if (ENTITIES[name]) return ENTITIES[name]
    if (/^#x/i.test(name)) return String.fromCodePoint(parseInt(name.slice(2), 16))
    if (/^#/.test(name)) return String.fromCodePoint(Number(name.slice(1)))
    return whole
  })
}

/**
 * The text of a fragment, with the markup taken out. Written as a scan rather
 * than a replace: one pass of a regex over `<<b>script>` leaves `<script`
 * behind, which is the kind of half-cleaned string that goes on to bite
 * whoever renders it.
 */
export function textOf(fragment: string): string {
  let out = ''
  let inside = 0
  for (const ch of fragment) {
    if (ch === '<') inside++
    else if (ch === '>') inside = Math.max(0, inside - 1)
    else if (!inside) out += ch
  }
  return out
}

/**
 * A name or a note as it should be shown: no tags, no entities, no runs of
 * whitespace. Pass `escaped` for text that still carries entities, such as
 * the body of an element; an attribute value has already been unescaped by
 * the reader that pulled it out.
 */
export const plainText = (value: string, escaped = false): string => textOf(escaped ? unescapeXml(value) : value).replace(/\s+/g, ' ').trim()
