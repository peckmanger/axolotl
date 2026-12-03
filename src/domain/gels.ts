// Gels and blots as data: which lane holds what, and which ladder runs
// beside it. The same shape is used by the "Gel / blot loading" module in a
// protocol and by the gel block in an experiment's results, so a loading plan
// can be copied straight into the write-up.

import { BUILTIN_LADDERS, type LadderKind } from './ladders'

export type GelKind = 'agarose' | 'western'

export interface GelLane {
  id: string
  /** What is loaded. Empty = an empty lane. */
  sample: string
  /** How much (e.g. "5 µL", "20 µg"). */
  amount?: string
  /** The size you expect to see ("1.2 kb", "55 kDa"), drawn as a dashed band. */
  expected?: string
  note?: string
  /** This lane holds the ladder instead of a sample. */
  ladder?: boolean
}

export interface GelData {
  kind: GelKind
  title?: string
  /** Agarose % or the SDS-PAGE gel %, as written. */
  percent?: string
  ladderId?: string
  lanes: GelLane[]
  /** Western blots: what is being detected. */
  primary?: string
  secondary?: string
  /** The gel photo or blot scan among the experiment's attachments. */
  attachmentId?: string
  note?: string
}

export const GEL_KINDS: { id: GelKind; label: string; ladderKind: LadderKind }[] = [
  { id: 'agarose', label: 'Agarose gel', ladderKind: 'dna' },
  { id: 'western', label: 'Western blot', ladderKind: 'protein' },
]

export const ladderKindOf = (kind: GelKind): LadderKind => (kind === 'western' ? 'protein' : 'dna')

const newId = () => crypto.randomUUID()

export const newLane = (sample = '', ladder = false): GelLane => ({ id: newId(), sample, ...(ladder ? { ladder: true } : {}) })

/** A fresh gel: ladder in lane 1 and seven empty lanes. */
export function newGel(kind: GelKind, lanes = 8): GelData {
  const ladder = BUILTIN_LADDERS.find((l) => l.kind === ladderKindOf(kind))!
  return {
    kind,
    percent: kind === 'western' ? '10 %' : '1 %',
    ladderId: ladder.id,
    lanes: [newLane('Ladder', true), ...Array.from({ length: Math.max(0, lanes - 1) }, () => newLane())],
  }
}

/** Reads gel data from storage or a pasted block, filling what is missing. */
export function readGel(raw: unknown): GelData {
  const g = (raw && typeof raw === 'object' ? raw : {}) as Partial<GelData>
  const kind: GelKind = g.kind === 'western' ? 'western' : 'agarose'
  const lanes = Array.isArray(g.lanes)
    ? g.lanes
        .filter((l): l is GelLane => !!l && typeof l === 'object')
        .map((l) => ({ ...l, id: typeof l.id === 'string' ? l.id : newId(), sample: typeof l.sample === 'string' ? l.sample : '' }))
    : []
  return { ...g, kind, lanes }
}

/** Parses the JSON kept in a ```gel block; anything unreadable becomes an empty gel. */
export function parseGelBlock(text: string): GelData {
  try {
    return readGel(JSON.parse(text))
  } catch {
    return readGel({})
  }
}

export const gelBlockText = (g: GelData) => JSON.stringify(g)

/** Puts a sample in a lane (as drag-and-drop does). */
export function loadLane(g: GelData, laneId: string, sample: string): GelData {
  return { ...g, lanes: g.lanes.map((l) => (l.id === laneId ? { ...l, sample, ladder: false } : l)) }
}

/** Moves a lane to before position `to` (to may equal the number of lanes). */
export function moveLane(g: GelData, from: number, to: number): GelData {
  const lanes = g.lanes.slice()
  if (from < 0 || from >= lanes.length) return g
  const [lane] = lanes.splice(from, 1)
  lanes.splice(Math.max(0, Math.min(to > from ? to - 1 : to, lanes.length)), 0, lane)
  return { ...g, lanes }
}

/** Grows or shrinks to `n` lanes, keeping what is loaded in the first ones. */
export function setLaneCount(g: GelData, n: number): GelData {
  const count = Math.max(1, Math.min(30, Math.floor(n)))
  const lanes = g.lanes.slice(0, count)
  while (lanes.length < count) lanes.push(newLane())
  return { ...g, lanes }
}

/** The lanes as table rows, for exports and plain text. */
export function laneRows(g: GelData, ladderName: string | undefined): string[][] {
  return g.lanes.map((l, i) => [String(i + 1), l.ladder ? `Ladder${ladderName ? ` (${ladderName})` : ''}` : l.sample || '—', l.amount ?? '', l.expected ?? '', l.note ?? ''])
}

export const LANE_COLUMNS = ['Lane', 'Loaded', 'Amount', 'Expected', 'Note']
