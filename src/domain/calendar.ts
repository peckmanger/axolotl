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
import { clock, dayIndex, type Timeline } from './schedule'
import { newTask, type Task } from './tasks'
import type { WorkingHours } from './workingHours'
import { workDayOnOrBefore } from './workTime'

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

/** To-dos the planner makes. Re-planning replaces the open ones and leaves ticked ones alone. */
const MADE_TASK = /^(Book |Get ready for )/

export interface PlannedExperiment {
  id: string
  code: string
  name: string
  project_id: string | null
  planned_date: string | null
}

/**
 * The calendar entries and to-dos for an experiment, from its timeline: one
 * entry per protocol day, at the time the timeline says and as long as the
 * hands-on work that day. Kit to book is a to-do on the day to book it, not an
 * entry, because booking is something you do, not somewhere you are.
 *
 * Everything this made before for the same experiment comes back as
 * `replaces` / `retire`, so the caller can take it away first and re-planning
 * stays idempotent. To-dos already ticked off are kept and not made again.
 */
export function planExperiment(
  experiment: PlannedExperiment,
  timeline: Timeline,
  existing: CalendarEvent[] = [],
  opts: {
    tasks?: Task[]
    /** Kit the protocols ask for; `protocol` is the index in the timeline. */
    equipment?: { name: string; leadDays: number; protocol: number }[]
    remindDaysBefore?: number
    /** Working hours: a to-do that would fall on a day off moves to the working day before. */
    hours?: WorkingHours
    /**
     * A booking that lands on a day off: move it to the working day before,
     * leave it where it falls, or 'ask' — leave it, and report it in
     * `weekend` so the page can put the question (V2.10.0).
     */
    weekend?: 'move' | 'keep' | 'ask'
  } = {},
): { events: CalendarEvent[]; replaces: CalendarEvent[]; tasks: Task[]; retire: Task[]; weekend: { title: string; falls: string; moveTo: string }[] } {
  const replaces = existing.filter((e) => e.experiment_ref === experiment.id && !e.deleted_at)
  const mine = (opts.tasks ?? []).filter((t) => t.experiment_ref === experiment.id && !t.deleted_at && MADE_TASK.test(t.title))
  const retire = mine.filter((t) => !t.done)
  const ticked = new Set(mine.filter((t) => t.done).map((t) => `${t.title}|${t.due}`))
  const weekend: { title: string; falls: string; moveTo: string }[] = []
  if (!experiment.planned_date) return { events: [], replaces, tasks: [], retire, weekend }

  const base = experiment.planned_date
  const head = `${showCode(experiment.code)} ${experiment.name}`
  const several = new Set(timeline.days.map((d) => d.protocol)).size > 1
  const days = timeline.days.length ? timeline.days : [{ protocol: 0, protocolName: '', label: '', dayNo: 1, start: 600, workEnd: 600, end: 600 }]
  const events = days.map((d) => {
    const length = d.workEnd - d.start
    return newEvent([head, several ? d.protocolName : '', d.label].filter(Boolean).join(' · '), addDays(base, dayIndex(d.start)), {
      kind: 'experiment',
      project_id: experiment.project_id,
      experiment_ref: experiment.id,
      time: clock(d.start),
      minutes: length > 0 ? length : null,
    })
  })

  const tasks: Task[] = []
  const mode = opts.weekend ?? 'move'
  const add = (title: string, when: string) => {
    const earlier = opts.hours ? workDayOnOrBefore(when, opts.hours) : when
    const moved = earlier !== when
    const due = moved && mode !== 'move' ? when : earlier
    // Already ticked off, or already on the list: nothing to add and nothing
    // to ask about.
    if (ticked.has(`${title}|${due}`) || tasks.some((t) => t.title === title && t.due === due)) return
    if (moved && mode !== 'move') weekend.push({ title, falls: when, moveTo: earlier })
    tasks.push(newTask(title, experiment.project_id, due, experiment.id))
  }
  for (const e of opts.equipment ?? []) {
    const first = days.find((d) => d.protocol === e.protocol) ?? days[0]
    add(`Book ${e.name} · ${showCode(experiment.code)}`, addDays(base, dayIndex(first.start) - Math.max(0, e.leadDays)))
  }
  if (opts.remindDaysBefore) add(`Get ready for ${head}`, addDays(base, -opts.remindDaysBefore))
  return { events, replaces, tasks, retire, weekend }
}

// ------------------------------------------------------------------ views

/** The six Monday-first weeks a month view shows for the month `day` is in. */
export function monthGrid(day: string): string[] {
  const first = `${day.slice(0, 8)}01`
  const start = weekOf(first)[0]
  return Array.from({ length: 42 }, (_, i) => addDays(start, i))
}

/** Minutes from midnight for an entry's time, or null for all day. */
export const startMinute = (e: CalendarEvent): number | null => {
  if (!e.time) return null
  const [h, m] = e.time.split(':').map(Number)
  return h * 60 + (m || 0)
}

/** How long an entry is drawn: its length, or an hour when it has none. */
export const drawnMinutes = (e: CalendarEvent) => (e.minutes && e.minutes > 0 ? e.minutes : 60)

export interface Placed {
  event: CalendarEvent
  start: number
  end: number
  /** Which lane, and how many lanes its cluster of overlapping entries needs. */
  lane: number
  lanes: number
}

/**
 * Lays one day's timed entries out side by side where they overlap, the way
 * a paper diary would: each cluster of overlapping entries shares the width.
 * An entry running past midnight is cut at the end of the day.
 */
export function layoutDay(events: CalendarEvent[]): Placed[] {
  const timed = events
    .map((event) => ({ event, start: startMinute(event) }))
    .filter((x): x is { event: CalendarEvent; start: number } => x.start !== null)
    .map((x) => ({ ...x, end: Math.min(24 * 60, x.start + drawnMinutes(x.event)) }))
    .sort((a, b) => a.start - b.start || b.end - a.end)
  const out: Placed[] = []
  let cluster: Placed[] = []
  let clusterEnd = -1
  const close = () => {
    const lanes = Math.max(1, ...cluster.map((p) => p.lane + 1))
    for (const p of cluster) p.lanes = lanes
    out.push(...cluster)
    cluster = []
  }
  for (const x of timed) {
    if (x.start >= clusterEnd && cluster.length) close()
    const busy = new Set(cluster.filter((p) => p.end > x.start).map((p) => p.lane))
    let lane = 0
    while (busy.has(lane)) lane++
    cluster.push({ ...x, lane, lanes: 1 })
    clusterEnd = Math.max(clusterEnd, x.end)
  }
  if (cluster.length) close()
  return out
}
