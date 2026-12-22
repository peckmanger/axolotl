import { useSyncExternalStore } from 'react'

// The alerts you cleared by hand (V2.30.1), on this device. What is kept is
// the things a line was about rather than the line itself: "2 to-dos overdue"
// stays away once cleared, and comes back when a third one is.

const KEY = 'axolotl:cleared-alerts'
/** Old keys fall off the end; by then the thing itself is long gone. */
const LIMIT = 1000

const listeners = new Set<() => void>()
let kept: string[] | null = null
/** Cleared until it recovers or the app reopens: a broken sync must not stay hidden for good. */
let passing: string[] = []
let snapshot: ReadonlySet<string> | null = null

function read(): string[] {
  if (kept) return kept
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(KEY) ?? '[]')
    kept = Array.isArray(saved) ? saved.filter((x): x is string => typeof x === 'string') : []
  } catch {
    kept = []
  }
  return kept
}

function changed() {
  snapshot = null
  listeners.forEach((l) => l())
}

function write(next: string[]) {
  kept = next.slice(-LIMIT)
  try {
    localStorage.setItem(KEY, JSON.stringify(kept))
  } catch {
    // private window: this visit only
  }
}

export function clearedAlerts(): ReadonlySet<string> {
  return (snapshot ??= new Set([...read(), ...passing]))
}

export function clearAlert(alert: { about: string[]; passing?: boolean }) {
  if (alert.passing) passing = [...new Set([...passing, ...alert.about])]
  else write([...read().filter((k) => !alert.about.includes(k)), ...alert.about])
  changed()
}

/** Forget a cleared state problem once it has passed, so the next one shows. */
export function forgetPassed(now: ReadonlySet<string>) {
  const still = passing.filter((k) => now.has(k))
  if (still.length === passing.length) return
  passing = still
  changed()
}

/** Show everything again. */
export function restoreAlerts() {
  passing = []
  write([])
  changed()
}

export function useClearedAlerts(): ReadonlySet<string> {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l)
      return () => {
        listeners.delete(l)
      }
    },
    clearedAlerts,
    clearedAlerts,
  )
}

/** For tests. */
export function resetClearedAlertsForTests() {
  kept = null
  passing = []
  snapshot = null
}
