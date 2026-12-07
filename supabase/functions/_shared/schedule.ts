// What is due, worked out the same way in the app and in the push function.
//
// This file has no imports, so the Supabase edge function (Deno) and the app
// (Vite) share it as it is: the culture page and the morning notification can
// never disagree about when blood is due.
//
// Days are plain 'YYYY-MM-DD' strings throughout. Arithmetic on them goes
// through UTC midday, so no time zone or summer-time change can move a day.

// ------------------------------------------------------------------ days

export function addDays(day: string, n: number): string {
  const d = new Date(`${day}T12:00:00Z`)
  d.setUTCDate(d.getUTCDate() + n)
  return d.toISOString().slice(0, 10)
}

/** Whole days from a to b (b − a). */
export function daysBetween(a: string, b: string): number {
  return Math.round((Date.parse(`${b}T12:00:00Z`) - Date.parse(`${a}T12:00:00Z`)) / 86_400_000)
}

/** The date and the minute of the day in a time zone, e.g. what 07:00 UTC is in Berlin. */
export function localClock(now: Date, timeZone: string): { day: string; minutes: number } {
  let tz = timeZone
  try {
    new Intl.DateTimeFormat('en-GB', { timeZone: tz })
  } catch {
    tz = 'UTC'
  }
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat('en-GB', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
      .formatToParts(now)
      .map((p) => [p.type, p.value]),
  )
  return { day: `${parts.year}-${parts.month}-${parts.day}`, minutes: Number(parts.hour) * 60 + Number(parts.minute) }
}

/** '08:30' → 510. Anything unreadable gives the fallback. */
export function minutesOf(hhmm: unknown, fallback: number): number {
  const m = typeof hhmm === 'string' ? /^(\d{1,2}):(\d{2})$/.exec(hhmm) : null
  if (!m) return fallback
  const h = Number(m[1])
  const min = Number(m[2])
  return h < 24 && min < 60 ? h * 60 + min : fallback
}

// ------------------------------------------------------------------ working days

/** Monday to Friday, as JS getDay() numbers. What is assumed until the person sets their own. */
export const DEFAULT_WORK_DAYS = [1, 2, 3, 4, 5]

/** The day of the week of a 'YYYY-MM-DD', 0 = Sunday. */
export function weekday(day: string): number {
  return new Date(`${day}T12:00:00Z`).getUTCDay()
}

/**
 * The day to do a job that falls due on `due`: that day if it is a working
 * day, otherwise the last working day before it, so a job due on Saturday or
 * Sunday is done on Friday. Once that working day has passed (you are looking
 * at it on the weekend itself), the job stays on the day it is due. And if
 * it was last done on that working day or later (the Friday's split gave it
 * fresh medium already), it waits for the first working day after instead.
 */
export function workdayFor(due: string, today: string, workDays: number[] = DEFAULT_WORK_DAYS, lastDone: string | null = null): string {
  if (!workDays.length || workDays.includes(weekday(due))) return due
  let d = due
  for (let i = 0; i < 7 && !workDays.includes(weekday(d)); i++) d = addDays(d, -1)
  if (!workDays.includes(weekday(d))) return due
  if (d < today && due >= today) return due
  if (lastDone && d <= lastDone) {
    let next = due
    for (let i = 0; i < 7 && !workDays.includes(weekday(next)); i++) next = addDays(next, 1)
    return next
  }
  return d
}

// ------------------------------------------------------------------ cultures

export type CultureLogKind = 'count' | 'split' | 'blood' | 'medium' | 'note'

/** The fields of a culture line that decide what is due. */
export interface CultureDueLine {
  status: string
  thawed_on: string | null
  blood_every_days: number | null
  medium_every_days: number | null
  blood_expires_on: string | null
  medium_expires_on: string | null
}

export interface CultureDueLog {
  kind: string
  /** ISO timestamp. */
  at: string
  deleted_at?: string | null
}

export type CultureAlertKind = 'blood_due' | 'medium_due' | 'blood_expiry' | 'medium_expiry'
export interface CultureAlert {
  kind: CultureAlertKind
  /** The day it is due, or the day the blood or medium expires. */
  day: string
  /** due today / overdue; expiring within EXPIRY_WARN_DAYS / already expired. */
  level: 'due' | 'overdue' | 'soon' | 'expired'
  /** Due on a day off (the weekend), so it is done today, the last working day before. */
  early?: boolean
}

export const EXPIRY_WARN_DAYS = 3

/** What counts as giving the culture fresh blood, and what counts as fresh medium. */
const GIVES_BLOOD = new Set(['blood', 'split'])
const GIVES_MEDIUM = new Set(['medium', 'blood', 'split'])

function lastDay(logs: CultureDueLog[], kinds: Set<string>): string | null {
  let best: string | null = null
  for (const l of logs) if (!l.deleted_at && kinds.has(l.kind) && (best === null || l.at > best)) best = l.at
  return best ? best.slice(0, 10) : null
}

export interface CultureDue {
  /** Days since thawing, counting the thaw day as day 0. */
  day: number | null
  bloodDue: string | null
  mediumDue: string | null
  alerts: CultureAlert[]
}

/**
 * When the next blood and medium change are due, and what needs attention
 * today. A split counts as fresh blood and medium; fresh blood counts as a
 * medium change. With no log entry yet, the schedule runs from the thaw day.
 * Anything due on a day off is asked for on the last working day before it:
 * blood due on Sunday shows as due on Friday.
 */
export function cultureDue(line: CultureDueLine, logs: CultureDueLog[], today: string, workDays: number[] = DEFAULT_WORK_DAYS): CultureDue {
  const day = line.thawed_on ? daysBetween(line.thawed_on, today) : null
  if (line.status !== 'active') return { day, bloodDue: null, mediumDue: null, alerts: [] }
  const from = (kinds: Set<string>) => lastDay(logs, kinds) ?? line.thawed_on
  const next = (start: string | null, every: number | null) => (start && every && every > 0 ? addDays(start, Math.round(every)) : null)
  const bloodFrom = from(GIVES_BLOOD)
  const mediumFrom = from(GIVES_MEDIUM)
  const bloodDue = next(bloodFrom, line.blood_every_days)
  const mediumDue = next(mediumFrom, line.medium_every_days)

  const alerts: CultureAlert[] = []
  const planned = (d: string | null, last: string | null) => (d ? workdayFor(d, today, workDays, last) : null)
  const due = (kind: CultureAlertKind, d: string | null, last: string | null) => {
    const on = planned(d, last)
    if (d && on && on <= today) alerts.push({ kind, day: d, level: d < today ? 'overdue' : 'due', ...(d > today ? { early: true } : {}) })
  }
  const expiry = (kind: CultureAlertKind, d: string | null) => {
    if (!d) return
    if (d < today) alerts.push({ kind, day: d, level: 'expired' })
    else if (daysBetween(today, d) <= EXPIRY_WARN_DAYS) alerts.push({ kind, day: d, level: 'soon' })
  }
  due('blood_due', bloodDue, bloodFrom)
  // Fresh blood brings fresh medium, so when blood is due there is no
  // separate medium job: doing the blood settles both.
  const bloodOn = planned(bloodDue, bloodFrom)
  if (!(bloodOn && bloodOn <= today)) due('medium_due', mediumDue, mediumFrom)
  expiry('blood_expiry', line.blood_expires_on)
  expiry('medium_expiry', line.medium_expires_on)
  return { day, bloodDue, mediumDue, alerts }
}

const DAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']
const dayName = (day: string) => DAY_NAMES[weekday(day)]

export function alertText(a: CultureAlert): string {
  switch (a.kind) {
    case 'blood_due':
      return a.level === 'overdue' ? `blood overdue since ${a.day}` : a.early ? `blood due ${dayName(a.day)}, give it today` : 'blood due today'
    case 'medium_due':
      return a.level === 'overdue' ? `medium change overdue since ${a.day}` : a.early ? `medium change due ${dayName(a.day)}, do it today` : 'medium change due today'
    case 'blood_expiry':
      return a.level === 'expired' ? `blood expired ${a.day}` : `blood expires ${a.day}`
    case 'medium_expiry':
      return a.level === 'expired' ? `medium expired ${a.day}` : `medium expires ${a.day}`
  }
}

// ------------------------------------------------------------------ device digests

/** Which notifications a device wants. Kept per device: the phone and the computer want different things. */
export interface NotifyPrefs {
  timers: boolean
  todos: boolean
  cultures: boolean
  overnight: boolean
  /** When the morning summary of to-dos and cultures arrives, local time 'HH:MM'. */
  morningAt: string
  /** When to check for runs still open, local time 'HH:MM'. */
  eveningAt: string
}

export const DEFAULT_PREFS: NotifyPrefs = { timers: true, todos: true, cultures: true, overnight: true, morningAt: '08:00', eveningAt: '20:00' }

export function readPrefs(raw: unknown): NotifyPrefs {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>
  const bool = (k: keyof NotifyPrefs) => (typeof r[k] === 'boolean' ? (r[k] as boolean) : (DEFAULT_PREFS[k] as boolean))
  const time = (k: 'morningAt' | 'eveningAt') => {
    const m = minutesOf(r[k], -1)
    return m < 0 ? DEFAULT_PREFS[k] : `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`
  }
  return { timers: bool('timers'), todos: bool('todos'), cultures: bool('cultures'), overnight: bool('overnight'), morningAt: time('morningAt'), eveningAt: time('eveningAt') }
}

/** How late a summary may still go out: the scheduler runs every 15 minutes, and a missed run should not mean a missed morning. */
export const DIGEST_WINDOW_MIN = 120

/** Is it time for this device's morning summary (or evening check), and has it not had it today? */
export function digestDue(at: string, clock: { day: string; minutes: number }, lastSentOn: string | null): boolean {
  const start = minutesOf(at, 0)
  return lastSentOn !== clock.day && clock.minutes >= start && clock.minutes < start + DIGEST_WINDOW_MIN
}

export interface DigestTask {
  title: string
  due: string | null
  done: boolean
  deleted_at?: string | null
}
export interface DigestCulture {
  name: string
  alerts: CultureAlert[]
}
export interface DigestRun {
  name: string
  status: string
  started_at: string
  deleted_at?: string | null
}

export interface PushMessage {
  title: string
  body: string
  /** In-app path, opened when the notification is tapped. */
  url: string
  /** Same tag replaces an earlier notification instead of stacking. */
  tag: string
}

const list = (items: string[], max = 3) => (items.length <= max ? items.join(', ') : `${items.slice(0, max).join(', ')} and ${items.length - max} more`)

/** The morning summary: to-dos due or overdue, and cultures that need something. Null when there is nothing to say. */
export function morningDigest(prefs: NotifyPrefs, today: string, tasks: DigestTask[], cultures: DigestCulture[]): PushMessage | null {
  const due = prefs.todos ? tasks.filter((t) => !t.done && !t.deleted_at && t.due && t.due <= today) : []
  const needy = prefs.cultures ? cultures.filter((c) => c.alerts.length > 0) : []
  if (!due.length && !needy.length) return null
  const parts: string[] = []
  if (due.length) {
    const late = due.filter((t) => (t.due ?? '') < today).length
    parts.push(`${due.length} to-do${due.length === 1 ? '' : 's'}${late ? ` (${late} overdue)` : ''}: ${list(due.map((t) => t.title))}`)
  }
  for (const c of needy.slice(0, 3)) parts.push(`${c.name}: ${c.alerts.map(alertText).join(', ')}`)
  if (needy.length > 3) parts.push(`${needy.length - 3} more cultures need attention`)
  const what = [due.length ? 'to-dos' : '', needy.length ? 'cultures' : ''].filter(Boolean).join(' and ')
  return { title: `Today: ${what}`, body: parts.join('\n'), url: needy.length && !due.length ? '/cultures' : '/', tag: `morning-${today}` }
}

/** The evening check: runs still open, so one left running by mistake is not found the next morning. */
export function eveningDigest(prefs: NotifyPrefs, today: string, runs: DigestRun[]): PushMessage | null {
  if (!prefs.overnight) return null
  const open = runs.filter((r) => !r.deleted_at && (r.status === 'running' || r.status === 'paused'))
  if (!open.length) return null
  return {
    title: open.length === 1 ? 'A run is still open' : `${open.length} runs are still open`,
    body: `${list(open.map((r) => r.name))}. Finish it, or leave it open on purpose overnight.`,
    url: '/',
    tag: `evening-${today}`,
  }
}
