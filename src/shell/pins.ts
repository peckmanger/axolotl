import { useCallback, useSyncExternalStore } from 'react'

// What you have pinned to the sidebar. Per device, like the theme: the Mac
// you work at and the phone you run from care about different things, and a
// pin is a convenience, not a record of the science.

export type PinKind = 'project' | 'experiment' | 'protocol' | 'note'
export interface Pin {
  kind: PinKind
  id: string
}

const KEY = 'axolotl:pins'
const listeners = new Set<() => void>()
let cache: Pin[] | null = null

function read(): Pin[] {
  if (cache) return cache
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) ?? '[]') as unknown
    cache = Array.isArray(raw)
      ? raw.filter((p): p is Pin => !!p && typeof p === 'object' && (p as Pin).kind !== undefined && typeof (p as Pin).id === 'string')
      : []
  } catch {
    cache = []
  }
  return cache
}

function write(pins: Pin[]) {
  cache = pins
  try {
    localStorage.setItem(KEY, JSON.stringify(pins))
  } catch {
    // private window: pins last only for this session
  }
  listeners.forEach((l) => l())
}

export const pins = read
export const isPinned = (kind: PinKind, id: string) => read().some((p) => p.kind === kind && p.id === id)

export function togglePin(kind: PinKind, id: string) {
  const now = read()
  write(isPinned(kind, id) ? now.filter((p) => !(p.kind === kind && p.id === id)) : [...now, { kind, id }])
}

export const unpin = (kind: PinKind, id: string) => write(read().filter((p) => !(p.kind === kind && p.id === id)))

function subscribe(fn: () => void) {
  listeners.add(fn)
  return () => {
    listeners.delete(fn)
  }
}

export function usePins(): Pin[] {
  return useSyncExternalStore(subscribe, read, read)
}

/** `[pinned, toggle]` for one thing. */
export function usePin(kind: PinKind, id: string): [boolean, () => void] {
  const all = usePins()
  const toggle = useCallback(() => togglePin(kind, id), [kind, id])
  return [all.some((p) => p.kind === kind && p.id === id), toggle]
}

/** What a path inside the app can be pinned as, if anything. */
export function pinOfPath(path: string): Pin | null {
  const m = /^\/(projects|experiments|protocols|notes)\/([^/?#]+)\/?(?:[?#].*)?$/.exec(path)
  if (!m || m[2] === 'new') return null
  const kind = ({ projects: 'project', experiments: 'experiment', protocols: 'protocol', notes: 'note' } as const)[m[1] as 'projects']
  return { kind, id: decodeURIComponent(m[2]) }
}
