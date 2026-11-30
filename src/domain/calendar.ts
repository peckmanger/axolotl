// The calendar: what is planned, as opposed to what was done.
//
// A recurring event is one record plus a rule, not a row per occurrence, so
// changing "every Tuesday" changes every Tuesday. A single occurrence can be
// cancelled, which is kept as an exception date on the same record — the same
// shape iCalendar uses, and the reason the rule and its exceptions have to
// travel together.
//
// Dates here are plain `YYYY-MM-DD` local days, not instants. A lab day is a
// day wherever you are, and an experiment planned for the 3rd should not slide
// to the 2nd because the laptop crossed a time zone.

import { showCode } from './codes'

export type EventKind = 'experiment' | 'culture' | 'booking' | 'reminder' | 'event'

export const EVENT_KINDS: { id: EventKind; label: string; colour: string }[] = [
  { id: 'experiment', label: 'Experiment', colour: '#2f6fed' },
  { id: 'culture', label: 'Culture', colour: '#00a9cc' },
  { id: 'booking', label: 'Booking', colour: '#8a6d3b' },
  { id: 'reminder', label: 'Reminder', colour: '#7b5cff' },
  { id: 'event', label: 'Other', colour: '#6e6e6e' },
]

export const kindInfo = (k: string) => EVENT_KINDS.find((x) => x.id === k) ?? EVENT_KINDS[EVENT_KINDS.length - 1]

export interface CalendarEvent {
  id: string
  project_id: string | null
  /** The experiment or run this was planned for, when something created it. */
  experiment_ref: string | null
  kind: EventKind
  title: string
  /** Local day, YYYY-MM-DD. */
  day: string
  /** Local time, HH:MM, or null for an all-day entry. */
  time: string | null
  minutes: number | null
  rrule: string | null
  /** Occurrences cancelled one at a time, as local days. */
  exdates: string[]
  notes: string | null
  deleted_at?: string | null
}

// ------------------------------------------------------------------ days

export const dayOf = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
export const today = (now = new Date()) => dayOf(now)
/** A local Date at midday, so daylight saving can never move the day. */
export const dateOf = (day: string) => new Date(`${day}T12:00:00`)
export const addDays = (day: string, n: number) => {
  const d = dateOf(day)
  d.setDate(d.getDate() + n)
  return dayOf(d)
}
export const weekdayOf = (day: string) => dateOf(day).getDay()
/** Monday-first week containing `day`. */
export const weekOf = (day: string) => {
  const back = (weekdayOf(day) + 6) % 7
  const start = addDays(day, -back)
  return Array.from({ length: 7 }, (_, i) => addDays(start, i))
}
export const addMonths = (day: string, n: number) => {
  const d = dateOf(day)
  const wanted = d.getMonth() + n
  d.setDate(1)
  d.setMonth(wanted)
  const last = new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate()
  d.setDate(Math.min(Number(day.slice(8, 10)), last))
  return dayOf(d)
}

// ------------------------------------------------------------------ rules

export type Freq = 'DAILY' | 'WEEKLY' | 'MONTHLY'
export interface Rule {
  freq: Freq
  interval: number
  /** Weekly only: 0 = Sunday, as JavaScript counts. Empty means "the start day". */
  byday: number[]
  count: number | null
  until: string | null
}

const DAY_CODES = ['SU', 'MO', 'TU', 'WE', 'TH', 'FR', 'SA']
export const DAY_LABELS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']

export function parseRule(rrule: string | null): Rule | null {
  if (!rrule?.trim()) return null
  const parts = Object.fromEntries(
    rrule
      .split(';')
      .map((p) => p.split('='))
      .filter((p) => p.length === 2)
      .map(([k, v]) => [k.trim().toUpperCase(), v.trim()]),
  )
  const freq = parts.FREQ?.toUpperCase()
  if (freq !== 'DAILY' && freq !== 'WEEKLY' && freq !== 'MONTHLY') return null
  const interval = Number(parts.INTERVAL ?? 1)
  return {
    freq,
    interval: Number.isFinite(interval) && interval > 0 ? Math.floor(interval) : 1,
    byday: (parts.BYDAY ?? '')
      .split(',')
      .map((c) => DAY_CODES.indexOf(c.trim().toUpperCase()))
      .filter((i) => i >= 0),
    count: parts.COUNT ? Number(parts.COUNT) : null,
    until: parts.UNTIL || null,
  }
}

export function formatRule(r: Rule | null): string | null {
  if (!r) return null
  const bits = [`FREQ=${r.freq}`]
  if (r.interval > 1) bits.push(`INTERVAL=${r.interval}`)
  if (r.freq === 'WEEKLY' && r.byday.length) bits.push(`BYDAY=${r.byday.map((i) => DAY_CODES[i]).join(',')}`)
  if (r.count) bits.push(`COUNT=${r.count}`)
  else if (r.until) bits.push(`UNTIL=${r.until}`)
  return bits.join(';')
}

/** "Every 2 weeks on Mon, Wed, until 31 Jan 2027" — for the card, not the file. */
export function describeRule(rrule: string | null): string {
  const r = parseRule(rrule)
  if (!r) return 'Once'
  const unit = r.freq === 'DAILY' ? 'day' : r.freq === 'WEEKLY' ? 'week' : 'month'
  const every = r.interval === 1 ? `Every ${unit}` : `Every ${r.interval} ${unit}s`
  const on = r.freq === 'WEEKLY' && r.byday.length ? ` on ${r.byday.map((i) => DAY_LABELS[i]).join(', ')}` : ''
  const end = r.count ? `, ${r.count} times` : r.until ? `, until ${r.until}` : ''
  return every + on + end
}

/** How many occurrences to look ahead before giving up on an endless rule. */
const LIMIT = 500

/**
 * The days this event falls on within [from, to]. One record, many days;
 * cancelled days are left out.
 */
export function occurrences(e: CalendarEvent, from: string, to: string): string[] {
  const skip = new Set(e.exdates)
  const keep = (d: string) => d >= from && d <= to && !skip.has(d)
  const r = parseRule(e.rrule)
  if (!r) return keep(e.day) ? [e.day] : []

  const out: string[] = []
  let taken = 0
  if (r.freq === 'WEEKLY' && r.byday.length) {
    // Walk week by week, taking the chosen weekdays in each.
    const monday = weekOf(e.day)[0]
    for (let w = 0; w < LIMIT; w++) {
      const start = addDays(monday, w * 7 * r.interval)
      if (start > to && out.length) break
      if (start > to) break
      for (const wd of [...r.byday].sort((a, b) => ((a + 6) % 7) - ((b + 6) % 7))) {
        const d = addDays(start, (wd + 6) % 7)
        if (d < e.day) continue
        if (r.until && d > r.until) return out
        taken++
        if (r.count && taken > r.count) return out
        if (keep(d)) out.push(d)
        if (d > to && out.length) return out
      }
    }
    return out
  }

  for (let i = 0; i < LIMIT; i++) {
    const d = r.freq === 'MONTHLY' ? addMonths(e.day, i * r.interval) : addDays(e.day, i * r.interval * (r.freq === 'WEEKLY' ? 7 : 1))
    if (r.until && d > r.until) break
    taken++
    if (r.count && taken > r.count) break
    if (keep(d)) out.push(d)
    if (d > to) break
  }
  return out
}

/** Every event that falls on one day, in time order, all-day entries first. */
export function eventsOn(events: CalendarEvent[], day: string): CalendarEvent[] {
  return events.filter((e) => occurrences(e, day, day).length > 0).sort((a, b) => (a.time ?? '').localeCompare(b.time ?? '') || a.title.localeCompare(b.title))
}

/** Cancels one occurrence without touching the rest of the series. */
export const cancelOccurrence = (e: CalendarEvent, day: string): CalendarEvent =>
  e.exdates.includes(day) ? e : { ...e, exdates: [...e.exdates, day].sort() }

export const restoreOccurrence = (e: CalendarEvent, day: string): CalendarEvent => ({ ...e, exdates: e.exdates.filter((d) => d !== day) })

// ------------------------------------------------------------------ records

export function toEvent(d: Record<string, unknown>): CalendarEvent {
  const starts = String(d.starts_at ?? '')
  const local = starts ? new Date(starts) : null
  const allDay = d.all_day === true
  return {
    id: String(d.id),
    project_id: (d.project_id as string | null) ?? null,
    experiment_ref: (d.experiment_ref as string | null) ?? null,
    kind: (EVENT_KINDS.some((k) => k.id === d.kind) ? d.kind : 'event') as EventKind,
    title: String(d.title ?? ''),
    day: local ? dayOf(local) : today(),
    time: !allDay && local ? `${String(local.getHours()).padStart(2, '0')}:${String(local.getMinutes()).padStart(2, '0')}` : null,
    minutes: d.minutes == null ? null : Number(d.minutes),
    rrule: (d.rrule as string | null) || null,
    exdates: Array.isArray(d.exdates) ? (d.exdates as unknown[]).map(String) : [],
    notes: (d.notes as string | null) ?? null,
    deleted_at: (d.deleted_at as string | null) ?? null,
  }
}

export function eventRow(e: CalendarEvent) {
  const start = new Date(`${e.day}T${e.time ?? '09:00'}:00`)
  return {
    id: e.id,
    project_id: e.project_id,
    experiment_ref: e.experiment_ref,
    kind: e.kind,
    title: e.title,
    starts_at: start.toISOString(),
    ends_at: e.minutes ? new Date(start.getTime() + e.minutes * 60_000).toISOString() : null,
    all_day: e.time === null,
    minutes: e.minutes,
    rrule: e.rrule,
    exdates: e.exdates,
    notes: e.notes,
    deleted_at: e.deleted_at ?? null,
  }
}

export function newEvent(title: string, day: string, opts: Partial<CalendarEvent> = {}): CalendarEvent {
  return {
    id: crypto.randomUUID(),
    project_id: null,
    experiment_ref: null,
    kind: 'event',
    title: title.trim(),
    day,
    time: null,
    minutes: null,
    rrule: null,
    exdates: [],
    notes: null,
    ...opts,
  }
}

// ------------------------------------------------------------------ planning

/**
 * The entries for an experiment: one for the day itself, and one for each day
 * marker in the protocol it runs, offset from it. A protocol that says
 * "Day 1 … Day 3" plans three days, not one.
 *
 * Existing entries for the same experiment are returned as `replaces`, so the
 * caller can take them away before writing the new ones and re-planning stays
 * idempotent.
 */
export function planExperiment(
  experiment: { id: string; code: string; name: string; project_id: string | null; planned_date: string | null },
  dayLabels: string[],
  existing: CalendarEvent[] = [],
  /** Kit the protocol asks for, booked that many days before the first day. */
  equipment: { name: string; leadDays: number }[] = [],
): { events: CalendarEvent[]; replaces: CalendarEvent[] } {
  const replaces = existing.filter((e) => e.experiment_ref === experiment.id)
  if (!experiment.planned_date) return { events: [], replaces }
  const base = experiment.planned_date
  const labels = dayLabels.length ? dayLabels : ['']
  const events = labels.map((label, i) =>
    newEvent(`${showCode(experiment.code)} ${experiment.name}${label ? ` · ${label}` : ''}`, addDays(base, i), {
      kind: 'experiment',
      project_id: experiment.project_id,
      experiment_ref: experiment.id,
    }),
  )
  for (const e of equipment) {
    events.push(
      newEvent(`Book ${e.name} · ${showCode(experiment.code)}`, addDays(base, -Math.max(0, e.leadDays)), {
        kind: 'booking',
        project_id: experiment.project_id,
        experiment_ref: experiment.id,
      }),
    )
  }
  return { events, replaces }
}
