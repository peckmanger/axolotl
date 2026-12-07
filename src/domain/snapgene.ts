// Reading a SnapGene .dna file.
//
// The format is binary and undocumented, but it is also simple: a file is a
// run of packets, each one a type byte, a big-endian 32-bit length, and that
// many bytes of payload. Only a few types matter here:
//
//   0x09  the cookie: the ASCII "SnapGene", then the sequence type
//   0x00  the sequence: one byte of flags (bit 0 set = circular), then bases
//   0x0A  the features, as XML
//   0x05  the primers, as XML
//   0x06  the notes, as XML (where the map's own label lives)
//
// The XML inside is read with a small tag reader rather than a parser, so
// this works the same in the app and in a test, and a tag it does not know
// is skipped instead of being fatal. Nothing here writes .dna files: an
// export goes out as GenBank, which SnapGene reads.

import { kindForKey, type ParsedSequence } from './genbank'
import { cleanSequence } from './enzymes'
import { kindColour, type Feature } from './plasmids'

const COOKIE = 'SnapGene'

interface Packet {
  type: number
  data: Uint8Array
}

const ascii = (data: Uint8Array): string => {
  let out = ''
  for (let i = 0; i < data.length; i++) out += String.fromCharCode(data[i])
  return out
}

/** The payload as text. SnapGene writes its XML as UTF-8. */
const text = (data: Uint8Array): string => {
  try {
    return new TextDecoder('utf-8').decode(data)
  } catch {
    return ascii(data)
  }
}

/** Every packet in the file, in order. Stops at the first length that does not fit. */
export function packets(bytes: Uint8Array): Packet[] {
  const out: Packet[] = []
  let at = 0
  while (at + 5 <= bytes.length) {
    const type = bytes[at]
    const size = (bytes[at + 1] << 24) | (bytes[at + 2] << 16) | (bytes[at + 3] << 8) | bytes[at + 4]
    if (size < 0 || at + 5 + size > bytes.length) break
    out.push({ type, data: bytes.subarray(at + 5, at + 5 + size) })
    at += 5 + size
  }
  return out
}

/** True when these bytes are a SnapGene file: the cookie packet comes first. */
export function isSnapGene(bytes: Uint8Array): boolean {
  if (bytes.length < 13 || bytes[0] !== 0x09) return false
  return ascii(bytes.subarray(5, 5 + COOKIE.length)) === COOKIE
}

// ------------------------------------------------------------------ the small XML reader

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", '#39': "'", '#34': '"' }

export function unescapeXml(s: string): string {
  return s.replace(/&(#x?[0-9a-fA-F]+|[a-zA-Z]+);/g, (whole, name: string) => {
    if (ENTITIES[name]) return ENTITIES[name]
    if (/^#x/i.test(name)) return String.fromCodePoint(parseInt(name.slice(2), 16))
    if (/^#/.test(name)) return String.fromCodePoint(Number(name.slice(1)))
    return whole
  })
}

/** The attributes of one opening tag, as written. */
export function attributes(tag: string): Record<string, string> {
  const out: Record<string, string> = {}
  for (const m of tag.matchAll(/([A-Za-z_][\w:.-]*)\s*=\s*"([^"]*)"/g)) out[m[1]] = unescapeXml(m[2])
  return out
}

/** Every `<name …>…</name>` or `<name …/>` element, as its opening tag and its inner text. */
export function elements(xml: string, name: string): { open: string; inner: string }[] {
  const re = new RegExp(`<${name}\\b([^>]*?)(/)?>`, 'g')
  const out: { open: string; inner: string }[] = []
  for (let m = re.exec(xml); m; m = re.exec(xml)) {
    const open = m[1] ?? ''
    if (m[2]) {
      out.push({ open, inner: '' })
      continue
    }
    const close = xml.indexOf(`</${name}>`, re.lastIndex)
    const inner = close < 0 ? xml.slice(re.lastIndex) : xml.slice(re.lastIndex, close)
    out.push({ open, inner })
    if (close >= 0) re.lastIndex = close + name.length + 3
  }
  return out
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

/** The text inside the first `<name>` element, with its entities resolved. */
export const tagText = (xml: string, name: string): string | null => {
  const first = elements(xml, name)[0]
  const value = first ? unescapeXml(textOf(first.inner)).trim() : ''
  return value || null
}

// ------------------------------------------------------------------ the parts of a file

export interface ParsedPrimer {
  name: string
  sequence: string
  note: string | null
}

/** SnapGene's qualifiers, as a GenBank reader would see them, so one mapping serves both. */
function qualifiers(inner: string): Record<string, string> {
  const out: Record<string, string> = {}
  for (const q of elements(inner, 'Q')) {
    const key = attributes(q.open).name
    if (!key) continue
    const v = elements(q.inner, 'V')[0]
    const value = v ? attributes(v.open).text ?? attributes(v.open).int ?? attributes(v.open).predef ?? '' : ''
    if (value) out[key] = value
  }
  return out
}

export function featuresFromXml(xml: string): Feature[] {
  const out: Feature[] = []
  for (const f of elements(xml, 'Feature')) {
    const a = attributes(f.open)
    const segments = elements(f.inner, 'Segment').map((s) => attributes(s.open))
    const ranges = segments
      .map((s) => /(\d+)\s*-\s*(\d+)/.exec(s.range ?? ''))
      .filter((m): m is RegExpExecArray => !!m)
      .map((m) => ({ start: Number(m[1]), end: Number(m[2]) }))
    if (!ranges.length) continue
    // A feature in several segments (an exon set, or one crossing the origin)
    // is kept as the span from the first segment's start to the last one's end,
    // which is how it is drawn on a map.
    const start = ranges[0].start
    const end = ranges[ranges.length - 1].end
    const quals = qualifiers(f.inner)
    const kind = kindForKey(a.type ?? 'misc_feature', { ...quals, label: a.name ?? '' })
    const colour = segments.map((s) => s.color).find((c) => /^#[0-9a-f]{6}$/i.test(c ?? ''))
    out.push({
      id: crypto.randomUUID(),
      name: (a.name || quals.label || quals.gene || quals.product || a.type || 'Feature').slice(0, 120),
      kind,
      start: Math.max(1, start),
      end: Math.max(1, end),
      strand: a.directionality === '2' ? -1 : 1,
      colour: colour ?? kindColour(kind),
      note: (quals.note ?? quals.product ?? null)?.slice(0, 500) ?? null,
      cds_id: null,
      aa: null,
    })
  }
  return out
}

export function primersFromXml(xml: string): ParsedPrimer[] {
  const out: ParsedPrimer[] = []
  for (const p of elements(xml, 'Primer')) {
    const a = attributes(p.open)
    const sequence = cleanSequence(a.sequence ?? '')
    if (!sequence) continue
    out.push({
      name: (a.name || 'Primer').slice(0, 120),
      sequence,
      note: (a.description || a.notes || '').slice(0, 500) || null,
    })
  }
  return out
}

export interface ParsedDna extends ParsedSequence {
  primers: ParsedPrimer[]
}

/**
 * Reads a .dna file. Null when the bytes are not one, so a caller can fall
 * back to reading the file as text (GenBank, ApE, FASTA).
 */
export function parseSnapGene(bytes: Uint8Array): ParsedDna | null {
  if (!isSnapGene(bytes)) return null
  let sequence = ''
  let circular = true
  let name: string | null = null
  let features: Feature[] = []
  let primers: ParsedPrimer[] = []
  for (const p of packets(bytes)) {
    switch (p.type) {
      case 0x00: {
        if (!p.data.length) break
        circular = (p.data[0] & 0x01) === 0x01
        sequence = cleanSequence(ascii(p.data.subarray(1)))
        break
      }
      case 0x0a:
        features = featuresFromXml(text(p.data))
        break
      case 0x05:
        primers = primersFromXml(text(p.data))
        break
      case 0x06: {
        const notes = text(p.data)
        name = tagText(notes, 'CustomMapLabel') ?? tagText(notes, 'Description') ?? null
        break
      }
      default:
        break
    }
  }
  return {
    name: name ? name.slice(0, 120) : null,
    length: sequence.length || null,
    circular,
    sequence,
    features,
    primers,
  }
}
