// Culture tracker (roadmap step 7): cell lines in culture, their log, and
// what follows from it: days in culture, the growth curve, the next split.
//
// What is DUE (blood, medium, expiry) lives in
// supabase/functions/_shared/schedule.ts, shared with the push function, so
// this page and the morning notification never disagree.

import { cultureDue, daysBetween, type CultureDue } from '../../supabase/functions/_shared/schedule.ts'

export { cultureDue, alertText, type CultureAlert, type CultureDue } from '../../supabase/functions/_shared/schedule.ts'

export type CultureStatus = 'active' | 'frozen' | 'ended'
export type LogKind = 'count' | 'split' | 'blood' | 'medium' | 'note'

export interface CultureLine {
  id: string
  name: string
  organism: string | null
  strain: string | null
  /** The parasite line in Settings whose cycle and stages this culture follows (V2.28.0). */
  parasite_line: string | null
  source: string | null
  thawed_on: string | null
  project_id: string | null
  protocol_template_id: string | null
  blood_every_days: number | null
  medium_every_days: number | null
  blood_lot: string | null
  blood_expires_on: string | null
  medium_lot: string | null
  medium_expires_on: string | null
  haematocrit: number | null
  volume_ml: number | null
  target_parasitaemia: number | null
  /** The count the culture must never pass, %. Sets the latest time to split. */
  max_parasitaemia: number | null
  status: CultureStatus
  /** Frozen down: the item number in the lab's own inventory, so the vial can be found again. */
  lab_item_no: string | null
  ended_on: string | null
  notes: string | null
  deleted_at?: string | null
}

export interface CultureLog {
  id: string
  line_id: string
  at: string
  kind: LogKind
  parasitaemia: number | null
  stage: string | null
  split_factor: number | null
  carried_ml: number | null
  total_ml: number | null
  lot: string | null
  note: string | null
  deleted_at?: string | null
}

const str = (v: unknown) => (typeof v === 'string' && v.trim() ? v : null)
const day = (v: unknown) => str(v)?.slice(0, 10) ?? null
const numOrNull = (v: unknown) => (v === null || v === undefined || v === '' || !Number.isFinite(Number(v)) ? null : Number(v))
const STATUSES: CultureStatus[] = ['active', 'frozen', 'ended']
const LOG_KINDS: LogKind[] = ['count', 'split', 'blood', 'medium', 'note']

export function toLine(d: Record<string, unknown>): CultureLine {
  return {
    id: String(d.id),
    name: String(d.name ?? ''),
    organism: str(d.organism),
    strain: str(d.strain),
    parasite_line: str(d.parasite_line),
    source: str(d.source),
    thawed_on: day(d.thawed_on),
    project_id: str(d.project_id),
    protocol_template_id: str(d.protocol_template_id),
    blood_every_days: numOrNull(d.blood_every_days),
    medium_every_days: numOrNull(d.medium_every_days),
    blood_lot: str(d.blood_lot),
    blood_expires_on: day(d.blood_expires_on),
    medium_lot: str(d.medium_lot),
    medium_expires_on: day(d.medium_expires_on),
    haematocrit: numOrNull(d.haematocrit),
    volume_ml: numOrNull(d.volume_ml),
    target_parasitaemia: numOrNull(d.target_parasitaemia),
    max_parasitaemia: numOrNull(d.max_parasitaemia),
    status: STATUSES.includes(d.status as CultureStatus) ? (d.status as CultureStatus) : 'active',
    lab_item_no: str(d.lab_item_no),
    ended_on: day(d.ended_on),
    notes: str(d.notes),
    deleted_at: str(d.deleted_at),
  }
}

export const lineRow = (l: CultureLine) => ({ ...l, deleted_at: l.deleted_at ?? null })

export function toLog(d: Record<string, unknown>): CultureLog {
  return {
    id: String(d.id),
    line_id: String(d.line_id ?? ''),
    at: String(d.at ?? ''),
    kind: LOG_KINDS.includes(d.kind as LogKind) ? (d.kind as LogKind) : 'note',
    parasitaemia: numOrNull(d.parasitaemia),
    stage: str(d.stage),
    split_factor: numOrNull(d.split_factor),
    carried_ml: numOrNull(d.carried_ml),
    total_ml: numOrNull(d.total_ml),
    lot: str(d.lot),
    note: str(d.note),
    deleted_at: str(d.deleted_at),
  }
}

export const logRow = (l: CultureLog) => ({ ...l, deleted_at: l.deleted_at ?? null })

export function newLine(name: string, today: string): CultureLine {
  return {
    id: crypto.randomUUID(),
    name: name.trim(),
    organism: null,
    strain: null,
    parasite_line: null,
    source: null,
    thawed_on: today,
    project_id: null,
    protocol_template_id: null,
    blood_every_days: 4,
    medium_every_days: 2,
    blood_lot: null,
    blood_expires_on: null,
    medium_lot: null,
    medium_expires_on: null,
    haematocrit: 4,
    volume_ml: 10,
    target_parasitaemia: 0.5,
    max_parasitaemia: null,
    status: 'active',
    lab_item_no: null,
    ended_on: null,
    notes: null,
  }
}

export function newLog(lineId: string, kind: LogKind, fields: Partial<CultureLog> = {}, now = new Date()): CultureLog {
  return {
    id: crypto.randomUUID(),
    line_id: lineId,
    at: now.toISOString(),
    kind,
    parasitaemia: null,
    stage: null,
    split_factor: null,
    carried_ml: null,
    total_ml: null,
    lot: null,
    note: null,
    ...fields,
  }
}

/** One line's log, oldest first, without retired entries. */
export const logOf = (lineId: string, logs: CultureLog[]) => logs.filter((l) => l.line_id === lineId && !l.deleted_at).sort((a, b) => a.at.localeCompare(b.at))

export const statusOf = (line: CultureLine, logs: CultureLog[], today: string, workDays?: number[]): CultureDue => cultureDue(line, logOf(line.id, logs), today, workDays)

export const daysIn = (line: CultureLine, today: string) => (line.thawed_on ? daysBetween(line.thawed_on, today) : null)

// ------------------------------------------------------------------ growth

export interface GrowthPoint {
  at: string
  /** The count as read off the smear, %. */
  parasitaemia: number
  /** The same count with every split since the start multiplied back in: growth as if never diluted. */
  cumulative: number
}

/** The growth curve: counts in time order, plus the undiluted curve, which shows real growth across splits. */
export function growthCurve(log: CultureLog[]): GrowthPoint[] {
  let factor = 1
  const out: GrowthPoint[] = []
  for (const e of log) {
    if (e.kind === 'split' && e.split_factor && e.split_factor > 1) factor *= e.split_factor
    if (e.kind === 'count' && e.parasitaemia !== null) out.push({ at: e.at, parasitaemia: e.parasitaemia, cumulative: e.parasitaemia * factor })
  }
  return out
}

/** Fold growth per 48 h from the last two counts, splits allowed for. Null with fewer than two counts. */
export function growthPer48h(curve: GrowthPoint[]): number | null {
  if (curve.length < 2) return null
  const a = curve[curve.length - 2]
  const b = curve[curve.length - 1]
  const hours = (Date.parse(b.at) - Date.parse(a.at)) / 3_600_000
  if (!(hours >= 6) || !(a.cumulative > 0) || !(b.cumulative > 0)) return null
  return (b.cumulative / a.cumulative) ** (48 / hours)
}

/** Past this, carrying a count forward is guesswork, so the last count is shown as it was. */
export const PROJECT_WITHIN_HOURS = 72

export interface TrackPoint {
  at: string
  /** %, as counted or as estimated. */
  value: number
  /**
   * count: read off a smear. split-from / split-to: just before and just
   * after a split, the drop the chart draws. now: where it is estimated to be
   * now. ahead: where it is heading, up to its maximum or two days on.
   */
  kind: 'count' | 'split-from' | 'split-to' | 'now' | 'ahead'
  /** Worked out rather than counted. */
  estimated: boolean
  /** A split-from / split-to of a weekend split. */
  weekend?: boolean
}

/** How far ahead the chart carries the estimate, at most. */
const AHEAD_HOURS = 48

/**
 * The culture's course as the chart draws it: every count, and at every
 * split a drop from where the count had grown to (estimated at the rate
 * measured so far) down to the count the split aimed for. After the last
 * entry the estimate carries on to now and on towards the maximum, the same
 * sum as projected(), so the line and the number on the page agree.
 */
export function growthTrack(log: CultureLog[], now: Date, max?: number | null): TrackPoint[] {
  const out: TrackPoint[] = []
  const counts: CultureLog[] = []
  let last: { at: string; value: number } | null = null
  const grow = (from: { at: string; value: number }, to: number, rate: number | null) => {
    const h = (to - Date.parse(from.at)) / 3_600_000
    return rate && h > 0 && h <= PROJECT_WITHIN_HOURS ? Math.min(from.value * rate ** (h / 48), 100) : from.value
  }
  const rateSoFar = () => growthPer48h(growthCurve([...log.filter((e) => e.kind === 'split' && counts.length && e.at <= counts[counts.length - 1].at), ...counts].sort((a, b) => a.at.localeCompare(b.at))))
  for (const e of log) {
    if (e.deleted_at) continue
    if (e.kind === 'count' && e.parasitaemia !== null) {
      counts.push(e)
      last = { at: e.at, value: e.parasitaemia }
      out.push({ at: e.at, value: e.parasitaemia, kind: 'count', estimated: false })
    } else if (e.kind === 'split' && last && (e.parasitaemia || (e.split_factor && e.split_factor > 1))) {
      const before = grow(last, Date.parse(e.at), rateSoFar())
      const after = e.parasitaemia && e.parasitaemia < before ? e.parasitaemia : before / (e.split_factor && e.split_factor > 1 ? e.split_factor : 1)
      const weekend = e.stage === 'weekend'
      out.push({ at: e.at, value: before, kind: 'split-from', estimated: true, weekend }, { at: e.at, value: after, kind: 'split-to', estimated: true, weekend })
      last = { at: e.at, value: after }
    }
  }
  if (!last) return out
  const rate = growthPer48h(growthCurve(log))
  const lastCount = counts[counts.length - 1]
  const fresh = lastCount && (now.getTime() - Date.parse(lastCount.at)) / 3_600_000 <= PROJECT_WITHIN_HOURS
  if (!rate || !fresh) return out
  const t = now.getTime()
  if (t - Date.parse(last.at) > 3_600_000) {
    last = { at: now.toISOString(), value: grow(last, t, rate) }
    out.push({ ...last, kind: 'now', estimated: true })
  }
  if (rate > 1) {
    let hours = AHEAD_HOURS
    if (max && max > last.value) hours = Math.min(hours, (48 * Math.log(max / last.value)) / Math.log(rate))
    if (hours > 0.5 && last.value < 100) {
      const at = Date.parse(last.at) + hours * 3_600_000
      out.push({ at: new Date(at).toISOString(), value: Math.min(last.value * rate ** (hours / 48), 100), kind: 'ahead', estimated: true })
    }
  }
  return out
}

/**
 * Where the culture probably is now: the last count, carried forward at the
 * measured rate and divided by any split since. `estimated` is false when
 * the count is so recent, or so old, that it is shown as it was read.
 */
export function projected(log: CultureLog[], now: Date): { value: number; from: string; hours: number; estimated: boolean } | null {
  const curve = growthCurve(log)
  const last = curve[curve.length - 1]
  if (!last) return null
  const rate = growthPer48h(curve)
  const hours = (now.getTime() - Date.parse(last.at)) / 3_600_000
  const splitAfter = log.filter((e) => e.kind === 'split' && e.at > last.at && e.split_factor).reduce((f, e) => f * (e.split_factor ?? 1), 1)
  const canProject = !!rate && hours > 0 && hours <= PROJECT_WITHIN_HOURS
  const grown = canProject ? last.parasitaemia * rate ** (hours / 48) : last.parasitaemia
  // A culture cannot be more than wholly infected: past that the estimate
  // has outrun the biology and a number like 150 % would be nonsense.
  const value = Math.min(grown / splitAfter, 100)
  return { value, from: last.at, hours, estimated: canProject && value !== last.parasitaemia / splitAfter }
}

// ------------------------------------------------------------------ split

export interface SplitInput {
  /** Count now, %. */
  parasitaemia: number
  /** Wanted count after the split, %. */
  target: number
  /** Volume of the culture after the split, mL. */
  volume: number
  /** Haematocrit after the split, %. */
  haematocrit: number
}

export interface SplitResult {
  /** How many-fold the culture is diluted. */
  factor: number
  /** Culture to carry over, mL, at its own haematocrit. */
  carryMl: number
  /** Packed cells to add, mL. */
  bloodMl: number
  /** Complete medium to add, mL. */
  mediumMl: number
  warnings: string[]
}

/**
 * The dilution for a split, worked out as C1V1 = C2V2 with the count in
 * place of the concentration: carrying over target ÷ count of the new
 * volume lands on the target. The cells come out at the haematocrit asked
 * for, so the cells carried over count towards it.
 */
export function splitPlan(input: SplitInput): SplitResult | { error: string } {
  const { parasitaemia, target, volume, haematocrit } = input
  if (!(parasitaemia > 0)) return { error: 'Enter the count as a percentage above zero.' }
  if (!(target > 0)) return { error: 'Enter the count you want after the split.' }
  if (target >= parasitaemia) return { error: 'The target is not below the current count, so there is nothing to dilute.' }
  if (!(volume > 0)) return { error: 'Enter the volume of the culture after the split.' }
  if (!(haematocrit > 0 && haematocrit <= 100)) return { error: 'Enter a haematocrit between 0 and 100 %.' }

  const factor = parasitaemia / target
  const cells = (volume * haematocrit) / 100
  const carryMl = cells / factor
  const bloodMl = cells - carryMl
  const warnings: string[] = []
  if (carryMl < 0.05) warnings.push('Under 50 µL to carry over is hard to pipette. Split in two steps, or make up a larger volume.')
  if (factor > 20) warnings.push(`A ${Math.round(factor)}-fold split is a big step. Check the count before going ahead.`)
  return { factor, carryMl, bloodMl, mediumMl: volume - cells, warnings }
}
