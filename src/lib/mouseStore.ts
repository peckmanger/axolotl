import { useEffect, useSyncExternalStore } from 'react'
import { cleanMouseRules, DEFAULT_MOUSE_RULES, type MouseRules } from '../domain/mice'
import type { LocalRecord } from '../storage/cache'
import type { Row } from '../storage/kinds'
import { useOptionalRecords } from '../storage/StorageProvider'
import type { Storage } from '../storage/storage'

// The Mouse House settings (V2.M1.0), kept the way the working hours and the
// parasite lines are: one synced user_settings record, so the computer and
// the phone warn about the same things, with a copy in localStorage so the
// first render already has them.

export const MOUSE_RULES_KEY = 'mouse_rules'
const LOCAL = 'axolotl:mouse-rules'

const listeners = new Set<() => void>()
let current: MouseRules | null = null

function readLocal(): MouseRules {
  try {
    const raw = localStorage.getItem(LOCAL)
    return raw ? cleanMouseRules(JSON.parse(raw)) : DEFAULT_MOUSE_RULES
  } catch {
    return DEFAULT_MOUSE_RULES
  }
}

export function currentMouseRules(): MouseRules {
  if (!current) current = readLocal()
  return current
}

function setCurrent(rules: MouseRules) {
  if (JSON.stringify(currentMouseRules()) === JSON.stringify(rules)) return
  current = rules
  try {
    localStorage.setItem(LOCAL, JSON.stringify(rules))
  } catch {
    // private window: the record still holds them
  }
  listeners.forEach((l) => l())
}

export function useMouseRules(): MouseRules {
  return useSyncExternalStore(
    (fn) => {
      listeners.add(fn)
      return () => {
        listeners.delete(fn)
      }
    },
    currentMouseRules,
    currentMouseRules,
  )
}

/** The record that holds them; the one saved last wins. */
export function mouseRulesRecord(records: LocalRecord[]): { row: Row; rules: MouseRules } | null {
  let best: Row | null = null
  for (const r of records) {
    const d = r.data
    if (r.deleted || d.deleted_at || d.key !== MOUSE_RULES_KEY) continue
    const at = String((d.value as { saved_at?: unknown } | null)?.saved_at ?? '')
    const bestAt = String((best?.value as { saved_at?: unknown } | undefined)?.saved_at ?? '')
    if (!best || at > bestAt) best = d
  }
  return best ? { row: best, rules: cleanMouseRules((best.value as { rules?: unknown }).rules) } : null
}

/** Mounted once, in the shell: follows the synced record. */
export function MouseRulesSync() {
  const records = useOptionalRecords('user_settings')
  const found = mouseRulesRecord(records)
  const key = found ? JSON.stringify(found.rules) : ''
  useEffect(() => {
    if (found) setCurrent(found.rules)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key])
  return null
}

export async function saveMouseRules(storage: Storage, patch: Partial<MouseRules>): Promise<void> {
  const found = mouseRulesRecord(await storage.list('user_settings'))
  const rules = cleanMouseRules({ ...(found?.rules ?? currentMouseRules()), ...patch })
  await storage.save('user_settings', {
    id: found?.row.id ?? crypto.randomUUID(),
    key: MOUSE_RULES_KEY,
    value: { rules, saved_at: new Date().toISOString() },
    deleted_at: null,
  })
  setCurrent(rules)
}

/** For tests: forget the cached value. */
export function resetMouseRulesForTests() {
  current = null
}
