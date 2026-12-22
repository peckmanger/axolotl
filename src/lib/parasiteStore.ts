import { useEffect, useSyncExternalStore } from 'react'
import { DEFAULT_LINES, cleanLines, type ParasiteLine } from '../domain/parasiteStages'
import type { LocalRecord } from '../storage/cache'
import type { Row } from '../storage/kinds'
import { useOptionalRecords } from '../storage/StorageProvider'
import type { Storage } from '../storage/storage'

// The parasite lines (V2.28.0), kept the same way as the working hours: one
// synced user_settings record, so the computer and the phone predict the same
// stage, with a copy in localStorage so the first render already has them.

export const PARASITE_LINES_KEY = 'parasite_lines'
const LOCAL = 'axolotl:parasite-lines'

const listeners = new Set<() => void>()
let current: ParasiteLine[] | null = null

function readLocal(): ParasiteLine[] {
  try {
    const raw = localStorage.getItem(LOCAL)
    return raw ? cleanLines(JSON.parse(raw)) : DEFAULT_LINES
  } catch {
    return DEFAULT_LINES
  }
}

export function currentLines(): ParasiteLine[] {
  if (!current) current = readLocal()
  return current
}

function setCurrent(lines: ParasiteLine[]) {
  if (JSON.stringify(currentLines()) === JSON.stringify(lines)) return
  current = lines
  try {
    localStorage.setItem(LOCAL, JSON.stringify(lines))
  } catch {
    // private window: the record still holds them
  }
  listeners.forEach((l) => l())
}

export function useParasiteLines(): ParasiteLine[] {
  return useSyncExternalStore(
    (fn) => {
      listeners.add(fn)
      return () => {
        listeners.delete(fn)
      }
    },
    currentLines,
    currentLines,
  )
}

/** The record that holds them; the one saved last wins, as with the working hours. */
export function parasiteLinesRecord(records: LocalRecord[]): { row: Row; lines: ParasiteLine[] } | null {
  let best: Row | null = null
  for (const r of records) {
    const d = r.data
    if (r.deleted || d.deleted_at || d.key !== PARASITE_LINES_KEY) continue
    const at = String((d.value as { saved_at?: unknown } | null)?.saved_at ?? '')
    const bestAt = String((best?.value as { saved_at?: unknown } | undefined)?.saved_at ?? '')
    if (!best || at > bestAt) best = d
  }
  return best ? { row: best, lines: cleanLines((best.value as { lines?: unknown }).lines) } : null
}

/** Mounted once, in the shell: follows the synced record. */
export function ParasiteLinesSync() {
  const records = useOptionalRecords('user_settings')
  const found = parasiteLinesRecord(records)
  const key = found ? JSON.stringify(found.lines) : ''
  useEffect(() => {
    if (found) setCurrent(found.lines)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key])
  return null
}

/** Saves the lines: updates the record if there is one, else makes it. */
export async function saveParasiteLines(storage: Storage, lines: ParasiteLine[]): Promise<void> {
  const clean = cleanLines(lines)
  const found = parasiteLinesRecord(await storage.list('user_settings'))
  const row: Row = {
    id: found?.row.id ?? crypto.randomUUID(),
    key: PARASITE_LINES_KEY,
    value: { lines: clean, saved_at: new Date().toISOString() },
    deleted_at: null,
  }
  await storage.save('user_settings', row)
  setCurrent(clean)
}

/** For tests: forget the cached value. */
export function resetParasiteLinesForTests() {
  current = null
}
