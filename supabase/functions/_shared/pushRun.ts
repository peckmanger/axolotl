// What the push function does on each call, with the database and the push
// services passed in, so it is tested without either.
//
//   tick    send every timer job that is due, once, to every device that wants timers
//   digest  morning summary and evening check, each device at its own local time

import { cultureDue, digestDue, eveningDigest, localClock, morningDigest, readPrefs, type CultureDueLine, type CultureDueLog, type DigestRun, type DigestTask, type PushMessage } from './schedule.ts'

export interface DeviceRow {
  id: string
  owner: string
  timezone: string
  prefs: unknown
  push_endpoint: string | null
  push_p256dh: string | null
  push_auth: string | null
  last_morning_on: string | null
  last_evening_on: string | null
}

export interface JobRow {
  id: string
  owner: string
  fire_at: string
  title: string
  body: string
  url: string
}

export interface CultureLineRow extends CultureDueLine {
  id: string
  name: string
}
export interface CultureLogRow extends CultureDueLog {
  line_id: string
}

export interface PushStore {
  /** Due, unsent, not cancelled jobs, claimed so a second tick can't send them again. */
  claimDueJobs(until: Date): Promise<JobRow[]>
  devicesOf(owners: string[] | 'all'): Promise<DeviceRow[]>
  tasksDue(owner: string, day: string): Promise<DigestTask[]>
  /** workDays: the person's working days (Settings → Working hours), when set; Monday to Friday otherwise. */
  cultures(owner: string): Promise<{ lines: CultureLineRow[]; logs: CultureLogRow[]; workDays?: number[] }>
  openRuns(owner: string): Promise<DigestRun[]>
  markSent(deviceId: string, which: 'morning' | 'evening', day: string): Promise<void>
  forgetSubscription(deviceId: string): Promise<void>
}

export type Sender = (device: DeviceRow, message: PushMessage & { kind: string }, opts: { urgency: 'high' | 'normal'; ttl: number; topic?: string }) => Promise<{ ok: boolean; gone: boolean }>

/** A timer that should have rung more than this long ago is not worth a notification any more. */
export const STALE_AFTER_MS = 6 * 3600_000

const subscribed = (d: DeviceRow) => !!(d.push_endpoint && d.push_p256dh && d.push_auth)

async function deliver(store: PushStore, send: Sender, device: DeviceRow, message: PushMessage & { kind: string }, opts: Parameters<Sender>[2]) {
  try {
    const r = await send(device, message, opts)
    if (r.gone) await store.forgetSubscription(device.id)
    return r.ok
  } catch {
    return false
  }
}

export async function runTick(store: PushStore, send: Sender, now = new Date()) {
  const jobs = await store.claimDueJobs(new Date(now.getTime() + 5000))
  if (!jobs.length) return { jobs: 0, sent: 0 }
  const devices = (await store.devicesOf([...new Set(jobs.map((j) => j.owner))])).filter((d) => subscribed(d) && readPrefs(d.prefs).timers)
  let sent = 0
  for (const job of jobs) {
    if (now.getTime() - Date.parse(job.fire_at) > STALE_AFTER_MS) continue
    for (const d of devices.filter((x) => x.owner === job.owner)) {
      const ok = await deliver(store, send, d, { kind: 'timer', title: job.title, body: job.body, url: job.url, tag: job.id }, { urgency: 'high', ttl: 600, topic: job.id.replace(/-/g, '') })
      if (ok) sent++
    }
  }
  return { jobs: jobs.length, sent }
}

export async function runDigest(store: PushStore, send: Sender, now = new Date()) {
  const devices = (await store.devicesOf('all')).filter(subscribed)
  const cache = new Map<string, Promise<unknown>>()
  const once = <T>(key: string, load: () => Promise<T>) => {
    if (!cache.has(key)) cache.set(key, load())
    return cache.get(key) as Promise<T>
  }
  let sent = 0
  for (const d of devices) {
    const prefs = readPrefs(d.prefs)
    const clock = localClock(now, d.timezone)
    const morningOn = prefs.todos || prefs.cultures
    if (morningOn && digestDue(prefs.morningAt, clock, d.last_morning_on)) {
      const tasks = prefs.todos ? await once(`tasks:${d.owner}:${clock.day}`, () => store.tasksDue(d.owner, clock.day)) : []
      const cultures = prefs.cultures
        ? await once(`cultures:${d.owner}`, () => store.cultures(d.owner)).then(({ lines, logs, workDays }) =>
            lines.map((l) => ({ name: l.name, alerts: cultureDue(l, logs.filter((g) => g.line_id === l.id), clock.day, workDays).alerts })),
          )
        : []
      const msg = morningDigest(prefs, clock.day, tasks, cultures)
      if (msg && (await deliver(store, send, d, { ...msg, kind: 'morning' }, { urgency: 'normal', ttl: 4 * 3600 }))) sent++
      await store.markSent(d.id, 'morning', clock.day)
    }
    if (prefs.overnight && digestDue(prefs.eveningAt, clock, d.last_evening_on)) {
      const runs = await once(`runs:${d.owner}`, () => store.openRuns(d.owner))
      const msg = eveningDigest(prefs, clock.day, runs)
      if (msg && (await deliver(store, send, d, { ...msg, kind: 'evening' }, { urgency: 'normal', ttl: 4 * 3600 }))) sent++
      await store.markSent(d.id, 'evening', clock.day)
    }
  }
  return { devices: devices.length, sent }
}
