// Culture care, planned ahead: what each line in culture needs on each of the
// coming days, when it will outgrow its maximum count, and the reminder to
// split it before then.
//
// Nothing here is stored. The week's care is worked out from the line and its
// log every time it is shown, so it follows the culture: log a split and the
// next blood day moves, freeze the line or discard it and its care stops. The
// one thing written is the split reminder on the calendar (see
// splitReminderEvent), under an id made from the line's id, so every device
// that works it out writes the same entry rather than a second one.

import { addDays } from './calendar'
import { growthCurve, growthPer48h, PROJECT_WITHIN_HOURS, type CultureLine, type CultureLog } from './cultures'
import type { CalendarEvent } from './calendar'
import { dayOf } from './calendar'

export type CareKind = 'split' | 'blood' | 'medium'

export interface CareItem {
  lineId: string
  lineName: string
  kind: CareKind
  /** The day it is planned for. Anything overdue is planned for today. */
  day: string
  /** When it was really due, if that is before today. */
  overdueSince: string | null
}

export const CARE_LABELS: Record<CareKind, string> = { split: 'Split', blood: 'Fresh blood', medium: 'Medium change' }

/** How far ahead care is planned: the coming week. */
export const CARE_DAYS = 7

const GIVES_BLOOD = new Set(['blood', 'split'])
const GIVES_MEDIUM = new Set(['medium', 'blood', 'split'])

function lastDayOf(log: CultureLog[], kinds: Set<string>): string | null {
  let best: string | null = null
  for (const e of log) if (!e.deleted_at && kinds.has(e.kind) && (best === null || e.at > best)) best = e.at
  return best ? dayOf(new Date(best)) : null
}

// ------------------------------------------------------------------ split deadline

export type SplitDeadline =
  | { state: 'due'; at: Date; reachedAlready: boolean; max: number; rate: number | null }
  | { state: 'unknown'; why: string }

/**
 * When the culture reaches its maximum count, going by the last count, the
 * growth measured between the last two, and any split since. This is the
 * latest the culture should be split.
 *
 * The count is grown forward as c · r^(h/48) and divided by the splits since,
 * so the time it reaches the maximum is h = 48 · ln(max · splits / c) / ln r.
 */
export function splitDeadline(line: Pick<CultureLine, 'status' | 'max_parasitaemia'>, log: CultureLog[], now: Date): SplitDeadline {
  const max = line.max_parasitaemia
  if (line.status !== 'active') return { state: 'unknown', why: 'The line is not in culture.' }
  if (!max || !(max > 0)) return { state: 'unknown', why: 'Set a maximum count in Details to see when it must be split.' }
  const curve = growthCurve(log)
  const last = curve[curve.length - 1]
  if (!last) return { state: 'unknown', why: 'Log a count to see when it must be split.' }
  const from = Date.parse(last.at)
  const splits = log.filter((e) => !e.deleted_at && e.kind === 'split' && e.at > last.at && e.split_factor).reduce((f, e) => f * (e.split_factor ?? 1), 1)
  const nowCount = last.parasitaemia / splits
  if (nowCount >= max) return { state: 'due', at: new Date(from), reachedAlready: true, max, rate: growthPer48h(curve) }
  if ((now.getTime() - from) / 3_600_000 > PROJECT_WITHIN_HOURS)
    return { state: 'unknown', why: `The last count is more than ${PROJECT_WITHIN_HOURS / 24} days old. Log a fresh count to see when it must be split.` }
  const rate = growthPer48h(curve)
  if (!rate) return { state: 'unknown', why: 'Two counts at least 6 hours apart give the growth rate, and with it the time to split.' }
  if (rate <= 1) return { state: 'unknown', why: 'The culture is not growing between the last two counts, so it will not reach its maximum.' }
  const hours = (48 * Math.log(max / nowCount)) / Math.log(rate)
  const at = new Date(from + hours * 3_600_000)
  return { state: 'due', at, reachedAlready: at.getTime() <= now.getTime(), max, rate }
}

/** Hours before the deadline that the reminder goes off. */
export const REMIND_HOURS_BEFORE = 3
/** Outside these hours the reminder moves to the evening before: 17:00. */
export const LAB_DAY = { from: 9 * 60, until: 18 * 60, fallback: 17 * 60 }

/**
 * The time to be reminded to split: three hours before the deadline. A
 * reminder that would fall after 18:00 moves back to 17:00 that day, and one
 * before 09:00 moves to 17:00 the evening before, so it comes while you are
 * still in the lab.
 */
export function splitReminderAt(deadline: Date): Date {
  const r = new Date(deadline.getTime() - REMIND_HOURS_BEFORE * 3_600_000)
  const minutes = r.getHours() * 60 + r.getMinutes()
  if (minutes >= LAB_DAY.from && minutes <= LAB_DAY.until) return r
  const at = new Date(r)
  if (minutes < LAB_DAY.from) at.setDate(at.getDate() - 1)
  at.setHours(Math.floor(LAB_DAY.fallback / 60), LAB_DAY.fallback % 60, 0, 0)
  return at
}

// ------------------------------------------------------------------ the week

/**
 * The care a line needs from today for `days` days. Blood and medium follow
 * the line's intervals from the last time each was given; a split counts as
 * both and fresh blood counts as a medium change, the same rules as
 * cultureDue(). Anything overdue lands on today. The split comes from the
 * deadline above, on the day its reminder falls, when there is one.
 */
export function carePlan(line: CultureLine, log: CultureLog[], today: string, now: Date, days = CARE_DAYS): CareItem[] {
  if (line.status !== 'active' || line.deleted_at) return []
  const out: CareItem[] = []
  const item = (kind: CareKind, day: string, due: string): CareItem => ({ lineId: line.id, lineName: line.name, kind, day, overdueSince: due < today ? due : null })

  let lastBlood = lastDayOf(log, GIVES_BLOOD) ?? line.thawed_on
  let lastMedium = lastDayOf(log, GIVES_MEDIUM) ?? line.thawed_on
  const every = (n: number | null) => (n && n > 0 ? Math.round(n) : null)
  const bloodEvery = every(line.blood_every_days)
  const mediumEvery = every(line.medium_every_days)
  const deadline = splitDeadline(line, log, now)
  // The split goes on the day of its reminder, not of the deadline: a culture
  // that peaks at 05:00 on Friday is split on Thursday afternoon.
  let splitDay = deadline.state === 'due' ? dayOf(deadline.reachedAlready ? deadline.at : splitReminderAt(deadline.at)) : null
  const end = addDays(today, days - 1)

  for (let d = today; d <= end; d = addDays(d, 1)) {
    if (splitDay && splitDay <= d) {
      out.push(item('split', d, splitDay))
      lastBlood = lastMedium = d
      splitDay = null
      continue
    }
    const bloodDue = lastBlood && bloodEvery ? addDays(lastBlood, bloodEvery) : null
    if (bloodDue && bloodDue <= d) {
      out.push(item('blood', d, bloodDue))
      lastBlood = lastMedium = d
      continue
    }
    const mediumDue = lastMedium && mediumEvery ? addDays(lastMedium, mediumEvery) : null
    if (mediumDue && mediumDue <= d) {
      out.push(item('medium', d, mediumDue))
      lastMedium = d
    }
  }
  return out
}

/** Every active line's care for the coming week, by day then name. */
export function careWeek(lines: CultureLine[], logs: CultureLog[], today: string, now: Date, days = CARE_DAYS): CareItem[] {
  const byLine = new Map<string, CultureLog[]>()
  for (const e of logs) if (!e.deleted_at) byLine.set(e.line_id, [...(byLine.get(e.line_id) ?? []), e])
  const all = lines.flatMap((l) => carePlan(l, (byLine.get(l.id) ?? []).sort((a, b) => a.at.localeCompare(b.at)), today, now, days))
  const order: CareKind[] = ['split', 'blood', 'medium']
  return all.sort((a, b) => a.day.localeCompare(b.day) || a.lineName.localeCompare(b.lineName) || order.indexOf(a.kind) - order.indexOf(b.kind))
}

// ------------------------------------------------------------------ the reminder on the calendar

/**
 * The calendar id of a line's split reminder: the line's id with its last 12
 * hex digits scrambled by a fixed mask. Same line, same id, on every device.
 */
export function splitEventId(lineId: string): string {
  const hex = lineId.replace(/-/g, '')
  if (!/^[0-9a-f]{32}$/i.test(hex)) return lineId
  const tail = (BigInt(`0x${hex.slice(20)}`) ^ 0x5b1170c0ffeen).toString(16).padStart(12, '0')
  const h = hex.slice(0, 20) + tail
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`
}

const hhmm = (d: Date) => `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`
const when = (d: Date) => `${d.toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' })} ${hhmm(d)}`

/**
 * What the split reminder for a line should be, or null when there should be
 * none (no maximum set, no growth to go on, or the line is not in culture).
 * The time is rounded down to the quarter hour, so a count logged a minute
 * later does not move the entry back and forth.
 */
export function splitReminderEvent(line: CultureLine, log: CultureLog[], now: Date): CalendarEvent | null {
  const deadline = splitDeadline(line, log, now)
  if (deadline.state !== 'due') return null
  const at = splitReminderAt(deadline.at)
  at.setMinutes(at.getMinutes() - (at.getMinutes() % 15), 0, 0)
  return {
    id: splitEventId(line.id),
    project_id: line.project_id,
    experiment_ref: null,
    kind: 'culture',
    title: `Split ${line.name}`,
    day: dayOf(at),
    time: hhmm(at),
    minutes: 30,
    rrule: null,
    exdates: [],
    notes: deadline.reachedAlready
      ? `${line.name} has reached its maximum of ${deadline.max} %. Split it now.`
      : `${line.name} reaches its maximum of ${deadline.max} % around ${when(deadline.at)}. Split it before then.`,
    deleted_at: null,
  }
}

/** Does the stored entry already say what it should? Compared on what the person sees. */
export function sameReminder(a: CalendarEvent, b: CalendarEvent): boolean {
  return a.title === b.title && a.day === b.day && a.time === b.time && a.notes === b.notes && a.project_id === b.project_id && !a.deleted_at === !b.deleted_at && a.kind === b.kind
}
