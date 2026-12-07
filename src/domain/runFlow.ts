// Where a run is in its days: which day each step belongs to, and when the
// next day can start once today's last step is done. Used by experiment mode
// for its "end of the day" screen.

import { groupSteps, type DayModule, type IncubationModule, type Module } from './modules'
import { timeTokens } from './hashCommands'

export interface FlowStep {
  index: number
  /** The day marker's number, or null when the protocol has none before this step. */
  dayNo: number | null
  dayLabel: string | null
  modules: Module[]
}

export const DEFAULT_START = '10:00'

export function flowSteps(modules: Module[]): FlowStep[] {
  const out: FlowStep[] = []
  let day: DayModule | null = null
  for (const g of groupSteps(modules)) {
    const first = g.modules[0]
    if (first.type === 'day') {
      day = first
      continue
    }
    out.push({ index: out.length, dayNo: day ? day.day : null, dayLabel: day ? day.label || `Day ${day.day}` : null, modules: g.modules })
  }
  return out
}

export type Pause =
  | { kind: 'protocol-end' }
  | {
      kind: 'day-end'
      dayLabel: string | null
      nextLabel: string | null
      /** When to carry on. */
      at: Date
      /** Waiting on an incubation, in seconds (0 if none). */
      waitSeconds: number
      /** Where the start time came from. */
      reason: 'incubation' | 'time' | 'default'
    }

const textOf = (m: Module): string[] => (m.type === 'text' || m.type === 'callout' ? [m.body] : m.type === 'checklist' ? m.items : [])

/** Rounds up to the next 5 minutes, so "carry on at 10:03:27" reads as 10:05. */
function roundUp(d: Date): Date {
  const ms = 5 * 60 * 1000
  return new Date(Math.ceil(d.getTime() / ms) * ms)
}

function atClock(base: Date, days: number, hhmm: string): Date {
  const [h, m] = hhmm.split(':').map(Number)
  const d = new Date(base)
  d.setDate(d.getDate() + days)
  d.setHours(h, m, 0, 0)
  return d
}

/**
 * What happens after step `i` is done: nothing special, the end of a day
 * (with when the next one starts), or the end of the protocol.
 *
 * The next day starts at a #Time written in its first step (or one written
 * the day before as "+1d 09:00"), else the start of the working day
 * (10:00 unless Settings → Working hours says otherwise), on
 * the day the markers say (Day 1 → Day 3 is two days later). An incubation in
 * the day's last step can push that later: 24 h at 37 °C started at 15:00
 * means carrying on at 15:00 tomorrow.
 */
export function pauseAfter(modules: Module[], i: number, now: Date = new Date(), defaultStart: string = DEFAULT_START): Pause | null {
  const steps = flowSteps(modules)
  const cur = steps[i]
  if (!cur) return null
  const next = steps[i + 1]
  if (!next) return { kind: 'protocol-end' }
  if (next.dayNo === cur.dayNo) return null
  const gap = cur.dayNo !== null && next.dayNo !== null ? Math.max(0, next.dayNo - cur.dayNo) : 1
  const wait = cur.modules.filter((m): m is IncubationModule => m.type === 'incubation').reduce((s, m) => s + Math.max(0, m.seconds || 0), 0)
  // A #Time in the next day's first step, or one written today as "+1d 09:00".
  const today = steps.filter((s) => s.dayNo === cur.dayNo && s.index <= i)
  const ahead = today
    .flatMap((s) => s.modules.flatMap(textOf).flatMap(timeTokens))
    .filter((t) => t.dayOffset > 0 && (t.dayOffset === gap || cur.dayNo === null || next.dayNo === null))
  const written = next.modules.flatMap(textOf).flatMap(timeTokens).find((t) => t.dayOffset === 0) ?? ahead[ahead.length - 1]
  const planned = atClock(now, gap, written?.hhmm ?? defaultStart)
  const afterWait = roundUp(new Date(now.getTime() + wait * 1000))
  const useWait = wait > 0 && afterWait > planned
  return {
    kind: 'day-end',
    dayLabel: cur.dayLabel,
    nextLabel: next.dayLabel,
    at: useWait ? afterWait : planned,
    waitSeconds: wait,
    reason: useWait ? 'incubation' : written ? 'time' : 'default',
  }
}
