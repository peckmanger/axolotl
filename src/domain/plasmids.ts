// The plasmid and primer repository.
//
// A plasmid is a record, not a sequence editor: a name, a length, optionally
// the sequence, where it came from, and a light set of annotations. A feature
// is a name, a range and a colour. A modification site (phosphorylation,
// glycosylation and the rest) is the same thing with one position, and may be
// given as a residue number inside a coding feature, which is how such sites
// are written down in the literature.
//
// Nothing here simulates anything. Restriction sites come from
// domain/enzymes.ts and are worked out from the sequence when there is one;
// a melting temperature comes from the nearest-neighbour model below. Both
// are shown as what they are: a calculation, overridable by hand.

import { cleanSequence, gcPercent, reverseComplement } from './enzymes'

export { cleanSequence, gcPercent, reverseComplement }

export type FeatureKind =
  | 'cds'
  | 'promoter'
  | 'terminator'
  | 'origin'
  | 'resistance'
  | 'tag'
  | 'primer_site'
  | 'misc'
  | 'phosphorylation'
  | 'glycosylation'
  | 'acetylation'
  | 'ubiquitination'
  | 'myristoylation'
  | 'disulfide'
  | 'cleavage'

export const FEATURE_KINDS: { id: FeatureKind; label: string; colour: string; site?: true }[] = [
  { id: 'cds', label: 'Coding sequence', colour: '#ff6a13' },
  { id: 'promoter', label: 'Promoter', colour: '#3b82f6' },
  { id: 'terminator', label: 'Terminator', colour: '#6b7280' },
  { id: 'origin', label: 'Origin of replication', colour: '#10b981' },
  { id: 'resistance', label: 'Resistance marker', colour: '#a855f7' },
  { id: 'tag', label: 'Tag', colour: '#f59e0b' },
  { id: 'primer_site', label: 'Primer binding site', colour: '#0ea5e9' },
  { id: 'misc', label: 'Other feature', colour: '#9ca3af' },
  { id: 'phosphorylation', label: 'Phosphorylation site', colour: '#ef4444', site: true },
  { id: 'glycosylation', label: 'Glycosylation site', colour: '#22c55e', site: true },
  { id: 'acetylation', label: 'Acetylation site', colour: '#eab308', site: true },
  { id: 'ubiquitination', label: 'Ubiquitination site', colour: '#8b5cf6', site: true },
  { id: 'myristoylation', label: 'Myristoylation site', colour: '#14b8a6', site: true },
  { id: 'disulfide', label: 'Disulfide bond', colour: '#64748b', site: true },
  { id: 'cleavage', label: 'Cleavage site', colour: '#f97316', site: true },
]

const KIND_IDS = FEATURE_KINDS.map((k) => k.id) as string[]
export const isSiteKind = (k: FeatureKind) => !!FEATURE_KINDS.find((f) => f.id === k)?.site
export const kindLabel = (k: FeatureKind) => FEATURE_KINDS.find((f) => f.id === k)?.label ?? 'Feature'
/** The twelve colours offered for a feature, from the app's palette. Custom covers the rest. */
export const FEATURE_PALETTE: { name: string; hex: string }[] = [
  { name: 'Signal orange', hex: '#ff5000' },
  { name: 'Amber', hex: '#f59e0b' },
  { name: 'Yellow', hex: '#eab308' },
  { name: 'Lime', hex: '#84cc16' },
  { name: 'Green', hex: '#10b981' },
  { name: 'Teal', hex: '#14b8a6' },
  { name: 'Sky', hex: '#0ea5e9' },
  { name: 'Blue', hex: '#3b82f6' },
  { name: 'Violet', hex: '#8b5cf6' },
  { name: 'Pink', hex: '#ec4899' },
  { name: 'Red', hex: '#ef4444' },
  { name: 'Graphite', hex: '#6b7280' },
]

export const kindColour = (k: FeatureKind) => FEATURE_KINDS.find((f) => f.id === k)?.colour ?? '#9ca3af'

export interface Feature {
  id: string
  name: string
  kind: FeatureKind
  /** 1-based, inclusive. On a circular plasmid `end` may be less than `start`: the feature crosses the origin. */
  start: number
  end: number
  strand: 1 | -1
  colour: string
  note: string | null
  /** For a modification site given as a residue: the coding feature it sits in. */
  cds_id?: string | null
  /** The residue number within that coding feature, 1-based. */
  aa?: number | null
}

export interface Plasmid {
  id: string
  name: string
  length: number | null
  sequence: string | null
  circular: boolean
  source: string | null
  selection: string | null
  notes: string | null
  features: Feature[]
  file_name: string | null
  original_name: string | null
  mime: string | null
  bytes: number | null
  project_ids: string[]
  /** Archived: out of the repository, waiting in Settings to be restored or deleted. */
  archived_at?: string | null
  deleted_at?: string | null
}

/** What a primer was made for. Drives nothing; it is how you find it again. */
export const PRIMER_PURPOSES = [
  { id: 'pcr', label: 'PCR' },
  { id: 'cloning', label: 'Cloning' },
  { id: 'sequencing', label: 'Sequencing' },
  { id: 'qpcr', label: 'qPCR' },
  { id: 'mutagenesis', label: 'Mutagenesis' },
  { id: 'genotyping', label: 'Genotyping / screening' },
  { id: 'other', label: 'Other' },
] as const

export type PrimerPurpose = (typeof PRIMER_PURPOSES)[number]['id']
const PURPOSE_IDS = PRIMER_PURPOSES.map((p) => p.id) as string[]
export const purposeLabel = (p: PrimerPurpose | null): string => PRIMER_PURPOSES.find((x) => x.id === p)?.label ?? '—'

export interface Primer {
  id: string
  name: string
  sequence: string
  direction: 'fwd' | 'rev'
  /** Set only when it was typed in by hand; otherwise the calculated value is shown. */
  tm: number | null
  binds: string | null
  notes: string | null
  plasmid_ids: string[]
  purpose: PrimerPurpose | null
  /** A 5' or 3' modification as ordered: a phosphate, biotin, a fluorophore. */
  modification: string | null
  vendor: string | null
  order_ref: string | null
  /** Stock concentration in µM, as resuspended. */
  stock_um: number | null
  /** Freezer, box and position. */
  location: string | null
  ordered_at: string | null
  arrived_at: string | null
  archived_at?: string | null
  deleted_at?: string | null
}

const str = (v: unknown) => (typeof v === 'string' && v.trim() ? v : null)
const num = (v: unknown) => (v === null || v === undefined || v === '' || !Number.isFinite(Number(v)) ? null : Number(v))
const ids = (v: unknown) => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string' && !!x) : [])

export function toFeature(d: Record<string, unknown>, index = 0): Feature {
  const kind = (KIND_IDS.includes(String(d.kind)) ? d.kind : 'misc') as FeatureKind
  const start = Math.max(1, Math.round(num(d.start) ?? 1))
  const end = Math.max(1, Math.round(num(d.end) ?? start))
  return {
    id: str(d.id) ?? `f${index}`,
    name: String(d.name ?? '').slice(0, 120) || kindLabel(kind),
    kind,
    start,
    end,
    strand: num(d.strand) === -1 ? -1 : 1,
    colour: /^#[0-9a-f]{3,8}$/i.test(String(d.colour)) ? String(d.colour) : kindColour(kind),
    note: str(d.note),
    cds_id: str(d.cds_id),
    aa: num(d.aa),
  }
}

export function toPlasmid(d: Record<string, unknown>): Plasmid {
  const sequence = str(d.sequence) ? cleanSequence(String(d.sequence)) : null
  return {
    id: String(d.id),
    name: String(d.name ?? ''),
    length: num(d.length) ?? (sequence ? sequence.length : null),
    sequence,
    circular: d.circular !== false,
    source: str(d.source),
    selection: str(d.selection),
    notes: str(d.notes),
    features: Array.isArray(d.features) ? (d.features as Record<string, unknown>[]).map(toFeature) : [],
    file_name: str(d.file_name),
    original_name: str(d.original_name),
    mime: str(d.mime),
    bytes: num(d.bytes),
    project_ids: ids(d.project_ids),
    archived_at: str(d.archived_at),
    deleted_at: str(d.deleted_at),
  }
}

export const plasmidRow = (p: Plasmid): Record<string, unknown> & { id: string } => ({
  id: p.id,
  name: p.name,
  length: p.length,
  sequence: p.sequence,
  circular: p.circular,
  source: p.source,
  selection: p.selection,
  notes: p.notes,
  features: p.features,
  file_name: p.file_name,
  original_name: p.original_name,
  mime: p.mime,
  bytes: p.bytes,
  project_ids: p.project_ids,
  archived_at: p.archived_at ?? null,
  deleted_at: p.deleted_at ?? null,
})

export function toPrimer(d: Record<string, unknown>): Primer {
  return {
    id: String(d.id),
    name: String(d.name ?? ''),
    sequence: str(d.sequence) ? cleanSequence(String(d.sequence)) : '',
    direction: d.direction === 'rev' ? 'rev' : 'fwd',
    tm: num(d.tm),
    binds: str(d.binds),
    notes: str(d.notes),
    plasmid_ids: ids(d.plasmid_ids),
    purpose: (PURPOSE_IDS.includes(String(d.purpose)) ? (d.purpose as PrimerPurpose) : null),
    modification: str(d.modification),
    vendor: str(d.vendor),
    order_ref: str(d.order_ref),
    stock_um: num(d.stock_um),
    location: str(d.location),
    ordered_at: str(d.ordered_at),
    arrived_at: str(d.arrived_at),
    archived_at: str(d.archived_at),
    deleted_at: str(d.deleted_at),
  }
}

export const primerRow = (p: Primer): Record<string, unknown> & { id: string } => ({
  id: p.id,
  name: p.name,
  sequence: p.sequence,
  direction: p.direction,
  tm: p.tm,
  binds: p.binds,
  notes: p.notes,
  plasmid_ids: p.plasmid_ids,
  purpose: p.purpose,
  modification: p.modification,
  vendor: p.vendor,
  order_ref: p.order_ref,
  stock_um: p.stock_um,
  location: p.location,
  ordered_at: p.ordered_at,
  arrived_at: p.arrived_at,
  archived_at: p.archived_at ?? null,
  deleted_at: p.deleted_at ?? null,
})

export const newPlasmid = (name: string): Plasmid => ({
  id: crypto.randomUUID(),
  name: name.trim() || 'New plasmid',
  length: null,
  sequence: null,
  circular: true,
  source: null,
  selection: null,
  notes: null,
  features: [],
  file_name: null,
  original_name: null,
  mime: null,
  bytes: null,
  project_ids: [],
})

export const newPrimer = (name: string): Primer => ({
  id: crypto.randomUUID(),
  name: name.trim() || 'New primer',
  sequence: '',
  direction: 'fwd',
  tm: null,
  binds: null,
  notes: null,
  plasmid_ids: [],
  purpose: null,
  modification: null,
  vendor: null,
  order_ref: null,
  stock_um: null,
  location: null,
  ordered_at: null,
  arrived_at: null,
})

export function newFeature(kind: FeatureKind, start: number, end: number): Feature {
  return {
    id: crypto.randomUUID(),
    name: kindLabel(kind),
    kind,
    start: Math.max(1, Math.round(start)),
    end: Math.max(1, Math.round(end)),
    strand: 1,
    colour: kindColour(kind),
    note: null,
    cds_id: null,
    aa: null,
  }
}

/** How long the plasmid is: the sequence when there is one, otherwise the figure typed in. */
export const plasmidLength = (p: Pick<Plasmid, 'sequence' | 'length'>): number => p.sequence?.length || p.length || 0

/**
 * Where a feature actually sits, as a pair of 1-based bases that never wrap,
 * so drawing code and exports do not each have to work it out. A feature
 * crossing the origin comes back as two spans.
 */
export function spans(f: Feature, length: number): { from: number; to: number }[] {
  if (!length) return []
  const start = ((f.start - 1) % length + length) % length + 1
  const end = ((f.end - 1) % length + length) % length + 1
  if (end >= start) return [{ from: start, to: end }]
  return [
    { from: start, to: length },
    { from: 1, to: end },
  ]
}

/** How many bases a feature covers, counting the way round the plasmid it is drawn. */
export const featureBp = (f: Feature, length: number): number => spans(f, length).reduce((n, s) => n + (s.to - s.from + 1), 0)

/**
 * A modification site's position in bases, from the residue number in its
 * coding feature. Residue 1 is the first base of the CDS (its last base on
 * the reverse strand), and a codon is three bases.
 */
export function siteBase(site: Feature, features: Feature[], length: number): number | null {
  if (!site.aa || !site.cds_id) return null
  const cds = features.find((f) => f.id === site.cds_id)
  if (!cds || !length) return null
  const offset = (site.aa - 1) * 3
  const at = cds.strand === -1 ? cds.end - offset : cds.start + offset
  return ((at - 1) % length + length) % length + 1
}

/**
 * The feature as it should be drawn and listed. A modification site given as
 * a residue number becomes the three bases of that codon; everything else is
 * already where it says it is.
 */
export function placed(f: Feature, features: Feature[], length: number): Feature {
  const base = siteBase(f, features, length)
  if (base === null) return f
  const reverse = features.find((x) => x.id === f.cds_id)?.strand === -1
  const wrap = (p: number) => (length ? ((p - 1) % length + length) % length + 1 : Math.max(1, p))
  // The codon runs the way the coding sequence runs.
  return reverse ? { ...f, start: wrap(base - 2), end: base, strand: -1 } : { ...f, start: base, end: wrap(base + 2) }
}

export function sortedFeatures(p: Plasmid): Feature[] {
  const length = plasmidLength(p)
  return p.features
    .map((f) => placed(f, p.features, length))
    .sort((a, b) => a.start - b.start || featureBp(b, length) - featureBp(a, length))
}

// ------------------------------------------------------------------ melting temperature

// Unified nearest-neighbour parameters (SantaLucia 1998): enthalpy in
// kcal/mol and entropy in cal/(mol·K) for each stacked pair of bases.
const NN: Record<string, [number, number]> = {
  AA: [-7.9, -22.2],
  TT: [-7.9, -22.2],
  AT: [-7.2, -20.4],
  TA: [-7.2, -21.3],
  CA: [-8.5, -22.7],
  TG: [-8.5, -22.7],
  GT: [-8.4, -22.4],
  AC: [-8.4, -22.4],
  CT: [-7.8, -21.0],
  AG: [-7.8, -21.0],
  GA: [-8.2, -22.2],
  TC: [-8.2, -22.2],
  CG: [-10.6, -27.2],
  GC: [-9.8, -24.4],
  GG: [-8.0, -19.9],
  CC: [-8.0, -19.9],
}
const INIT_GC: [number, number] = [0.1, -2.8]
const INIT_AT: [number, number] = [2.3, 4.1]
const R = 1.987

export interface TmOptions {
  /** Primer concentration in the reaction, µM. 0.5 µM is the default in the PCR sheet. */
  primerUm?: number
  /** Monovalent salt, mM. 50 mM is a standard PCR buffer. */
  saltMm?: number
}

/**
 * The melting temperature, nearest-neighbour with a salt correction. This is
 * the figure a supplier quotes, within a degree or so; a sequence with
 * ambiguous bases has no defined value, so it comes back null.
 */
export function meltingTemperature(sequence: string, opts: TmOptions = {}): number | null {
  const seq = cleanSequence(sequence)
  if (seq.length < 8 || /[^ACGT]/.test(seq)) return null
  const primer = (opts.primerUm ?? 0.5) * 1e-6
  const salt = (opts.saltMm ?? 50) / 1000
  let dh = 0
  let ds = 0
  for (let i = 0; i < seq.length - 1; i++) {
    const pair = NN[seq.slice(i, i + 2)]
    if (!pair) return null
    dh += pair[0]
    ds += pair[1]
  }
  for (const end of [seq[0], seq[seq.length - 1]]) {
    const init = end === 'G' || end === 'C' ? INIT_GC : INIT_AT
    dh += init[0]
    ds += init[1]
  }
  // Salt correction on the entropy (SantaLucia 1998).
  ds += 0.368 * (seq.length - 1) * Math.log(salt)
  const tm = (dh * 1000) / (ds + R * Math.log(primer / 4)) - 273.15
  return Number.isFinite(tm) ? tm : null
}

/** The temperature to show for a primer: the one typed in, or the calculated one. */
export const primerTm = (p: Pick<Primer, 'sequence' | 'tm'>): number | null => p.tm ?? meltingTemperature(p.sequence)

/** A rough annealing temperature for a pair: 3 °C under the lower melting temperature. */
export function annealing(a: number | null, b: number | null): number | null {
  const both = [a, b].filter((x): x is number => x !== null)
  return both.length ? Math.min(...both) - 3 : null
}

/** Where a primer binds a plasmid, searched on both strands and over the origin when it is circular. */
export interface Binding {
  /** 1-based first base of the match on the plasmid, in the direction it was written. */
  at: number
  strand: 1 | -1
}

export function bindings(primerSequence: string, plasmid: Pick<Plasmid, 'sequence' | 'circular'>): Binding[] {
  const primer = cleanSequence(primerSequence)
  const seq = plasmid.sequence ? cleanSequence(plasmid.sequence) : ''
  if (primer.length < 8 || !seq) return []
  const n = seq.length
  const hay = plasmid.circular ? seq + seq.slice(0, primer.length - 1) : seq
  const out: Binding[] = []
  for (const [needle, strand] of [
    [primer, 1],
    [reverseComplement(primer), -1],
  ] as [string, 1 | -1][]) {
    let from = 0
    for (;;) {
      const i = hay.indexOf(needle, from)
      if (i < 0 || i >= n) break
      out.push({ at: i + 1, strand })
      from = i + 1
    }
  }
  return out.sort((a, b) => a.at - b.at)
}

/** The amplicon a pair of primers would give on a plasmid, when both bind once. */
export function amplicon(forward: string, reverse: string, plasmid: Pick<Plasmid, 'sequence' | 'circular'>): { from: number; to: number; bp: number } | null {
  const seq = plasmid.sequence ? cleanSequence(plasmid.sequence) : ''
  if (!seq) return null
  const f = bindings(forward, plasmid).filter((b) => b.strand === 1)
  const r = bindings(reverse, plasmid).filter((b) => b.strand === -1)
  if (f.length !== 1 || r.length !== 1) return null
  const from = f[0].at
  const to = r[0].at + cleanSequence(reverse).length - 1
  const n = seq.length
  const end = ((to - 1) % n) + 1
  const bp = ((end - from + n) % n) + 1
  return { from, to: end, bp }
}
