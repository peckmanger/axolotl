import { useSyncExternalStore } from 'react'

// Which places the sidebar (and the phone's bar) shows, and in what order.
// Per device, like the theme and the pins: the Mac you plan at and the phone
// you run from want different things in reach. Settings is not in the list:
// it is always there, so nothing can be hidden beyond getting back.
//
// Saved as the paths you chose, so a place added in a later version is not
// lost: it shows up where it was meant to, and you can move it from there.

export interface NavPrefs {
  /** Paths in the order you arranged them. */
  order: string[]
  /** Paths you switched off. */
  hidden: string[]
  /** Paths on the phone's bottom bar, in bar order. The rest are under More. */
  phone: string[]
  /**
   * Paths listed in the computer's sidebar itself; every other shown place is
   * under the sidebar's More. Missing = the built-in choice (DESKTOP_MAIN), and
   * a place new in a later version goes under More, so the list stays short.
   */
  main?: string[]
}

export interface NavEntry {
  to: string
  label: string
  phone?: boolean
}

/** Room on the phone's bar, next to More. */
export const PHONE_SLOTS = 4

/**
 * What the computer's sidebar lists before More: seven places, the rest a
 * hover away. Seven is Paul's number (19 Dec): it leaves the alert area room
 * at the bottom of the sidebar. You can still choose which seven.
 */
export const SIDEBAR_PLACES = 7
export const DESKTOP_MAIN = ['/', '/search', '/projects', '/experiments', '/protocols', '/cultures', '/calendar']

const KEY = 'axolotl:nav'
const listeners = new Set<() => void>()
let cache: NavPrefs | null | undefined

const strings = (x: unknown): string[] => (Array.isArray(x) ? x.filter((s): s is string => typeof s === 'string') : [])

function read(): NavPrefs | null {
  if (cache !== undefined) return cache
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) ?? 'null') as Partial<NavPrefs> | null
    cache =
      raw && typeof raw === 'object'
        ? { order: strings(raw.order), hidden: strings(raw.hidden), phone: strings(raw.phone), ...(Array.isArray(raw.main) ? { main: strings(raw.main) } : {}) }
        : null
  } catch {
    cache = null
  }
  return cache
}

function write(p: NavPrefs | null) {
  cache = p
  try {
    if (p) localStorage.setItem(KEY, JSON.stringify(p))
    else localStorage.removeItem(KEY)
  } catch {
    // private window: lasts for this session
  }
  listeners.forEach((l) => l())
}

const subscribe = (fn: () => void) => {
  listeners.add(fn)
  return () => {
    listeners.delete(fn)
  }
}

export const useNavPrefs = () => useSyncExternalStore(subscribe, read, read)
export const saveNavPrefs = (p: NavPrefs) => write(p)
export const resetNavPrefs = () => write(null)

export function defaultPrefs(all: NavEntry[]): NavPrefs {
  return { order: all.map((n) => n.to), hidden: [], phone: all.filter((n) => n.phone).map((n) => n.to) }
}

/**
 * Every place, in your order. Places you never arranged (new in this
 * version) go in after the place they follow in the built-in order.
 */
export function arrange<T extends NavEntry>(all: T[], prefs: NavPrefs | null): T[] {
  if (!prefs) return all.slice()
  const byPath = new Map(all.map((n) => [n.to, n]))
  const out: T[] = prefs.order.map((p) => byPath.get(p)).filter((n): n is T => !!n)
  all.forEach((n, i) => {
    if (out.includes(n)) return
    const before = all.slice(0, i).reverse().find((b) => out.includes(b))
    out.splice(before ? out.indexOf(before) + 1 : 0, 0, n)
  })
  return out
}

/** What the sidebar shows: your order, without what you switched off. */
export function sidebarEntries<T extends NavEntry>(all: T[], prefs: NavPrefs | null): T[] {
  const hidden = new Set(prefs?.hidden ?? [])
  return arrange(all, prefs).filter((n) => !hidden.has(n.to))
}

/** The computer: what the sidebar lists, and what is under its More. Both in your order. */
export function desktopEntries<T extends NavEntry>(all: T[], prefs: NavPrefs | null): { main: T[]; more: T[] } {
  const shown = sidebarEntries(all, prefs)
  const main = new Set(prefs?.main ?? DESKTOP_MAIN)
  const listed = shown.filter((n) => main.has(n.to)).slice(0, SIDEBAR_PLACES)
  return { main: listed, more: shown.filter((n) => !listed.includes(n)) }
}

/** Is this place listed in the computer's sidebar (rather than under More)? */
export const inSidebar = (prefs: NavPrefs | null, path: string) => (prefs?.main ?? DESKTOP_MAIN).includes(path)

/** The phone: what sits on the bar (at most PHONE_SLOTS) and what is under More. */
export function phoneEntries<T extends NavEntry>(all: T[], prefs: NavPrefs | null): { bar: T[]; more: T[] } {
  const shown = sidebarEntries(all, prefs)
  const want = prefs ? prefs.phone : all.filter((n) => n.phone).map((n) => n.to)
  const bar = want.map((p) => shown.find((n) => n.to === p)).filter((n): n is T => !!n).slice(0, PHONE_SLOTS)
  return { bar, more: shown.filter((n) => !bar.includes(n)) }
}

// ------------------------------------------------------------------ edits

const base = (all: NavEntry[], prefs: NavPrefs | null): NavPrefs => {
  const p = prefs ?? defaultPrefs(all)
  // A place that has left the app (Instruments, V2.31.0) must not go on taking one of the seven.
  return { ...p, order: arrange(all, p).map((n) => n.to), ...(p.main ? { main: p.main.filter((x) => all.some((n) => n.to === x)) } : {}) }
}

/** Moves a place up (-1) or down (+1) in the list. */
export function move(all: NavEntry[], prefs: NavPrefs | null, path: string, by: number): NavPrefs {
  const p = base(all, prefs)
  const i = p.order.indexOf(path)
  const j = i + by
  if (i < 0 || j < 0 || j >= p.order.length) return p
  const order = p.order.slice()
  ;[order[i], order[j]] = [order[j], order[i]]
  // The phone's bar follows the same order, so moving up moves it left there too.
  const phone = p.phone.slice().sort((a, b) => order.indexOf(a) - order.indexOf(b))
  return { ...p, order, phone }
}

/** Shows or hides a place. A hidden place leaves the phone's bar too. Something always stays. */
export function setShown(all: NavEntry[], prefs: NavPrefs | null, path: string, shown: boolean): NavPrefs {
  const p = base(all, prefs)
  const hidden = new Set(p.hidden)
  if (shown) hidden.delete(path)
  else hidden.add(path)
  // Any place may be switched off, Settings included in all but name: it is
  // not in this list, so there is always a way back (V2.9.0).
  return { ...p, hidden: [...hidden], phone: shown ? p.phone : p.phone.filter((x) => x !== path), main: (p.main ?? DESKTOP_MAIN).filter((x) => shown || x !== path) }
}

/**
 * Lists a place in the computer's sidebar, or moves it under More. Showing it
 * in the sidebar also switches it on. The sidebar holds SIDEBAR_PLACES; a
 * full one takes nothing more until something leaves it.
 */
export function setInSidebar(all: NavEntry[], prefs: NavPrefs | null, path: string, on: boolean): NavPrefs {
  const p = base(all, prefs)
  const main = new Set(p.main ?? DESKTOP_MAIN)
  if (on && !main.has(path) && main.size >= SIDEBAR_PLACES) return p
  if (on) main.add(path)
  else main.delete(path)
  return { ...p, main: p.order.filter((x) => main.has(x)), hidden: on ? p.hidden.filter((x) => x !== path) : p.hidden }
}

/** Puts a place on the phone's bar or takes it off. Full bar: nothing changes. */
export function setOnPhoneBar(all: NavEntry[], prefs: NavPrefs | null, path: string, on: boolean): NavPrefs {
  const p = base(all, prefs)
  if (!on) return { ...p, phone: p.phone.filter((x) => x !== path) }
  if (p.phone.includes(path) || p.phone.length >= PHONE_SLOTS) return p
  const phone = [...p.phone, path].sort((a, b) => p.order.indexOf(a) - p.order.indexOf(b))
  return { ...p, phone, hidden: p.hidden.filter((x) => x !== path) }
}

/** For tests. */
export function resetNavCacheForTests() {
  cache = undefined
}
