// Reagents, their lots, and what a run used.
//
//   * A reagent is what you keep (NaCl, Q5 polymerase, an antibody).
//   * A lot is one bottle or batch of it: lot number, opened, expires.
//   * When a run reaches a reagent step, it records the lot it used as an
//     append-only run entry. The entry keeps a copy of the lot's details, so
//     "which buffer batch was this?" still has an answer after the lot is
//     edited, finished or retired.

export type ReagentCategory = 'chemical' | 'enzyme' | 'antibody' | 'kit' | 'buffer' | 'medium' | 'biological' | 'other'
export type LotStatus = 'in_stock' | 'in_use' | 'finished'

export const CATEGORIES: { id: ReagentCategory; label: string }[] = [
  { id: 'chemical', label: 'Chemical' },
  { id: 'buffer', label: 'Buffer / solution' },
  { id: 'medium', label: 'Medium / serum' },
  { id: 'enzyme', label: 'Enzyme' },
  { id: 'antibody', label: 'Antibody' },
  { id: 'kit', label: 'Kit' },
  { id: 'biological', label: 'Biological' },
  { id: 'other', label: 'Other' },
]

export const LOT_STATUSES: { id: LotStatus; label: string }[] = [
  { id: 'in_use', label: 'Open, in use' },
  { id: 'in_stock', label: 'Unopened' },
  { id: 'finished', label: 'Used up' },
]

/** Warn this many days ahead unless the reagent says otherwise. */
export const DEFAULT_WARN_DAYS = 30

export interface Reagent {
  id: string
  name: string
  category: ReagentCategory
  supplier: string | null
  catalogue_no: string | null
  /** Molar mass, g/mol. Feeds the molarity calculator. */
  mw: number | null
  formula: string | null
  cas: string | null
  storage: string | null
  location: string | null
  warn_days: number
  notes: string | null
  deleted_at?: string | null
}

export interface ReagentLot {
  id: string
  reagent_id: string
  lot_no: string
  supplier: string | null
  received_on: string | null
  opened_on: string | null
  expires_on: string | null
  /** Keeps this many days once opened; the lot expires at whichever date comes first. */
  use_within_days: number | null
  status: LotStatus
  amount: string | null
  location: string | null
  notes: string | null
  deleted_at?: string | null
}

const str = (v: unknown) => (typeof v === 'string' && v.trim() ? v : null)
const day = (v: unknown) => str(v)?.slice(0, 10) ?? null
const numOrNull = (v: unknown) => (v === null || v === undefined || v === '' || !Number.isFinite(Number(v)) ? null : Number(v))
const intOrNull = (v: unknown) => {
  const n = numOrNull(v)
  return n === null ? null : Math.round(n)
}

export function toReagent(d: Record<string, unknown>): Reagent {
  const warn = intOrNull(d.warn_days)
  return {
    id: String(d.id),
    name: String(d.name ?? ''),
    category: CATEGORIES.some((c) => c.id === d.category) ? (d.category as ReagentCategory) : 'other',
    supplier: str(d.supplier),
    catalogue_no: str(d.catalogue_no),
    mw: numOrNull(d.mw),
    formula: str(d.formula),
    cas: str(d.cas),
    storage: str(d.storage),
    location: str(d.location),
    warn_days: warn === null ? DEFAULT_WARN_DAYS : Math.min(Math.max(warn, 0), 365),
    notes: str(d.notes),
    deleted_at: str(d.deleted_at),
  }
}

export const reagentRow = (r: Reagent) => ({ ...r, mw: r.mw !== null && r.mw > 0 ? r.mw : null, deleted_at: r.deleted_at ?? null })

export function toLot(d: Record<string, unknown>): ReagentLot {
  return {
    id: String(d.id),
    reagent_id: String(d.reagent_id ?? ''),
    lot_no: String(d.lot_no ?? ''),
    supplier: str(d.supplier),
    received_on: day(d.received_on),
    opened_on: day(d.opened_on),
    expires_on: day(d.expires_on),
    use_within_days: intOrNull(d.use_within_days),
    status: LOT_STATUSES.some((s) => s.id === d.status) ? (d.status as LotStatus) : 'in_stock',
    amount: str(d.amount),
    location: str(d.location),
    notes: str(d.notes),
    deleted_at: str(d.deleted_at),
  }
}

export const lotRow = (l: ReagentLot) => ({ ...l, use_within_days: l.use_within_days && l.use_within_days > 0 ? l.use_within_days : null, deleted_at: l.deleted_at ?? null })

export function newReagent(name: string, fields: Partial<Reagent> = {}): Reagent {
  return {
    id: crypto.randomUUID(),
    name: name.trim(),
    category: 'chemical',
    supplier: null,
    catalogue_no: null,
    mw: null,
    formula: null,
    cas: null,
    storage: null,
    location: null,
    warn_days: DEFAULT_WARN_DAYS,
    notes: null,
    ...fields,
  }
}

export function newLot(reagent: Reagent, today: string, fields: Partial<ReagentLot> = {}): ReagentLot {
  return {
    id: crypto.randomUUID(),
    reagent_id: reagent.id,
    lot_no: '',
    supplier: reagent.supplier,
    received_on: today,
    opened_on: null,
    expires_on: null,
    use_within_days: null,
    status: 'in_stock',
    amount: null,
    location: reagent.location,
    notes: null,
    ...fields,
  }
}

// ------------------------------------------------------------------ dates

const DAY_MS = 86_400_000
const utc = (d: string) => Date.parse(`${d}T00:00:00Z`)
export const addDays = (d: string, n: number) => new Date(utc(d) + n * DAY_MS).toISOString().slice(0, 10)
export const daysFrom = (a: string, b: string) => Math.round((utc(b) - utc(a)) / DAY_MS)

/** Today on this device's calendar, as YYYY-MM-DD. */
export function localToday(now = new Date()) {
  const p = (n: number) => String(n).padStart(2, '0')
  return `${now.getFullYear()}-${p(now.getMonth() + 1)}-${p(now.getDate())}`
}

/**
 * When the lot stops being good: its printed expiry, or opened + "use
 * within" days, whichever is first. Null when neither is known.
 */
export function effectiveExpiry(lot: ReagentLot): { day: string; why: 'printed' | 'opened' } | null {
  const opened = lot.opened_on && lot.use_within_days ? addDays(lot.opened_on, lot.use_within_days) : null
  if (opened && (!lot.expires_on || opened < lot.expires_on)) return { day: opened, why: 'opened' }
  return lot.expires_on ? { day: lot.expires_on, why: 'printed' } : null
}

export type ExpiryLevel = 'ok' | 'soon' | 'expired' | 'unknown' | 'finished'

export interface LotExpiry {
  level: ExpiryLevel
  /** The day it expires, when known. */
  day: string | null
  /** Days from today; negative once expired. */
  daysLeft: number | null
  why: 'printed' | 'opened' | null
}

export function lotExpiry(lot: ReagentLot, today: string, warnDays = DEFAULT_WARN_DAYS): LotExpiry {
  const e = effectiveExpiry(lot)
  if (lot.status === 'finished') return { level: 'finished', day: e?.day ?? null, daysLeft: e ? daysFrom(today, e.day) : null, why: e?.why ?? null }
  if (!e) return { level: 'unknown', day: null, daysLeft: null, why: null }
  const left = daysFrom(today, e.day)
  return { level: left < 0 ? 'expired' : left <= warnDays ? 'soon' : 'ok', day: e.day, daysLeft: left, why: e.why }
}

/** "expires in 12 days", "expired 3 days ago", "expires today". */
export function expiryText(x: LotExpiry): string {
  if (x.level === 'finished') return 'used up'
  if (x.daysLeft === null || !x.day) return 'no expiry date'
  const opened = x.why === 'opened' ? ' (opened)' : ''
  if (x.daysLeft === 0) return `expires today${opened}`
  if (x.daysLeft < 0) return `expired ${-x.daysLeft === 1 ? 'yesterday' : `${-x.daysLeft} days ago`}${opened}`
  if (x.daysLeft === 1) return `expires tomorrow${opened}`
  return `expires in ${x.daysLeft} days${opened}`
}

// ------------------------------------------------------------------ lists

const STATUS_ORDER: Record<LotStatus, number> = { in_use: 0, in_stock: 1, finished: 2 }

/**
 * A reagent's lots in the order you would reach for them: open bottles
 * first, then unopened ones by expiry (first to expire first), used-up last.
 */
export function lotsOf(reagentId: string, lots: ReagentLot[]): ReagentLot[] {
  const key = (l: ReagentLot) => effectiveExpiry(l)?.day ?? '9999-12-31'
  return lots
    .filter((l) => l.reagent_id === reagentId && !l.deleted_at)
    .sort((a, b) => STATUS_ORDER[a.status] - STATUS_ORDER[b.status] || key(a).localeCompare(key(b)) || a.lot_no.localeCompare(b.lot_no))
}

export interface ExpiryAlert {
  reagent: Reagent
  lot: ReagentLot
  expiry: LotExpiry
}

/** Lots that are expired or about to, worst first. Used-up lots never warn. */
export function expiryAlerts(reagents: Reagent[], lots: ReagentLot[], today: string): ExpiryAlert[] {
  const byId = new Map(reagents.filter((r) => !r.deleted_at).map((r) => [r.id, r]))
  const out: ExpiryAlert[] = []
  for (const lot of lots) {
    if (lot.deleted_at) continue
    const reagent = byId.get(lot.reagent_id)
    if (!reagent) continue
    const expiry = lotExpiry(lot, today, reagent.warn_days)
    if (expiry.level === 'expired' || expiry.level === 'soon') out.push({ reagent, lot, expiry })
  }
  return out.sort((a, b) => (a.expiry.daysLeft ?? 0) - (b.expiry.daysLeft ?? 0) || a.reagent.name.localeCompare(b.reagent.name))
}

/** The reagent a protocol step means: the one it is linked to, else one with exactly its name. */
export function reagentFor(m: { reagentId?: string; name: string }, reagents: Reagent[]): Reagent | undefined {
  const live = reagents.filter((r) => !r.deleted_at)
  if (m.reagentId) {
    const linked = live.find((r) => r.id === m.reagentId)
    if (linked) return linked
  }
  const name = m.name.trim().toLowerCase()
  if (!name) return undefined
  const same = live.filter((r) => r.name.trim().toLowerCase() === name)
  return same.length === 1 ? same[0] : undefined
}

/** Reagents whose name, supplier or catalogue number match, best match first. */
export function searchReagents(query: string, reagents: Reagent[], limit = 8): Reagent[] {
  const q = query.trim().toLowerCase()
  const live = reagents.filter((r) => !r.deleted_at)
  if (!q) return live.slice().sort((a, b) => a.name.localeCompare(b.name)).slice(0, limit)
  const scored: { r: Reagent; s: number }[] = []
  for (const r of live) {
    const name = r.name.toLowerCase()
    const s = name === q ? 0 : name.startsWith(q) ? 1 : name.split(/[\s\-(),/]+/).some((w) => w.startsWith(q)) ? 2 : name.includes(q) ? 3 : [r.catalogue_no, r.supplier, r.formula, r.cas].some((x) => x?.toLowerCase().includes(q)) ? 4 : -1
    if (s >= 0) scored.push({ r, s })
  }
  return scored.sort((a, b) => a.s - b.s || a.r.name.localeCompare(b.r.name)).slice(0, limit).map((x) => x.r)
}

// ------------------------------------------------------------------ runs

/** The `body.kind` of a run entry that records which lot a step used. */
export const LOT_ENTRY = 'lot'

export interface LotUse {
  lot_id: string | null
  reagent_id: string | null
  reagent: string
  lot_no: string
  supplier: string | null
  catalogue_no: string | null
  expires_on: string | null
  opened_on: string | null
  /** True when the lot was past its date on the day it was used. */
  expired: boolean
  /** Typed by hand at the bench: a lot that is not in the database. */
  manual?: boolean
}

/**
 * The body of the run entry for a lot used at a step. It copies what matters
 * about the lot now, so the record is complete on its own.
 */
export function lotUseBody(reagent: Reagent, lot: ReagentLot, today: string): { kind: typeof LOT_ENTRY } & LotUse {
  const e = effectiveExpiry(lot)
  return {
    kind: LOT_ENTRY,
    lot_id: lot.id,
    reagent_id: reagent.id,
    reagent: reagent.name,
    lot_no: lot.lot_no,
    supplier: lot.supplier ?? reagent.supplier,
    catalogue_no: reagent.catalogue_no,
    expires_on: e?.day ?? null,
    opened_on: lot.opened_on,
    expired: !!e && e.day < today,
  }
}

/** A lot number typed at the bench for a reagent (or step) that has no lot on file. */
export function manualLotBody(reagentName: string, lotNo: string, reagent?: Reagent): { kind: typeof LOT_ENTRY } & LotUse {
  return {
    kind: LOT_ENTRY,
    lot_id: null,
    reagent_id: reagent?.id ?? null,
    reagent: reagent?.name ?? reagentName,
    lot_no: lotNo.trim(),
    supplier: reagent?.supplier ?? null,
    catalogue_no: reagent?.catalogue_no ?? null,
    expires_on: null,
    opened_on: null,
    expired: false,
    manual: true,
  }
}

export function toLotUse(body: Record<string, unknown>): LotUse | null {
  if (body.kind !== LOT_ENTRY || typeof body.lot_no !== 'string') return null
  return {
    lot_id: str(body.lot_id),
    reagent_id: str(body.reagent_id),
    reagent: String(body.reagent ?? ''),
    lot_no: body.lot_no,
    supplier: str(body.supplier),
    catalogue_no: str(body.catalogue_no),
    expires_on: day(body.expires_on),
    opened_on: day(body.opened_on),
    expired: body.expired === true,
    manual: body.manual === true || undefined,
  }
}

/** One line for the lab book: "Lot 2201A (Sigma, S7653) · expires 2027-03-01". */
export function lotUseText(u: LotUse): string {
  const src = [u.supplier, u.catalogue_no].filter(Boolean).join(', ')
  return `Lot ${u.lot_no}${src ? ` (${src})` : ''}${u.expires_on ? ` · expires ${u.expires_on}` : ''}${u.expired ? ' · was past its date' : ''}${u.manual ? ' · typed at the bench' : ''}`
}
