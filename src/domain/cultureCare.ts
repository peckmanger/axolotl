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
import { DEFAULT_WORKING_HOURS, type WorkingHours } from './workingHours'
import { minutesOf, workdayFor } from '../../supabase/functions/_shared/schedule.ts'

/**
 * A weekend split: all blood and medium taken off, only the remnants left in
 * the dish, then topped up with fresh blood and medium. The culture starts
 * again from a very low count, low enough to last until work starts again.
 * Logged as a split with this in its stage, so no new kind is needed.
 */
export const WEEKEND_SPLIT = 'weekend'

export type CareKind = 'split' | 'weekend' | 'blood' | 'medium'

export interface CareItem {
  lineId: string
  lineName: string
  kind: CareKind
  /** The day it is planned for. Anything overdue is planned for today. */
  day: string
  /** When it was really due, if that is before today. */
  overdueSince: string | null
  /** The day off it really falls on, when it has been brought forward to the working day before. */
  movedFrom: string | null
}

export const CARE_LABELS: Record<CareKind, string> = { split: 'Split', weekend: 'Weekend split', blood: 'Fresh blood', medium: 'Medium change' }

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

/** The working day in minutes, and the time a reminder moves to when it would fall outside it: an hour before the end. */
export function labDay(hours: WorkingHours = DEFAULT_WORKING_HOURS) {
  const from = minutesOf(hours.start, 9 * 60)
  const until = Math.max(minutesOf(hours.end, 18 * 60), from)
  return { from, until, fallback: Math.max(from, until - 60) }
}

const localDay = (d: Date) => dayOf(d)
const isWorkDay = (d: Date, hours: WorkingHours) => !hours.days.length || hours.days.includes(d.getDay())
const at = (d: Date, minutes: number) => {
  const r = new Date(d)
  r.setHours(Math.floor(minutes / 60), minutes % 60, 0, 0)
  return r
}

/**
 * The time to be reminded to split: three hours before the deadline. A
 * reminder that would fall after the end of the working day moves back to an
 * hour before the end that day, and one before the start moves to that time
 * the evening before, so it comes while you are still in the lab. One that
 * lands on a day off moves to the last working day before it: a culture
 * peaking on Saturday, Sunday or early on Monday is split on Friday afternoon.
 */
export function splitReminderAt(deadline: Date, hours: WorkingHours = DEFAULT_WORKING_HOURS): Date {
  const { from, until, fallback } = labDay(hours)
  const r = new Date(deadline.getTime() - REMIND_HOURS_BEFORE * 3_600_000)
  const minutes = r.getHours() * 60 + r.getMinutes()
  let out = r
  if (minutes < from || minutes > until) {
    out = at(r, fallback)
    if (minutes < from) out.setDate(out.getDate() - 1)
  }
  if (isWorkDay(out, hours)) return out
  out = at(out, fallback)
  for (let i = 0; i < 7 && !isWorkDay(out, hours); i++) out.setDate(out.getDate() - 1)
  return isWorkDay(out, hours) ? out : r
}

// ------------------------------------------------------------------ weekends

export interface WeekendPlan {
  /** The last working day before the days off: the day to do it. */
  day: string
  /** When work starts again after the days off. */
  resumeAt: Date
  /** Whether the line needs a weekend split to last until then. */
  needed: boolean
  /** The count to start from so it peaks no sooner than the end of the first working day back, %. Null without a growth rate. */
  target: number | null
  /** One sentence on why, for the page. */
  why: string
}

/** Two significant figures, rounded down: a target a little low is safe, a little high is not. */
const floor2 = (x: number) => {
  if (!(x > 0)) return x
  const p = 10 ** (Math.floor(Math.log10(x)) - 1)
  return Math.floor(x / p) * p
}
const short = (d: Date) => `${d.toLocaleDateString('en-GB', { weekday: 'short' })} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`

/**
 * The coming break in the working week (normally the weekend) and whether
 * this line will last through it. It will not when it reaches its maximum
 * before work starts again, even after an ordinary split down to its usual
 * target on the way. Then it needs a weekend split on the last working day:
 * everything taken off but the remnants, and a start low enough to peak no
 * sooner than the end of the first working day back.
 *
 * Null when there is no break within a week, or the line is not in culture.
 */
export function weekendPlan(line: CultureLine, log: CultureLog[], now: Date, hours: WorkingHours = DEFAULT_WORKING_HOURS): WeekendPlan | null {
  if (line.status !== 'active' || line.deleted_at || !hours.days.length) return null
  const { from, until, fallback } = labDay(hours)
  // The last working day before a day off, from today on.
  let fri: Date | null = null
  for (let i = 0; i < 7; i++) {
    const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() + i, 12)
    const next = new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1, 12)
    if (isWorkDay(d, hours) && !isWorkDay(next, hours)) {
      fri = d
      break
    }
  }
  if (!fri) return null
  const back = new Date(fri)
  do back.setDate(back.getDate() + 1)
  while (!isWorkDay(back, hours))
  const resumeAt = at(back, from)
  const lastsUntil = new Date(resumeAt.getTime() + REMIND_HOURS_BEFORE * 3_600_000)
  const day = localDay(fri)
  const splitAt = new Date(Math.max(at(fri, fallback).getTime(), now.getTime()))

  const deadline = splitDeadline(line, log, now)
  const rate = deadline.state === 'due' ? deadline.rate : growthPer48h(growthCurve(log))
  const max = line.max_parasitaemia
  const target = max && rate && rate > 1 ? floor2(Math.min(max / rate ** ((at(back, until).getTime() - splitAt.getTime()) / 3_600_000 / 48), 100)) : null
  const plan = (needed: boolean, why: string): WeekendPlan => ({ day, resumeAt, needed, target, why })

  if (deadline.state !== 'due') return plan(false, deadline.why)
  // Ordinary splits down to the usual target until Friday, as the care plan
  // would do them: when would the culture next reach its maximum?
  const usual = line.target_parasitaemia
  const lasts = usual && rate && rate > 1 && max && usual < max ? (48 * Math.log(max / usual)) / Math.log(rate) : null
  let peak = deadline.at
  for (let i = 0; i < 7 && lasts !== null && localDay(splitReminderAt(peak, hours)) < day; i++) peak = new Date(Math.max(splitReminderAt(peak, hours).getTime(), now.getTime()) + lasts * 3_600_000)
  if (localDay(splitReminderAt(peak, hours)) < day) return plan(false, 'It needs an ordinary split first. Set its usual target count in Details to see whether it then lasts the weekend.')
  if (peak >= lastsUntil)
    return plan(false, `Lasts until ${short(resumeAt)} without a weekend split.`)
  if (lasts !== null && splitAt.getTime() + lasts * 3_600_000 >= lastsUntil.getTime())
    return plan(false, `An ordinary split on ${short(splitAt).slice(0, 3)} down to ${usual} % lasts until ${short(resumeAt)}.`)
  return plan(
    true,
    `It would reach its maximum of ${max} % around ${short(peak)}, before work starts again ${short(resumeAt)}.${target ? ` Start it from about ${target} % so it peaks no sooner than ${short(at(back, until))}.` : ''}`,
  )
}

// ------------------------------------------------------------------ the week

/**
 * The care a line needs from today for `days` days. Blood and medium follow
 * the line's intervals from the last time each was given; a split counts as
 * both and fresh blood counts as a medium change, the same rules as
 * cultureDue(). Anything overdue lands on today. The split comes from the
 * deadline above, on the day its reminder falls, when there is one.
 */
export function carePlan(line: CultureLine, log: CultureLog[], today: string, now: Date, days = CARE_DAYS, hours: WorkingHours = DEFAULT_WORKING_HOURS): CareItem[] {
  if (line.status !== 'active' || line.deleted_at) return []
  const out: CareItem[] = []
  const item = (kind: CareKind, day: string, due: string): CareItem => ({
    lineId: line.id,
    lineName: line.name,
    kind,
    day,
    overdueSince: due < today ? due : null,
    movedFrom: due > day ? due : null,
  })
  // The working day for a job due on `due`: the one before a day off,
  // unless it was done that day, when it waits for the next working day.
  const on = (due: string, last: string | null) => workdayFor(due, today, hours.days, last)

  let lastBlood = lastDayOf(log, GIVES_BLOOD) ?? line.thawed_on
  let lastMedium = lastDayOf(log, GIVES_MEDIUM) ?? line.thawed_on
  const every = (n: number | null) => (n && n > 0 ? Math.round(n) : null)
  const bloodEvery = every(line.blood_every_days)
  const mediumEvery = every(line.medium_every_days)
  const deadline = splitDeadline(line, log, now)
  // The split goes on the day of its reminder, not of the deadline: a culture
  // that peaks at 05:00 on Friday is split on Thursday afternoon, and one
  // that peaks on the weekend is split on Friday.
  let splitDay = deadline.state === 'due' ? dayOf(deadline.reachedAlready ? deadline.at : splitReminderAt(deadline.at, hours)) : null
  const splitDue = deadline.state === 'due' ? dayOf(deadline.at) : null
  // When the line will not last through the weekend, Friday's job is a
  // weekend split, which also counts as its blood and medium.
  const weekend = weekendPlan(line, log, now, hours)
  const end = addDays(today, days - 1)

  for (let d = today; d <= end; d = addDays(d, 1)) {
    if (weekend?.needed && weekend.day === d) {
      out.push(item('weekend', d, splitDay && splitDay < d ? splitDay : d))
      lastBlood = lastMedium = d
      splitDay = null
      continue
    }
    if (splitDay && splitDay <= d) {
      // Overdue from the day it was meant to be done; brought forward from the day it peaks.
      out.push({ ...item('split', d, splitDay), movedFrom: splitDue && splitDue > d && !isWorkDay(new Date(`${splitDue}T12:00:00`), hours) ? splitDue : null })
      lastBlood = lastMedium = d
      splitDay = null
      continue
    }
    const bloodDue = lastBlood && bloodEvery ? addDays(lastBlood, bloodEvery) : null
    if (bloodDue && on(bloodDue, lastBlood) <= d) {
      out.push(item('blood', d, bloodDue))
      lastBlood = lastMedium = d
      continue
    }
    const mediumDue = lastMedium && mediumEvery ? addDays(lastMedium, mediumEvery) : null
    if (mediumDue && on(mediumDue, lastMedium) <= d) {
      out.push(item('medium', d, mediumDue))
      lastMedium = d
    }
  }
  return out
}

/** Every active line's care for the coming week, by day then name. */
export function careWeek(lines: CultureLine[], logs: CultureLog[], today: string, now: Date, days = CARE_DAYS, hours: WorkingHours = DEFAULT_WORKING_HOURS): CareItem[] {
  const byLine = new Map<string, CultureLog[]>()
  for (const e of logs) if (!e.deleted_at) byLine.set(e.line_id, [...(byLine.get(e.line_id) ?? []), e])
  const all = lines.flatMap((l) => carePlan(l, (byLine.get(l.id) ?? []).sort((a, b) => a.at.localeCompare(b.at)), today, now, days, hours))
  const order: CareKind[] = ['weekend', 'split', 'blood', 'medium']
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
export function splitReminderEvent(line: CultureLine, log: CultureLog[], now: Date, hours: WorkingHours = DEFAULT_WORKING_HOURS): CalendarEvent | null {
  const deadline = splitDeadline(line, log, now)
  if (deadline.state !== 'due') return null
  const at = splitReminderAt(deadline.at, hours)
  at.setMinutes(at.getMinutes() - (at.getMinutes() % 15), 0, 0)
  // On the day before the weekend, the reminder is for the weekend split.
  const weekend = weekendPlan(line, log, now, hours)
  if (weekend?.needed && weekend.day === dayOf(at))
    return {
      id: splitEventId(line.id),
      project_id: line.project_id,
      experiment_ref: null,
      kind: 'culture',
      title: `Weekend split ${line.name}`,
      day: dayOf(at),
      time: hhmm(at),
      minutes: 30,
      rrule: null,
      exdates: [],
      notes: `${weekend.why} Take off all blood and medium, leave the remnants in the dish, and top up with fresh blood and medium.`,
      deleted_at: null,
    }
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
