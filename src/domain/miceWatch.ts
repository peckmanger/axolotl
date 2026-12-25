import { addDays, dayOf, today } from './calendar'
import { toCsv } from './csv'
import { showMouse, type Mouse, type MouseRules } from './mice'
import type { TrackPoint } from './cultures'

// Watching a mouse in a study (V2.M2.0): what was counted, when it is next to
// be bled, whether it has passed the endpoint, and what became of it.
//
//   * Readings and discards are append-only, in the app as in the database. A
//     correction is a new line, never an edit.
//   * The parasitaemia chart is the culture chart: counts joined by a solid
//     line, then a dashed estimate through now and a little way ahead, at the
//     rate measured between the last two counts. There is no split to allow
//     for in a mouse, so the sum is simply fold growth per day.
//   * A count is never carried forward further than PROJECT_WITHIN_HOURS,
//     because a two-day-old smear says little about this afternoon.

export type ReadingKind = 'parasitaemia' | 'bleed' | 'weight' | 'note'
export const READING_KINDS: { id: ReadingKind; label: string }[] = [
  { id: 'parasitaemia', label: 'Parasitaemia count' },
  { id: 'bleed', label: 'Tail bleed' },
  { id: 'weight', label: 'Weight' },
  { id: 'note', label: 'Note' },
]

export interface MouseReading {
  id: string
  mouse_id: string
  kind: ReadingKind
  /** Per cent of red cells infected. */
  parasitaemia: number | null
  stage: string | null
  /** A tail bleed, in µL. */
  volume_ul: number | null
  weight_g: number | null
  note: string | null
  experiment_ref: string | null
  at: string
}

/** One line of the discard log. Never changed: a correction points back at it. */
export interface MouseDiscard {
  id: string
  mouse_id: string
  at: string
  happened_on: string
  reason: string
  method: string
  carried_out_by: string | null
  approval_ref: string | null
  witness: string | null
  carcass: string | null
  notes: string | null
  corrects: string | null
}

const str = (v: unknown) => (typeof v === 'string' && v.trim() ? v : null)
const day = (v: unknown) => str(v)?.slice(0, 10) ?? null
const num = (v: unknown) => (v === null || v === undefined || v === '' || !Number.isFinite(Number(v)) ? null : Number(v))

export const toReading = (d: Record<string, unknown>): MouseReading => ({
  id: String(d.id),
  mouse_id: String(d.mouse_id ?? ''),
  kind: READING_KINDS.some((k) => k.id === d.kind) ? (d.kind as ReadingKind) : 'note',
  parasitaemia: num(d.parasitaemia),
  stage: str(d.stage),
  volume_ul: num(d.volume_ul),
  weight_g: num(d.weight_g),
  note: str(d.note),
  experiment_ref: str(d.experiment_ref),
  at: str(d.at) ?? new Date().toISOString(),
})

export const toDiscard = (d: Record<string, unknown>): MouseDiscard => ({
  id: String(d.id),
  mouse_id: String(d.mouse_id ?? ''),
  at: str(d.at) ?? new Date().toISOString(),
  happened_on: day(d.happened_on) ?? today(),
  reason: String(d.reason ?? ''),
  method: String(d.method ?? ''),
  carried_out_by: str(d.carried_out_by),
  approval_ref: str(d.approval_ref),
  witness: str(d.witness),
  carcass: str(d.carcass),
  notes: str(d.notes),
  corrects: str(d.corrects),
})

export const readingRow = (r: MouseReading) => ({ ...r })
export const discardRow = (d: MouseDiscard) => ({ ...d })

export const newReading = (mouseId: string, kind: ReadingKind, fields: Partial<MouseReading> = {}, now = new Date()): MouseReading => ({
  id: crypto.randomUUID(),
  mouse_id: mouseId,
  kind,
  parasitaemia: null,
  stage: null,
  volume_ul: null,
  weight_g: null,
  note: null,
  experiment_ref: null,
  at: now.toISOString(),
  ...fields,
})

export const newDiscard = (mouseId: string, fields: Partial<MouseDiscard> = {}, now = new Date()): MouseDiscard => ({
  id: crypto.randomUUID(),
  mouse_id: mouseId,
  at: now.toISOString(),
  happened_on: dayOf(now),
  reason: '',
  method: '',
  carried_out_by: null,
  approval_ref: null,
  witness: null,
  carcass: null,
  notes: null,
  corrects: null,
  ...fields,
})

/** One mouse's readings, oldest first. */
export const readingsOf = (readings: MouseReading[], mouseId: string) => readings.filter((r) => r.mouse_id === mouseId).sort((a, b) => a.at.localeCompare(b.at))

/** One mouse's discard log, newest first. A correction is a line of its own. */
export const discardsOf = (discards: MouseDiscard[], mouseId: string) => discards.filter((d) => d.mouse_id === mouseId).sort((a, b) => b.at.localeCompare(a.at))

export const counts = (readings: MouseReading[]) => readings.filter((r) => r.kind === 'parasitaemia' && r.parasitaemia !== null)
export const bleeds = (readings: MouseReading[]) => readings.filter((r) => r.kind === 'bleed' || (r.kind === 'parasitaemia' && r.volume_ul !== null))

// ------------------------------------------------------------ the numbers

/** Past this, carrying a count forward is guesswork. The same rule as a culture. */
export const PROJECT_WITHIN_HOURS = 72
/** How far ahead the chart carries the estimate, at most. */
const AHEAD_HOURS = 48

/** Fold growth per 24 h from the last two counts. Null with fewer than two, or when they are too close together. */
export function growthPerDay(readings: MouseReading[]): number | null {
  const list = counts(readings)
  if (list.length < 2) return null
  const a = list[list.length - 2]
  const b = list[list.length - 1]
  const hours = (Date.parse(b.at) - Date.parse(a.at)) / 3_600_000
  if (!(hours >= 6) || !(a.parasitaemia! > 0) || !(b.parasitaemia! > 0)) return null
  return (b.parasitaemia! / a.parasitaemia!) ** (24 / hours)
}

/**
 * Where the parasitaemia probably is now: the last count carried forward at
 * the rate measured between the last two. `estimated` is false when the count
 * is shown as it was read, either because it is minutes old or because it is
 * too old to carry forward.
 */
export function projectedCount(readings: MouseReading[], now: Date): { value: number; from: string; hours: number; estimated: boolean } | null {
  const list = counts(readings)
  const last = list[list.length - 1]
  if (!last) return null
  const rate = growthPerDay(readings)
  const hours = (now.getTime() - Date.parse(last.at)) / 3_600_000
  const can = !!rate && hours > 0 && hours <= PROJECT_WITHIN_HOURS
  const value = Math.min(can ? last.parasitaemia! * rate! ** (hours / 24) : last.parasitaemia!, 100)
  return { value, from: last.at, hours, estimated: can && value !== last.parasitaemia }
}

/**
 * The course as the chart draws it: every count, then the estimate through
 * now and on towards the endpoint, at most two days ahead. The same shape the
 * culture chart takes, so it is drawn by the same component.
 */
export function countTrack(readings: MouseReading[], now: Date, endpoint?: number | null): TrackPoint[] {
  const list = counts(readings)
  const out: TrackPoint[] = list.map((r) => ({ at: r.at, value: r.parasitaemia!, kind: 'count', estimated: false }))
  const last = list[list.length - 1]
  if (!last) return out
  const rate = growthPerDay(readings)
  const hours = (now.getTime() - Date.parse(last.at)) / 3_600_000
  if (!rate || hours <= 0 || hours > PROJECT_WITHIN_HOURS) return out
  let value = Math.min(last.parasitaemia! * rate ** (hours / 24), 100)
  if (hours > 1) out.push({ at: now.toISOString(), value, kind: 'now', estimated: true })
  else value = last.parasitaemia!
  if (rate > 1 && value < 100) {
    let ahead = AHEAD_HOURS
    if (endpoint && endpoint > value) ahead = Math.min(ahead, (24 * Math.log(endpoint / value)) / Math.log(rate))
    if (ahead > 0.5) {
      const at = Math.max(now.getTime(), Date.parse(last.at)) + ahead * 3_600_000
      out.push({ at: new Date(at).toISOString(), value: Math.min(value * rate ** (ahead / 24), 100), kind: 'ahead', estimated: true })
    }
  }
  return out
}

export const endpointOf = (m: Mouse, rules: MouseRules) => m.endpoint_percent ?? rules.endpointPercent
export const bleedEveryOf = (m: Mouse, rules: MouseRules) => m.bleed_every_days ?? rules.bleedEveryDays

export type EndpointState = 'none' | 'below' | 'near' | 'over'

/**
 * How the mouse stands against the endpoint you set. 'over' is the last count
 * already past it; 'near' is the estimate reaching it within a day, so there
 * is time to plan rather than be caught out on the next smear.
 */
export function endpointState(
  m: Mouse,
  readings: MouseReading[],
  rules: MouseRules,
  now: Date,
): { state: EndpointState; endpoint: number; value: number | null; estimated: boolean; reachesAt: string | null } {
  const endpoint = endpointOf(m, rules)
  const list = counts(readings)
  const last = list[list.length - 1]
  if (!last) return { state: 'none', endpoint, value: null, estimated: false, reachesAt: null }
  const now_ = projectedCount(readings, now)!
  if (last.parasitaemia! >= endpoint) return { state: 'over', endpoint, value: last.parasitaemia, estimated: false, reachesAt: last.at }
  if (now_.value >= endpoint) return { state: 'over', endpoint, value: now_.value, estimated: now_.estimated, reachesAt: now.toISOString() }
  const rate = growthPerDay(readings)
  if (rate && rate > 1) {
    const hours = (24 * Math.log(endpoint / now_.value)) / Math.log(rate)
    if (hours <= 24) return { state: 'near', endpoint, value: now_.value, estimated: true, reachesAt: new Date(now.getTime() + hours * 3_600_000).toISOString() }
  }
  return { state: 'below', endpoint, value: now_.value, estimated: now_.estimated, reachesAt: null }
}

/**
 * When the next tail bleed is due: the interval after the last bleed, or
 * after the day it was infected when none has been taken yet. Only while the
 * mouse is on a study — nobody bleeds a mouse that is not being watched.
 */
export function bleedDue(m: Mouse, readings: MouseReading[], rules: MouseRules, on: string = today()): { day: string; overdueDays: number; from: 'bleed' | 'infection' } | null {
  if (!onStudy(m)) return null
  const every = bleedEveryOf(m, rules)
  const last = bleeds(readingsOf(readings, m.id)).pop()
  const from = last ? last.at.slice(0, 10) : m.infected_on
  if (!from) return null
  const due = addDays(from, every)
  const overdueDays = Math.max(0, Math.round((Date.parse(`${on}T12:00:00Z`) - Date.parse(`${due}T12:00:00Z`)) / 86400000))
  return { day: due, overdueDays, from: last ? 'bleed' : 'infection' }
}

/** A mouse being watched: in a study, still here, and not discarded. */
export const onStudy = (m: Mouse) => !m.deleted_at && m.status !== 'left' && (m.status === 'study' || !!m.experiment_ref || !!m.infected_on)

/**
 * The reuse rule: a mouse that was given a transfected line and has not been
 * positive since can be used again once the waiting weeks are up. A single
 * positive count stops the clock for good, which is why the day it was last
 * positive is given back.
 */
export function reuseState(
  m: Mouse,
  readings: MouseReading[],
  rules: MouseRules,
  on: string = today(),
): { state: 'not-waiting' | 'waiting' | 'reusable' | 'positive'; from: string | null; readyOn: string | null; lastPositive: string | null } {
  const start = m.infected_on
  if (!m.transfected || !start) return { state: 'not-waiting', from: start, readyOn: null, lastPositive: null }
  const positive = counts(readingsOf(readings, m.id)).filter((r) => (r.parasitaemia ?? 0) > 0)
  const lastPositive = positive.length ? positive[positive.length - 1].at.slice(0, 10) : null
  if (lastPositive) return { state: 'positive', from: start, readyOn: null, lastPositive }
  const readyOn = addDays(start, rules.reuseWeeks * 7)
  return { state: on >= readyOn ? 'reusable' : 'waiting', from: start, readyOn, lastPositive: null }
}

// ------------------------------------------------------------------ files

const stamp = (at: string) => new Date(at).toISOString().slice(0, 16).replace('T', ' ')

/** The discard log as a file, for the records. One row per line, corrections and all. */
export function discardCsv(list: MouseDiscard[], numberOf: (mouseId: string) => number | null): string {
  if (!list.length) return ''
  const columns = ['Mouse', 'Happened on', 'Written at', 'Reason', 'Method', 'Carried out by', 'Approval', 'Witness', 'Carcass', 'Notes', 'Corrects']
  const rows = list.map((d) => {
    const n = numberOf(d.mouse_id)
    const fixes = list.find((x) => x.id === d.corrects)
    return [
      n ? showMouse(n) : d.mouse_id,
      d.happened_on,
      stamp(d.at),
      d.reason,
      d.method,
      d.carried_out_by ?? '',
      d.approval_ref ?? '',
      d.witness ?? '',
      d.carcass ?? '',
      d.notes ?? '',
      fixes ? `the line written at ${stamp(fixes.at)}` : '',
    ]
  })
  return toCsv([columns, ...rows])
}

/** One mouse's readings as a file: what was counted, when. */
export function readingsCsv(list: MouseReading[]): string {
  if (!list.length) return ''
  const columns = ['At', 'Kind', 'Parasitaemia %', 'Stage', 'Blood taken µL', 'Weight g', 'Note']
  const rows = list.map((r) => [
    stamp(r.at),
    READING_KINDS.find((k) => k.id === r.kind)?.label ?? r.kind,
    r.parasitaemia === null ? '' : String(r.parasitaemia),
    r.stage ?? '',
    r.volume_ul === null ? '' : String(r.volume_ul),
    r.weight_g === null ? '' : String(r.weight_g),
    r.note ?? '',
  ])
  return toCsv([columns, ...rows])
}
