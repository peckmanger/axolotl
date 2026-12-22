// Personal storage (V2.13.0): your own freezers, the boxes in them, and the
// samples in the boxes.
//
//   * A storage unit is a freezer, a fridge or a nitrogen tank, named with
//     the lab's own number ("F3", "Fridge 2") and a type.
//   * A box sits in one unit and has a grid: 9 × 9 is the usual cryobox.
//   * A sample sits in one position of one box. Its number is permanent and
//     never reused, even after the sample is gone, so S-0248 means one tube
//     for ever; your own label sits beside it.

export type UnitKind = 'freezer_minus80' | 'freezer_minus150' | 'freezer_minus20' | 'fridge' | 'nitrogen' | 'room'

export const UNIT_KINDS: { id: UnitKind; label: string; short: string }[] = [
  { id: 'freezer_minus80', label: '−80 °C freezer', short: '−80' },
  { id: 'freezer_minus150', label: '−150 °C freezer', short: '−150' },
  { id: 'freezer_minus20', label: '−20 °C freezer', short: '−20' },
  { id: 'nitrogen', label: 'Liquid nitrogen', short: 'LN₂' },
  { id: 'fridge', label: 'Fridge (4 °C)', short: '4 °C' },
  { id: 'room', label: 'Room temperature', short: 'RT' },
]

export type SampleKind = 'dna' | 'rna' | 'plasmid' | 'protein' | 'cells' | 'parasite' | 'bacteria' | 'other'

export const SAMPLE_KINDS: { id: SampleKind; label: string }[] = [
  { id: 'dna', label: 'DNA' },
  { id: 'rna', label: 'RNA' },
  { id: 'plasmid', label: 'Plasmid' },
  { id: 'protein', label: 'Protein' },
  { id: 'cells', label: 'Cells' },
  { id: 'parasite', label: 'Parasite' },
  { id: 'bacteria', label: 'Bacteria' },
  { id: 'other', label: 'Other' },
]

/** The colour a sample's dot gets in a box. Defined in app.css for both themes. */
export const kindColour = (kind: SampleKind) => `var(--s-${kind})`

export interface StorageUnit {
  id: string
  /** The lab's own name for it: F3, Fridge 2. */
  name: string
  kind: UnitKind
  /** Which room or corridor it stands in. */
  location: string | null
  notes: string | null
  deleted_at?: string | null
}

export interface SampleBox {
  id: string
  unit_id: string
  name: string
  rows: number
  cols: number
  /** Which shelf, rack or drawer the box is in. */
  place: string | null
  notes: string | null
  deleted_at?: string | null
}

export interface Sample {
  id: string
  /** Permanent, never reused. Shown as S-0248. */
  number: number
  /** Your own label for it, if you keep one. */
  own_ref: string | null
  name: string
  kind: SampleKind
  box_id: string | null
  /** A1 … H12, or null while the sample has no place yet. */
  position: string | null
  stored_on: string | null
  owner_name: string | null
  project_id: string | null
  experiment_ref: string | null
  notes: string | null
  // Where it came from (V2.14.0): the run that made it, the step inside that
  // run, and what the protocol called it there ("Tube 3").
  from_run: string | null
  from_step: string | null
  made_as: string | null
  // What it measured (V2.15.0).
  plasmid_id: string | null
  conc_ng_ul: number | null
  a260_280: number | null
  measured_on: string | null
  // Where it sits in a family (V2.16.0).
  parent_id: string | null
  thaw_count: number
  access_note: string | null
  deleted_at?: string | null
}

export const MAX_ROWS = 20
export const MAX_COLS = 25
export const DEFAULT_BOX = { rows: 9, cols: 9 }

const str = (v: unknown) => (typeof v === 'string' && v.trim() ? v : null)
const day = (v: unknown) => str(v)?.slice(0, 10) ?? null
/** A number from the database, which hands back numerics as strings. */
const num = (v: unknown) => {
  if (v === null || v === undefined || v === '') return null
  const n = Number(v)
  return Number.isFinite(n) ? n : null
}
const clampInt = (v: unknown, lo: number, hi: number, fallback: number) => {
  const n = Number(v)
  return Number.isFinite(n) ? Math.min(Math.max(Math.round(n), lo), hi) : fallback
}

// ------------------------------------------------------------- numbering

/** S-0248. Four digits until there are more than 9999 samples. */
export const showSampleNumber = (n: number) => `S-${String(Math.max(0, Math.round(n))).padStart(4, '0')}`

/**
 * The next sample number. Deleted samples count too: a number stands for one
 * tube for ever, so nothing is ever handed out twice.
 */
export const nextSampleNumber = (samples: Pick<Sample, 'number'>[]) => samples.reduce((top, s) => Math.max(top, s.number), 0) + 1

// -------------------------------------------------------------- positions

const LETTERS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'

/** Row 0, column 0 is A1. */
export const positionAt = (row: number, col: number) => `${LETTERS[row] ?? '?'}${col + 1}`

/** A1 → { row: 0, col: 0 }. Anything else is null. */
export function parsePosition(pos: string | null | undefined): { row: number; col: number } | null {
  const m = /^([A-Z])(\d{1,2})$/.exec((pos ?? '').trim().toUpperCase())
  if (!m) return null
  const row = LETTERS.indexOf(m[1])
  const col = Number(m[2]) - 1
  return row < 0 || col < 0 ? null : { row, col }
}

/** Every position of a box, reading order, with whatever sits in it. */
export function boxGrid(box: SampleBox, samples: Sample[]): { position: string; row: number; col: number; sample?: Sample }[] {
  const byPos = new Map(samples.filter((s) => s.box_id === box.id && !s.deleted_at && s.position).map((s) => [s.position!.toUpperCase(), s]))
  const out: { position: string; row: number; col: number; sample?: Sample }[] = []
  for (let row = 0; row < box.rows; row++) {
    for (let col = 0; col < box.cols; col++) {
      const position = positionAt(row, col)
      out.push({ position, row, col, sample: byPos.get(position) })
    }
  }
  return out
}

/** How full a box is. */
export function boxFill(box: SampleBox, samples: Sample[]): { used: number; size: number } {
  const size = box.rows * box.cols
  const used = samples.filter((s) => s.box_id === box.id && !s.deleted_at && parsePosition(s.position)).length
  return { used: Math.min(used, size), size }
}

/** The first free position in a box, reading order, or null when it is full. */
export function firstFreePosition(box: SampleBox, samples: Sample[]): string | null {
  return boxGrid(box, samples).find((c) => !c.sample)?.position ?? null
}

/** Is this position inside the box, and is anything already there? */
export function positionProblem(box: SampleBox, samples: Sample[], position: string, exceptId?: string): string | null {
  const at = parsePosition(position)
  if (!at) return 'A position looks like A1.'
  if (at.row >= box.rows || at.col >= box.cols) return `This box is ${box.rows} × ${box.cols}, so the last position is ${positionAt(box.rows - 1, box.cols - 1)}.`
  const taken = samples.find((s) => s.box_id === box.id && !s.deleted_at && s.id !== exceptId && (s.position ?? '').toUpperCase() === position.toUpperCase())
  return taken ? `${showSampleNumber(taken.number)} ${taken.name} is already in ${position.toUpperCase()}.` : null
}

// ----------------------------------------------------------------- rows

export function toUnit(d: Record<string, unknown>): StorageUnit {
  return {
    id: String(d.id),
    name: String(d.name ?? ''),
    kind: UNIT_KINDS.some((k) => k.id === d.kind) ? (d.kind as UnitKind) : 'freezer_minus80',
    location: str(d.location),
    notes: str(d.notes),
    deleted_at: str(d.deleted_at),
  }
}

export const unitRow = (u: StorageUnit) => ({ ...u, deleted_at: u.deleted_at ?? null })

export function toBox(d: Record<string, unknown>): SampleBox {
  return {
    id: String(d.id),
    unit_id: String(d.unit_id ?? ''),
    name: String(d.name ?? ''),
    rows: clampInt(d.rows, 1, MAX_ROWS, DEFAULT_BOX.rows),
    cols: clampInt(d.cols, 1, MAX_COLS, DEFAULT_BOX.cols),
    place: str(d.place),
    notes: str(d.notes),
    deleted_at: str(d.deleted_at),
  }
}

export const boxRow = (b: SampleBox) => ({ ...b, deleted_at: b.deleted_at ?? null })

export function toSample(d: Record<string, unknown>): Sample {
  return {
    id: String(d.id),
    number: clampInt(d.number, 1, 1_000_000, 1),
    own_ref: str(d.own_ref),
    name: String(d.name ?? ''),
    kind: SAMPLE_KINDS.some((k) => k.id === d.kind) ? (d.kind as SampleKind) : 'other',
    box_id: str(d.box_id),
    position: str(d.position)?.toUpperCase() ?? null,
    stored_on: day(d.stored_on),
    owner_name: str(d.owner_name),
    project_id: str(d.project_id),
    experiment_ref: str(d.experiment_ref),
    notes: str(d.notes),
    from_run: str(d.from_run),
    from_step: str(d.from_step),
    made_as: str(d.made_as),
    plasmid_id: str(d.plasmid_id),
    conc_ng_ul: num(d.conc_ng_ul),
    a260_280: num(d.a260_280),
    measured_on: day(d.measured_on),
    parent_id: str(d.parent_id),
    thaw_count: clampInt(d.thaw_count, 0, 10_000, 0),
    access_note: str(d.access_note),
    deleted_at: str(d.deleted_at),
  }
}

export const sampleRow = (s: Sample) => ({ ...s, position: s.position?.toUpperCase() ?? null, deleted_at: s.deleted_at ?? null })

export function newUnit(name: string, fields: Partial<StorageUnit> = {}): StorageUnit {
  return { id: crypto.randomUUID(), name: name.trim(), kind: 'freezer_minus80', location: null, notes: null, ...fields }
}

export function newBox(unit: StorageUnit, name: string, fields: Partial<SampleBox> = {}): SampleBox {
  return { id: crypto.randomUUID(), unit_id: unit.id, name: name.trim(), rows: DEFAULT_BOX.rows, cols: DEFAULT_BOX.cols, place: null, notes: null, ...fields }
}

export function newSample(number: number, name: string, fields: Partial<Sample> = {}): Sample {
  return {
    id: crypto.randomUUID(),
    number,
    own_ref: null,
    name: name.trim(),
    kind: 'dna',
    box_id: null,
    position: null,
    stored_on: new Date().toISOString().slice(0, 10),
    owner_name: null,
    project_id: null,
    experiment_ref: null,
    notes: null,
    from_run: null,
    from_step: null,
    made_as: null,
    plasmid_id: null,
    conc_ng_ul: null,
    a260_280: null,
    measured_on: null,
    parent_id: null,
    thaw_count: 0,
    access_note: null,
    ...fields,
  }
}

// ------------------------------------------------------------ the table

export type SampleSort = 'number' | 'name' | 'kind' | 'place' | 'date'

export interface SampleFilter {
  query?: string
  kind?: SampleKind | 'all'
  unit?: string | 'all'
  box?: string | 'all'
  /** Samples with no place yet. */
  unplaced?: boolean
  sort?: SampleSort
  descending?: boolean
}

/** Where a sample is, in words: "F3 · Box 2 · B4". */
export function placeOf(sample: Sample, boxes: SampleBox[], units: StorageUnit[]): string {
  const box = boxes.find((b) => b.id === sample.box_id)
  if (!box) return 'Not stored yet'
  const unit = units.find((u) => u.id === box.unit_id)
  return [unit?.name, box.name, sample.position].filter(Boolean).join(' · ')
}

/** The sample table: search, filter and sort, in one place so both tabs agree. */
export function listSamples(samples: Sample[], boxes: SampleBox[], units: StorageUnit[], f: SampleFilter = {}): Sample[] {
  const q = (f.query ?? '').trim().toLowerCase()
  const boxesOf = (unitId: string) => new Set(boxes.filter((b) => b.unit_id === unitId).map((b) => b.id))
  const inUnit = f.unit && f.unit !== 'all' ? boxesOf(f.unit) : null
  const out = samples.filter((s) => {
    if (s.deleted_at) return false
    if (f.kind && f.kind !== 'all' && s.kind !== f.kind) return false
    if (f.box && f.box !== 'all' && s.box_id !== f.box) return false
    if (inUnit && (!s.box_id || !inUnit.has(s.box_id))) return false
    if (f.unplaced && s.box_id) return false
    if (!q) return true
    return [showSampleNumber(s.number), s.name, s.own_ref, s.notes, s.owner_name, placeOf(s, boxes, units)].some((v) => (v ?? '').toLowerCase().includes(q))
  })
  const dir = f.descending ? -1 : 1
  const by = f.sort ?? 'number'
  return out.sort((a, b) => {
    switch (by) {
      case 'name':
        return dir * (a.name.localeCompare(b.name) || a.number - b.number)
      case 'kind':
        return dir * (a.kind.localeCompare(b.kind) || a.number - b.number)
      case 'place':
        return dir * (placeOf(a, boxes, units).localeCompare(placeOf(b, boxes, units), undefined, { numeric: true }) || a.number - b.number)
      case 'date':
        return dir * ((a.stored_on ?? '').localeCompare(b.stored_on ?? '') || a.number - b.number)
      default:
        return dir * (a.number - b.number)
    }
  })
}

/** Boxes grouped by the unit they are in, units in name order. */
export function boxesByUnit(units: StorageUnit[], boxes: SampleBox[]): { unit: StorageUnit; boxes: SampleBox[] }[] {
  return units
    .filter((u) => !u.deleted_at)
    .sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }))
    .map((unit) => ({ unit, boxes: boxes.filter((b) => b.unit_id === unit.id && !b.deleted_at).sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true })) }))
}
