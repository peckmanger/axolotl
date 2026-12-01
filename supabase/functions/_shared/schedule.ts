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
 */
export function cultureDue(line: CultureDueLine, logs: CultureDueLog[], today: string): CultureDue {
  const day = line.thawed_on ? daysBetween(line.thawed_on, today) : null
  if (line.status !== 'active') return { day, bloodDue: null, mediumDue: null, alerts: [] }
  const from = (kinds: Set<string>) => lastDay(logs, kinds) ?? line.thawed_on
  const next = (start: string | null, every: number | null) => (start && every && every > 0 ? addDays(start, Math.round(every)) : null)
  const bloodDue = next(from(GIVES_BLOOD), line.blood_every_days)
  const mediumDue = next(from(GIVES_MEDIUM), line.medium_every_days)

  const alerts: CultureAlert[] = []
  const due = (kind: CultureAlertKind, d: string | null) => {
    if (d && d <= today) alerts.push({ kind, day: d, level: d < today ? 'overdue' : 'due' })
  }
  const expiry = (kind: CultureAlertKind, d: string | null) => {
    if (!d) return
    if (d < today) alerts.push({ kind, day: d, level: 'expired' })
    else if (daysBetween(today, d) <= EXPIRY_WARN_DAYS) alerts.push({ kind, day: d, level: 'soon' })
  }
  due('blood_due', bloodDue)
  // Fresh blood brings fresh medium, so a medium change due the same day is not a second job.
  if (!(bloodDue && mediumDue && bloodDue <= today && mediumDue >= bloodDue)) due('medium_due', mediumDue)
  expiry('blood_expiry', line.blood_expires_on)
  expiry('medium_expiry', line.medium_expires_on)
  return { day, bloodDue, mediumDue, alerts }
}

export function alertText(a: CultureAlert): string {
  switch (a.kind) {
    case 'blood_due':
      return a.level === 'overdue' ? `blood overdue since ${a.day}` : 'blood due today'
    case 'medium_due':
      return a.level === 'overdue' ? `medium change overdue since ${a.day}` : 'medium change due today'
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
