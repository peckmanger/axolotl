import { useEffect } from 'react'
import type { PushApi, PushJob } from './pushApi'
import { usePush } from './PushContext'

// Keeps the server's list of timer notifications in step with the timers
// running in the app. Whichever device starts or stops a timer, every device
// sees the same runs, so each one reconciles; the job id is the timer id, so
// two devices writing the same job make one row.

export interface RunningTimer {
  id: string
  endsAt: string
  title: string
  body: string
  url: string
}

const KEY = 'axolotl:push-jobs'

function loadScheduled(): Record<string, string> {
  try {
    return JSON.parse(localStorage.getItem(KEY) ?? '{}') as Record<string, string>
  } catch {
    return {}
  }
}

/**
 * What to send: new or moved timers are (re)scheduled; a timer that was
 * scheduled and has gone away before its end (stopped early) is cancelled.
 * Timers that already ended need nothing: the server has sent them.
 */
export function planJobs(running: RunningTimer[], scheduled: Record<string, string>, now: number): { save: PushJob[]; next: Record<string, string> } {
  const save: PushJob[] = []
  const next: Record<string, string> = {}
  const live = new Set(running.map((t) => t.id))
  for (const t of running) {
    next[t.id] = t.endsAt
    if (scheduled[t.id] !== t.endsAt && Date.parse(t.endsAt) > now) {
      save.push({ id: t.id, fire_at: t.endsAt, title: t.title.slice(0, 120), body: t.body.slice(0, 300), url: t.url, cancelled: false })
    }
  }
  for (const [id, endsAt] of Object.entries(scheduled)) {
    if (live.has(id)) continue
    if (Date.parse(endsAt) > now) save.push({ id, fire_at: endsAt, title: 'Timer stopped', body: '', url: '/', cancelled: true })
  }
  return { save, next }
}

export async function syncTimerJobs(api: PushApi, running: RunningTimer[], now = Date.now()) {
  const { save, next } = planJobs(running, loadScheduled(), now)
  if (!save.length) return
  await api.saveJobs(save)
  try {
    localStorage.setItem(KEY, JSON.stringify(next))
  } catch {
    // try again next time
  }
}

/** Reconciles whenever the set of running timers or their end times change. */
export function useTimerJobs(running: RunningTimer[]) {
  const api = usePush()
  const signature = running.map((t) => `${t.id}@${t.endsAt}`).sort().join('|')
  useEffect(() => {
    void syncTimerJobs(api, running).catch(() => undefined) // offline: the in-app alarm still rings
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [api, signature])
}
