import { useEffect, useSyncExternalStore } from 'react'
import { DEFAULT_WORKING_HOURS, type WorkingHours } from '../domain/workingHours'
import { cleanWorkingHours } from '../domain/workTime'
import type { LocalRecord } from '../storage/cache'
import type { Row } from '../storage/kinds'
import { useOptionalRecords } from '../storage/StorageProvider'
import type { Storage } from '../storage/storage'

// The working hours the planner uses, held in one place for the whole app.
//
// The setting itself is a synced record (user_settings, key "working_hours"),
// so the computer and the phone plan with the same hours. A copy is kept in
// localStorage so the very first render after a start already has them,
// before the cache has been read. <WorkingHoursSync /> in the shell keeps the
// copy in step with the record; everything else reads useWorkingHours() or,
// outside React, currentWorkingHours().

export const WORKING_HOURS_KEY = 'working_hours'
const LOCAL = 'axolotl:working-hours'

const listeners = new Set<() => void>()
let current: WorkingHours | null = null

function readLocal(): WorkingHours {
  try {
    const raw = localStorage.getItem(LOCAL)
    return raw ? cleanWorkingHours(JSON.parse(raw)) : DEFAULT_WORKING_HOURS
  } catch {
    return DEFAULT_WORKING_HOURS
  }
}

export function currentWorkingHours(): WorkingHours {
  if (!current) current = readLocal()
  return current
}

function setCurrent(h: WorkingHours) {
  const was = currentWorkingHours()
  if (was.start === h.start && was.end === h.end && was.days.join() === h.days.join()) return
  current = h
  try {
    localStorage.setItem(LOCAL, JSON.stringify(h))
  } catch {
    // private window: the record still holds it
  }
  listeners.forEach((l) => l())
}

const subscribe = (fn: () => void) => {
  listeners.add(fn)
  return () => {
    listeners.delete(fn)
  }
}

/** The working hours, re-rendering when they change on this or another device. */
export function useWorkingHours(): WorkingHours {
  return useSyncExternalStore(subscribe, currentWorkingHours, currentWorkingHours)
}

/**
 * The record that holds the setting. Two devices that both saved it before
 * they synced leave two rows; the one saved last wins, and saving again
 * writes to that one.
 */
export function workingHoursRecord(records: LocalRecord[]): { row: Row; hours: WorkingHours } | null {
  let best: Row | null = null
  for (const r of records) {
    const d = r.data
    if (r.deleted || d.deleted_at || d.key !== WORKING_HOURS_KEY) continue
    const at = String((d.value as { saved_at?: unknown } | null)?.saved_at ?? '')
    const bestAt = String((best?.value as { saved_at?: unknown } | undefined)?.saved_at ?? '')
    if (!best || at > bestAt) best = d
  }
  return best ? { row: best, hours: cleanWorkingHours(best.value) } : null
}

/** Mounted once, in the shell: follows the synced record. */
export function WorkingHoursSync() {
  const records = useOptionalRecords('user_settings')
  const found = workingHoursRecord(records)
  const key = found ? JSON.stringify(found.hours) : ''
  useEffect(() => {
    if (found) setCurrent(found.hours)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key])
  return null
}

/** Saves new working hours: updates the record if there is one, else makes it. */
export async function saveWorkingHours(storage: Storage, hours: WorkingHours): Promise<void> {
  const clean = cleanWorkingHours(hours)
  const found = workingHoursRecord(await storage.list('user_settings'))
  const row: Row = {
    id: found?.row.id ?? crypto.randomUUID(),
    key: WORKING_HOURS_KEY,
    value: { ...clean, saved_at: new Date().toISOString() },
    deleted_at: null,
  }
  await storage.save('user_settings', row)
  setCurrent(clean)
}

/** For tests: forget the cached value. */
export function resetWorkingHoursForTests() {
  current = null
}
