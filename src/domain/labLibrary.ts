import type { LocalRecord } from '../storage/cache'

// The lab library (V2.32.0): what can go in it, and spotting that somebody
// has already put the same thing there.

/** What a person shares. What hangs off an item (lots, versions, counts) goes with it. */
export const SHARE_KINDS = [
  { kind: 'protocol_versions', label: 'Protocols', one: 'protocol' },
  { kind: 'recipes', label: 'Recipes', one: 'recipe' },
  { kind: 'reagents', label: 'Reagents and their lots', one: 'reagent' },
  { kind: 'plasmids', label: 'Plasmids', one: 'plasmid' },
  { kind: 'primers', label: 'Primers', one: 'primer' },
  { kind: 'culture_lines', label: 'Cultures and their counts', one: 'culture' },
  { kind: 'instruments', label: 'Instruments', one: 'instrument' },
] as const
export type ShareKind = (typeof SHARE_KINDS)[number]['kind']

const plain = (v: unknown) => (typeof v === 'string' ? v.toLowerCase().replace(/[^a-z0-9]/g, '') : '')

/** The same circle can be written from any base, so a circular sequence is compared at its smallest rotation. */
function smallestRotation(s: string): string {
  const n = s.length
  let i = 0
  let j = 1
  let k = 0
  while (i < n && j < n && k < n) {
    const a = s[(i + k) % n]
    const b = s[(j + k) % n]
    if (a === b) k++
    else {
      if (a > b) i += k + 1
      else j += k + 1
      if (i === j) j++
      k = 0
    }
  }
  const from = Math.min(i, j)
  return s.slice(from) + s.slice(0, from)
}

const OTHER: Record<string, string> = { a: 't', t: 'a', g: 'c', c: 'g', r: 'y', y: 'r', k: 'm', m: 'k', b: 'v', v: 'b', d: 'h', h: 'd' }
const otherStrand = (s: string) => [...s].reverse().map((c) => OTHER[c] ?? c).join('')

/** What makes two entries the same thing, or null when that cannot be told. */
export function sameThingKey(kind: ShareKind, d: Record<string, unknown>): string | null {
  if (kind === 'plasmids') {
    const s = plain(d.sequence)
    if (!s) return null
    if (d.circular === false) return `linear:${[s, otherStrand(s)].sort()[0]}`
    return `circular:${[smallestRotation(s), smallestRotation(otherStrand(s))].sort()[0]}`
  }
  if (kind === 'primers') return plain(d.sequence) || null
  if (kind === 'reagents') return plain(d.catalogue_no) ? `${plain(d.supplier)}:${plain(d.catalogue_no)}` : null
  return null
}

/** An entry that is the same thing as this one, among the lab library's other entries. */
export function twinOf(kind: ShareKind, rec: LocalRecord, all: LocalRecord[]): LocalRecord | undefined {
  const key = sameThingKey(kind, rec.data)
  if (!key) return undefined
  return all.find((r) => r.id !== rec.id && r.lab && !r.deleted && !r.data.archived_at && sameThingKey(kind, r.data) === key)
}
