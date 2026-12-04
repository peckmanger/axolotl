// Working out when you are in the lab, from the working hours in Settings.
//
// Days are 'YYYY-MM-DD' in local time, like everywhere else in the planner;
// moments are Dates. Everything takes the hours as an argument, so the rules
// are plain functions and the setting is read once, by whoever calls them
// (useWorkingHours() in a component, currentWorkingHours() elsewhere).

import { DEFAULT_WORKING_HOURS, type WorkingHours } from './workingHours'

const HHMM = /^(\d{1,2}):(\d{2})$/

/** 'HH:MM' as minutes from midnight, or null when it is not a time. */
export function hhmmMinutes(t: string | null | undefined): number | null {
  const m = HHMM.exec((t ?? '').trim())
  if (!m) return null
  const h = Number(m[1])
  const min = Number(m[2])
  return h < 24 && min < 60 ? h * 60 + min : null
}

const pad = (n: number) => String(n).padStart(2, '0')
const hhmm = (minutes: number) => `${pad(Math.floor(minutes / 60))}:${pad(minutes % 60)}`
const dayOfDate = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
const noon = (day: string) => new Date(`${day}T12:00:00`)
const shift = (day: string, n: number) => {
  const d = noon(day)
  d.setDate(d.getDate() + n)
  return dayOfDate(d)
}
const at = (day: string, minutes: number) => {
  const d = new Date(`${day}T00:00:00`)
  d.setHours(Math.floor(minutes / 60), minutes % 60, 0, 0)
  return d
}

/**
 * Anything read back from storage or typed in, made safe: times that are
 * times, an end after the start, and at least one working day. What cannot
 * be read falls back to the default.
 */
export function cleanWorkingHours(raw: unknown): WorkingHours {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Partial<Record<keyof WorkingHours, unknown>>
  const s = hhmmMinutes(typeof r.start === 'string' ? r.start : null)
  const e = hhmmMinutes(typeof r.end === 'string' ? r.end : null)
  const ok = s !== null && e !== null && e > s
  const days = Array.isArray(r.days) ? [...new Set(r.days.filter((d): d is number => Number.isInteger(d) && d >= 0 && d <= 6))].sort() : []
  return {
    start: ok ? hhmm(s) : DEFAULT_WORKING_HOURS.start,
    end: ok ? hhmm(e) : DEFAULT_WORKING_HOURS.end,
    days: days.length ? days : DEFAULT_WORKING_HOURS.days.slice(),
  }
}

export const startMinutes = (h: WorkingHours) => hhmmMinutes(h.start) ?? hhmmMinutes(DEFAULT_WORKING_HOURS.start)!
export const endMinutes = (h: WorkingHours) => hhmmMinutes(h.end) ?? hhmmMinutes(DEFAULT_WORKING_HOURS.end)!

/** Is this day ('YYYY-MM-DD') a working day? */
export const isWorkDay = (day: string, h: WorkingHours) => h.days.includes(noon(day).getDay())

/** The day itself if you work that day, else the last working day before it. */
export function workDayOnOrBefore(day: string, h: WorkingHours): string {
  if (!h.days.length) return day
  let d = day
  for (let i = 0; i < 7 && !isWorkDay(d, h); i++) d = shift(d, -1)
  return d
}

/** The day itself if you work that day, else the next working day. */
export function workDayOnOrAfter(day: string, h: WorkingHours): string {
  if (!h.days.length) return day
  let d = day
  for (let i = 0; i < 7 && !isWorkDay(d, h); i++) d = shift(d, 1)
  return d
}

/** The last working day strictly before this one. */
export const previousWorkDay = (day: string, h: WorkingHours) => workDayOnOrBefore(shift(day, -1), h)

/** True while you are in the lab: a working day, between start and end. */
export function isWorkTime(d: Date, h: WorkingHours): boolean {
  const m = d.getHours() * 60 + d.getMinutes()
  return isWorkDay(dayOfDate(d), h) && m >= startMinutes(h) && m < endMinutes(h)
}

/** The moment itself if it is in working time, else the start of the next working stretch. */
export function nextWorkMoment(d: Date, h: WorkingHours): Date {
  if (isWorkTime(d, h)) return d
  const day = dayOfDate(d)
  const m = d.getHours() * 60 + d.getMinutes()
  if (isWorkDay(day, h) && m < startMinutes(h)) return at(day, startMinutes(h))
  return at(workDayOnOrAfter(shift(day, 1), h), startMinutes(h))
}

/**
 * The moment itself if it is in working time, else the last working moment
 * before it, `margin` minutes before the end of that day (so a reminder for a
 * Saturday lands on Friday afternoon, not at 17:59).
 */
export function lastWorkMomentBefore(d: Date, h: WorkingHours, margin = 60): Date {
  if (isWorkTime(d, h)) return d
  const day = dayOfDate(d)
  const m = d.getHours() * 60 + d.getMinutes()
  const latest = Math.max(startMinutes(h), endMinutes(h) - Math.max(0, margin))
  if (isWorkDay(day, h) && m >= endMinutes(h)) return at(day, latest)
  return at(previousWorkDay(day, h), latest)
}

/** "Mon–Fri, 09:00–18:00", for hints. */
export function describeWorkingHours(h: WorkingHours): string {
  const names = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
  const order = [1, 2, 3, 4, 5, 6, 0].filter((d) => h.days.includes(d))
  // Runs of consecutive days read as ranges.
  const runs: number[][] = []
  for (const d of order) {
    const last = runs[runs.length - 1]
    const prev = last?.[last.length - 1]
    if (last && prev !== undefined && (prev + 1) % 7 === d) last.push(d)
    else runs.push([d])
  }
  const days = runs.map((r) => (r.length > 2 ? `${names[r[0]]}–${names[r[r.length - 1]]}` : r.map((x) => names[x]).join(', '))).join(', ')
  return `${days}, ${h.start}–${h.end}`
}
