import { useSyncExternalStore } from 'react'
import type { Task } from './tasks'

// V2.10.0: the rules behind to-dos that the app applies by itself, and the
// setting for each (Paul's standing rule: every automatic behaviour ships
// with the setting that governs it).

export interface TodoRules {
  /**
   * How long a ticked-off to-do stays in the list, struck through, before it
   * disappears. 0 = it goes at once.
   */
  keepDoneHours: number
  /** A booking to-do that falls on a day off: move it to the working day before, ask, or leave it. */
  weekendBooking: 'ask' | 'move' | 'keep'
}

export const DEFAULT_TODO_RULES: TodoRules = { keepDoneHours: 24, weekendBooking: 'ask' }

const KEY = 'axolotl:todos'
const listeners = new Set<() => void>()
let cache: TodoRules | undefined

function read(): TodoRules {
  if (cache) return cache
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) ?? 'null') as Partial<TodoRules> | null
    cache = {
      keepDoneHours: Number.isFinite(raw?.keepDoneHours) ? Math.max(0, Math.min(168, Number(raw!.keepDoneHours))) : DEFAULT_TODO_RULES.keepDoneHours,
      weekendBooking: raw?.weekendBooking === 'move' || raw?.weekendBooking === 'keep' ? raw.weekendBooking : DEFAULT_TODO_RULES.weekendBooking,
    }
  } catch {
    cache = { ...DEFAULT_TODO_RULES }
  }
  return cache
}

export function saveTodoRules(rules: TodoRules) {
  cache = rules
  try {
    localStorage.setItem(KEY, JSON.stringify(rules))
  } catch {
    // private window: this session only
  }
  listeners.forEach((l) => l())
}

const subscribe = (fn: () => void) => {
  listeners.add(fn)
  return () => {
    listeners.delete(fn)
  }
}

export const useTodoRules = () => useSyncExternalStore(subscribe, read, read)

/** The rules as they stand, outside a component. */
export const readTodoRules = (): TodoRules => read()

/** For tests. */
export const resetTodoRulesCache = () => {
  cache = undefined
}

/**
 * Ticked off, but not long enough ago to vanish: it stays in the list with a
 * line through it, so you can see what you have done and untick a mistake.
 */
export function stillShowing(t: Task, rules: TodoRules, now = new Date()): boolean {
  if (!t.done) return true
  if (!rules.keepDoneHours) return false
  if (!t.done_at) return false
  return now.getTime() - Date.parse(t.done_at) < rules.keepDoneHours * 3_600_000
}
