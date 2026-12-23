import { useSyncExternalStore } from 'react'

// Whose shared calendar is drawn over yours (V2.34.0). Per device, like the
// To-dos and Night hours ticks on the calendar; on until you switch it off.

const KEY = 'axolotl:calendars-off'
const listeners = new Set<() => void>()
let cache: ReadonlySet<string> | undefined

function read(): ReadonlySet<string> {
  if (cache) return cache
  try {
    const raw: unknown = JSON.parse(localStorage.getItem(KEY) ?? '[]')
    cache = new Set(Array.isArray(raw) ? raw.map(String) : [])
  } catch {
    cache = new Set()
  }
  return cache
}

export function showCalendar(person: string, on: boolean) {
  const next = new Set(read())
  if (on) next.delete(person)
  else next.add(person)
  cache = next
  try {
    localStorage.setItem(KEY, JSON.stringify([...next]))
  } catch {
    // private window: for this visit only
  }
  listeners.forEach((l) => l())
}

/** The people whose calendar you switched off. */
export const useCalendarsOff = () =>
  useSyncExternalStore(
    (l) => {
      listeners.add(l)
      return () => {
        listeners.delete(l)
      }
    },
    read,
    read,
  )
