// How long things take, and when they happen.
//
// A protocol is walked step by step with a clock. Each step costs its
// estimate (or its timers, if those are longer, or nothing if nobody has said
// yet); an incubation adds wall-clock waiting after it. A day marker moves the
// clock to that protocol day at its start time (10:00 unless the protocol says
// otherwise), or later if an incubation is still running: a Day 1 that ends at
// 12:30 with 24 h at 37 °C makes Day 2 start at 12:30 the next day.
//
// Times are whole minutes counted from midnight of the experiment's first
// day, so "day offset" and "time of day" are both a division away and there
// are no time zones in it. Turning that into calendar entries is the last
// step, in planExperiment (calendar.ts).

import { groupSteps, stepGroups, stepKey, type Module } from './modules'
import type { WorkingHours } from './workingHours'

export const DEFAULT_START = '10:00'
/** After this, a protocol that follows another waits for the next morning. */
export const LATE = '18:00'
const DAY = 24 * 60

export const toMinutes = (hhmm: string | null | undefined): number | null => {
  const m = /^(\d{1,2}):(\d{2})$/.exec((hhmm ?? '').trim())
  if (!m) return null
  const h = Number(m[1])
  const min = Number(m[2])
  return h < 24 && min < 60 ? h * 60 + min : null
}
export const clock = (minutes: number) => {
  const m = ((Math.round(minutes) % DAY) + DAY) % DAY
  return `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`
}
export const dayIndex = (minutes: number) => Math.floor(minutes / DAY)

/** "1 h 30 min", "2 d 4 h", "45 min". For estimates, so seconds are dropped. */
export function formatMinutes(total: number): string {
  const t = Math.max(0, Math.round(total))
  const d = Math.floor(t / DAY)
  const h = Math.floor((t % DAY) / 60)
  const m = t % 60
  const bits = [d && `${d} d`, h && `${h} h`, m && `${m} min`].filter(Boolean)
  return bits.length ? bits.join(' ') : '0 min'
}

/**
 * Reads "90", "1.5 h", "1h 30", "1:30", "45 min", "2 d" as minutes. Empty or
 * unreadable gives null, which means "no estimate".
 */
export function parseMinutes(text: string): number | null {
  const s = text.trim().toLowerCase().replace(',', '.')
  if (!s) return null
  const colon = /^(\d+):(\d{1,2})$/.exec(s)
  if (colon) return Number(colon[1]) * 60 + Number(colon[2])
  if (/^\d+(\.\d+)?$/.test(s)) return Math.round(Number(s))
  const re = /(\d+(?:\.\d+)?)\s*(days?|d|hours?|hrs?|h|minutes?|mins?|m|seconds?|secs?|s)?\s*/y
  let total = 0
  let last = ''
  let i = 0
  while (i < s.length) {
    re.lastIndex = i
    const m = re.exec(s)
    if (!m || !m[0]) return null
    const n = Number(m[1])
    // A bare number after hours is minutes ("1 h 30"), after days is hours.
    const u = m[2] ?? (last === 'h' ? 'm' : last === 'd' ? 'h' : 'm')
    last = u[0]
    total += u[0] === 'd' ? n * DAY : u[0] === 'h' ? n * 60 : u[0] === 's' ? n / 60 : n
    i = re.lastIndex
  }
  return Math.round(total)
}

// ------------------------------------------------------------------ steps

/** The incubation module, read structurally so this file does not depend on the editor that makes it. */
interface IncubationLike {
  type: 'incubation'
  seconds?: number
  incubator?: string
  temperature?: string
}
const incubation = (m: { type: string }): IncubationLike | null => (m.type === 'incubation' ? (m as unknown as IncubationLike) : null)

export interface StepCost {
  /** Hands-on time: what was written as the step's estimate. Timers are not in it. */
  active: number
  /** Timers in the step: on the clock after the hands-on part, but nobody is busy. */
  timer: number
  /** Waiting after it: incubations. */
  wait: number
  /** What the waiting is, for the timeline ("37 °C · Incubator 2"). */
  waitLabel: string
  /** True when someone wrote an estimate or the step has a timer or incubation. */
  known: boolean
}

export const moduleEstimate = (m: Module): number | null => {
  const v = (m as { estimateMinutes?: unknown }).estimateMinutes
  return typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : null
}

/** How far the step is moved from its natural start (see Base.shiftMinutes). */
export const stepShift = (modules: Module[]): number => {
  const v = (modules[0] as { shiftMinutes?: unknown } | undefined)?.shiftMinutes
  return typeof v === 'number' && Number.isFinite(v) ? Math.round(v) : 0
}

export function stepCost(modules: Module[]): StepCost {
  let manual = 0
  let hasManual = false
  let timers = 0
  let wait = 0
  const waits: string[] = []
  for (const m of modules) {
    const e = moduleEstimate(m)
    if (e !== null) (manual += e), (hasManual = true)
    if (m.type === 'timer') timers += Math.max(0, Number(m.seconds) || 0) / 60
    const inc = incubation(m)
    if (inc) {
      wait += Math.max(0, Number(inc.seconds) || 0) / 60
      const where = [inc.temperature, inc.incubator].filter((x) => x && String(x).trim()).join(' · ')
      waits.push(where || 'Incubation')
    }
  }
  return {
    active: Math.round(manual),
    timer: Math.round(timers),
    wait: Math.round(wait),
    waitLabel: waits.join(', '),
    known: hasManual || timers > 0 || wait > 0,
  }
}

/** The protocol's own start for its first day, set in the builder ("Starts at"). */
export function protocolStart(modules: Module[]): string | null {
  const first = modules[0]
  if (!first) return null
  if (first.type === 'day') return toMinutes(first.start) !== null ? first.start!.padStart(5, '0') : null
  const v = (first as { dayStart?: unknown }).dayStart
  return typeof v === 'string' && toMinutes(v) !== null ? v.padStart(5, '0') : null
}

/**
 * Sets (or clears, with null) when the protocol's first day starts: on the
 * first day marker when the protocol opens with one, else on its first module.
 * Any stray copy further down (a moved step took it along) is dropped.
 */
export function setProtocolStart(modules: Module[], hhmm: string | null): Module[] {
  return modules.map((m, i) => {
    const copy = { ...m } as Module
    delete copy.dayStart
    if (i !== 0) return copy
    if (copy.type === 'day') {
      if (hhmm) copy.start = hhmm
      else delete copy.start
    } else if (hhmm) copy.dayStart = hhmm
    return copy
  })
}

/** Keeps the protocol start on the first module after steps were moved around. */
export function keepProtocolStart(modules: Module[]): Module[] {
  const stray = modules.findIndex((m, i) => i > 0 && (m as { dayStart?: unknown }).dayStart !== undefined)
  if (stray < 0) return modules
  const hhmm = protocolStart(modules) ?? (modules[stray].dayStart as string)
  return setProtocolStart(modules, hhmm)
}

/** A `{{Time 09:00}}` (or `#Time 09:00`) at the start of a day sets that day's start. */
export function timeToken(modules: Module[]): string | null {
  for (const m of modules) {
    const body = m.type === 'text' ? m.body : m.type === 'callout' ? m.body : ''
    const hit = /(?:\{\{\s*Time\s+(?:\+\d+d\s+)?|#Time\s+)(\d{1,2}:\d{2})/i.exec(body)
    if (hit && toMinutes(hit[1]) !== null) return hit[1].padStart(5, '0')
  }
  return null
}

// ------------------------------------------------------------------ timeline

export interface TimelineItem {
  /** Hands-on work, a running timer, or an incubation. */
  kind: 'step' | 'timer' | 'wait'
  /** Step number within its protocol, counting from 1. */
  step: number
  stepKey: string
  label: string
  start: number
  minutes: number
  /** False when the step has no estimate yet (it takes no room on the timeline). */
  known: boolean
  protocol: number
  /** Index into Timeline.days. */
  day: number
  /** Where the step would start if it had not been moved, and how far it was (steps only). */
  natural?: number
  shift?: number
  /** Earliest the step may be moved to: the start of the step before it, or of its day. */
  floor?: number
}

export interface TimelineDay {
  protocol: number
  protocolName: string
  /** The protocol's own word for it: "Day 2", "Harvest". Empty when the protocol has no markers. */
  label: string
  dayNo: number
  start: number
  /** End of the hands-on work that day. An incubation left running overnight is not included. */
  workEnd: number
  /** End including anything still incubating, which is when the next day can start at the earliest. */
  end: number
}

export interface Timeline {
  items: TimelineItem[]
  days: TimelineDay[]
  start: number
  end: number
  /** Steps nobody has estimated yet. */
  unknown: number
}

export interface ProtocolInput {
  name: string
  modules: Module[]
}

const firstStepModules = (groups: ReturnType<typeof groupSteps>, from: number) => {
  const g = groups[from]
  return g && g.modules[0].type !== 'day' ? g.modules : []
}

/**
 * One protocol on the clock, starting no earlier than `at` (minutes from the
 * first day's midnight). The protocol's first day falls on the day `at` is on.
 */
export function protocolTimeline(p: ProtocolInput, at: number, index = 0, defaultStart = DEFAULT_START): Timeline {
  const groups = stepGroups(p.modules)
  const markers = p.modules.filter((m) => m.type === 'day')
  const firstIsMarker = groups[0]?.modules[0].type === 'day'
  // Steps before the first marker belong to the day before it (Day 2 → Day 1),
  // or to Day 1 when there are no markers at all.
  const implicit = markers.length ? (markers[0].type === 'day' ? markers[0].day : 1) - 1 : 1
  const baseNo = firstIsMarker && markers[0].type === 'day' ? markers[0].day : implicit
  const baseDay = dayIndex(at)
  const fallback = toMinutes(defaultStart) ?? 600

  const items: TimelineItem[] = []
  const days: TimelineDay[] = []
  // `cursor` is when everything so far is done (the next step's natural
  // start); `lastStart` stops a moved step from jumping ahead of the one before.
  let cursor = at
  let lastStart = at
  let step = 0
  let unknown = 0

  const openDay = (label: string, dayNo: number, startTime: number | null, first: boolean) => {
    const earliest = (baseDay + dayNo - baseNo) * DAY + (startTime ?? fallback)
    cursor = Math.max(first ? at : cursor, earliest)
    lastStart = cursor
    days.push({ protocol: index, protocolName: p.name, label, dayNo, start: cursor, workEnd: cursor, end: cursor })
  }

  if (!firstIsMarker) openDay('', implicit, toMinutes(protocolStart(p.modules) ?? timeToken(firstStepModules(groups, 0))), true)

  groups.forEach((g, gi) => {
    const first = g.modules[0]
    if (first.type === 'day') {
      const own = toMinutes((first as { start?: string }).start) ?? toMinutes(timeToken(firstStepModules(groups, gi + 1)))
      openDay(first.label || `Day ${first.day}`, first.day, own, days.length === 0)
      return
    }
    step++
    const cost = stepCost(g.modules)
    if (!cost.known) unknown++
    const d = days.length - 1
    const label = stepLabel(g.modules)
    const key = stepKey(first)
    const floor = Math.max(days[d].start, lastStart)
    const natural = cursor
    const start = Math.max(floor, natural + stepShift(g.modules))
    const base = { step, stepKey: key, protocol: index, day: d }
    items.push({ ...base, kind: 'step', label, start, minutes: cost.active, known: cost.known, natural, shift: start - natural, floor })
    let t = start + cost.active
    if (cost.timer) {
      items.push({ ...base, kind: 'timer', label: timerLabel(g.modules), start: t, minutes: cost.timer, known: true })
      t += cost.timer
    }
    days[d].workEnd = Math.max(days[d].workEnd, t)
    if (cost.wait) {
      items.push({ ...base, kind: 'wait', label: cost.waitLabel, start: t, minutes: cost.wait, known: true })
      t += cost.wait
    }
    lastStart = start
    cursor = Math.max(cursor, t)
    days[d].end = Math.max(days[d].end, t)
  })

  // A day that only waits (or is empty) still ends where its clock ends.
  for (const d of days) d.end = Math.max(d.end, d.workEnd)
  return { items, days, start: days[0]?.start ?? at, end: cursor, unknown }
}

function timerLabel(modules: Module[]): string {
  const names = modules.flatMap((m) => (m.type === 'timer' ? [m.label?.trim() || 'Timer'] : []))
  return names.join(', ') || 'Timer'
}

function stepLabel(modules: Module[]): string {
  for (const m of modules) {
    if (m.title?.trim()) return m.title.trim()
    switch (m.type) {
      case 'text': {
        const line = m.body.split('\n').find((l) => l.trim())
        if (line) return line.replace(/\{\{([^}]*)\}\}/g, '$1').replace(/[*_#>-]/g, '').trim().slice(0, 80)
        break
      }
      case 'timer':
        return m.label || 'Timer'
      case 'reagent':
        if (m.name) return m.name
        break
      case 'equipment':
        if (m.name) return m.name
        break
      case 'checklist':
        if (m.items[0]?.trim()) return m.items[0].trim()
        break
    }
    if (incubation(m)) return 'Incubate'
  }
  return 'Step'
}

export type Layout = 'sequence' | 'parallel'

/**
 * Several protocols for one experiment. In sequence each starts when the one
 * before it is done (the next morning if that is after 18:00); in parallel
 * they all start together.
 */
export function experimentTimeline(protocols: ProtocolInput[], layout: Layout = 'sequence', startTime: string | null = null, hours?: Pick<WorkingHours, 'start' | 'end'>): Timeline {
  // The working day from Settings, when the caller has it; else 10:00 to 18:00.
  const dayStart = toMinutes(hours?.start) !== null ? hours!.start : DEFAULT_START
  const late = toMinutes(hours?.end) !== null ? hours!.end : LATE
  // Without a start time of its own, the experiment starts when its first
  // protocol says (its "Starts at", else the working day's start), so begin at midnight.
  const start = toMinutes(startTime) ?? 0
  const out: Timeline = { items: [], days: [], start, end: start, unknown: 0 }
  let at = start
  protocols.forEach((p, i) => {
    const t = protocolTimeline(p, layout === 'parallel' ? start : at, i, startTime ?? dayStart)
    out.items.push(...t.items.map((x) => ({ ...x, day: x.day + out.days.length })))
    out.days.push(...t.days)
    out.unknown += t.unknown
    out.end = Math.max(out.end, t.end)
    if (layout === 'sequence') at = nextStart(t.end, dayStart, late)
  })
  out.start = out.days.length ? Math.min(...out.days.map((d) => d.start)) : start
  return out
}

/** Where the next protocol in a sequence starts: straight on, unless it is late or before the morning. */
export function nextStart(end: number, defaultStart = DEFAULT_START, late = LATE): number {
  const t = end - dayIndex(end) * DAY
  const morning = toMinutes(defaultStart)!
  if (t >= (toMinutes(late) ?? toMinutes(LATE)!)) return (dayIndex(end) + 1) * DAY + morning
  if (t < morning) return dayIndex(end) * DAY + morning
  return end
}

/** Merges [start, end) intervals and adds up how long they cover. */
function covered(spans: [number, number][]): number {
  const sorted = spans.filter(([a, b]) => b > a).sort((x, y) => x[0] - y[0])
  let total = 0
  let from = -Infinity
  let to = -Infinity
  for (const [a, b] of sorted) {
    if (a > to) {
      if (to > from) total += to - from
      ;[from, to] = [a, b]
    } else to = Math.max(to, b)
  }
  if (to > from) total += to - from
  return total
}

/**
 * Total hands-on time, all protocols and days. Timers and incubations are not
 * in it, and two steps worked side by side count once for the time they share.
 */
export const workMinutes = (t: Timeline) => covered(t.items.filter((i) => i.kind === 'step').map((i) => [i.start, i.start + i.minutes]))

/** Time spent on timers and incubations while nothing is being done by hand. */
export const waitMinutes = (t: Timeline) => {
  const all = covered(t.items.map((i) => [i.start, i.start + i.minutes]))
  return Math.max(0, all - workMinutes(t))
}

// ------------------------------------------------------------------ lunch

export const LUNCH_FROM = '11:00'
export const LUNCH_TO = '14:00'
export const LUNCH_MIN = 30
const LUNCH_MAX = 60

export interface Lunch {
  /** Day index (0 = the first day). */
  day: number
  /** The suggested break, or null when there is no 30 min gap for one. */
  start: number | null
  minutes: number
  /** True when the break sits in a timer or an incubation, rather than after the work. */
  during: boolean
}

/**
 * A lunch break for every day whose hands-on work reaches into 11:00–14:00:
 * the best gap of at least 30 minutes in that window with nothing to do by
 * hand. A gap during a timer or incubation is preferred; the first one wins
 * among equals. Days that are done before 11:00 or start after 14:00 need none.
 */
export function lunchBreaks(t: Timeline, from = LUNCH_FROM, to = LUNCH_TO, min = LUNCH_MIN): Lunch[] {
  const lo = toMinutes(from) ?? 660
  const hi = toMinutes(to) ?? 840
  const out: Lunch[] = []
  const dayNos = [...new Set(t.items.filter((i) => i.kind === 'step').map((i) => dayIndex(i.start)))].sort((a, b) => a - b)
  for (const d of dayNos) {
    const midnight = d * DAY
    const steps = t.items.filter((i) => i.kind === 'step' && i.minutes > 0 && dayIndex(i.start) === d).map((i) => [i.start - midnight, i.start - midnight + i.minutes] as [number, number])
    const waits = t.items.filter((i) => i.kind !== 'step' && i.minutes > 0 && i.start < midnight + DAY && i.start + i.minutes > midnight).map((i) => [i.start - midnight, i.start - midnight + i.minutes] as [number, number])
    if (!steps.length) continue
    const first = Math.min(...steps.map((s) => s[0]))
    const last = Math.max(...steps.map((s) => s[1]))
    if (last <= lo || first >= hi) continue
    // Free stretches of the window: everything not covered by hands-on work.
    const gaps: [number, number][] = []
    let at = lo
    for (const [a, b] of [...steps].sort((x, y) => x[0] - y[0])) {
      if (b <= at) continue
      if (a > at) gaps.push([at, Math.min(a, hi)])
      at = Math.max(at, b)
      if (at >= hi) break
    }
    if (at < hi) gaps.push([at, hi])
    let best: Lunch | null = null
    let bestScore = -1
    for (const [a, b] of gaps) {
      if (b - a < min) continue
      // Prefer the part of the gap that is spent waiting anyway.
      const inWait = waits.map(([x, y]) => [Math.max(a, x), Math.min(b, y)] as [number, number]).filter(([x, y]) => y - x >= min)
      const pick = inWait.sort((x, y) => y[1] - y[0] - (x[1] - x[0]))[0]
      const [s, e] = pick ?? [a, b]
      const score = (pick ? 10_000 : 0) + Math.min(e - s, LUNCH_MAX)
      if (score > bestScore) {
        bestScore = score
        best = { day: d, start: midnight + s, minutes: Math.min(e - s, LUNCH_MAX), during: !!pick }
      }
    }
    out.push(best ?? { day: d, start: null, minutes: 0, during: false })
  }
  return out
}
