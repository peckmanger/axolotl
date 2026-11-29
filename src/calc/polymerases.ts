import { useSyncExternalStore } from 'react'

// The polymerases the PCR calculator knows about. The four built-in ones can
// be edited and new ones added, because every lab runs its own conditions:
// the mix, the extension speed and the cycling temperatures all move together
// with the enzyme, so they live on one record.
//
// The list is kept on this device (localStorage). It is a preference, not lab
// data, so it deliberately does not go into the folder or to the server.

export interface Polymerase {
  id: string
  name: string
  /** What the buffer is called on the tube, and how concentrated it is. */
  buffer: string
  bufferX: number
  /** Final concentration of each primer, µM. */
  primerUM: number
  /** Final concentration of each dNTP, µM, and the strength of your dNTP mix, mM. */
  dntpUM: number
  dntpStockMM: number
  /** Enzyme volume for a 50 µL reaction, µL. */
  ulPer50: number
  /** An extra component at a fixed fraction of the reaction, e.g. Q5 GC enhancer. */
  extra?: { name: string; perX: number }
  /** Cycling. Times are seconds; extension comes from the amplicon length. */
  cycles: number
  initialC: number
  initialS: number
  denatureC: number
  denatureS: number
  annealS: number
  extendC: number
  secPerKb: number
  minExtendS: number
  finalS: number
  /** Suggested annealing temperature, °C, when you have nothing better. */
  annealC: number
  builtIn?: boolean
}

// Mix and cycling: NEB's published conditions (January 2025) for each enzyme.
// The shape of the run — 25 cycles, 2 min initial, 20 s denature, 30 s anneal,
// 2 min final extension, 0.5 µM primers, 20 % extra mix — follows Paul's sheet.
export const BUILT_IN: Polymerase[] = [
  {
    id: 'taq',
    name: 'Taq (ThermoPol)',
    buffer: 'ThermoPol buffer',
    bufferX: 10,
    primerUM: 0.5,
    dntpUM: 200,
    dntpStockMM: 10,
    ulPer50: 0.25,
    cycles: 25,
    initialC: 95,
    initialS: 120,
    denatureC: 95,
    denatureS: 20,
    annealS: 30,
    extendC: 68,
    secPerKb: 60,
    minExtendS: 30,
    finalS: 120,
    annealC: 55,
    builtIn: true,
  },
  {
    id: 'onetaq',
    name: 'OneTaq',
    buffer: 'OneTaq standard buffer',
    bufferX: 5,
    primerUM: 0.5,
    dntpUM: 200,
    dntpStockMM: 10,
    ulPer50: 0.25,
    cycles: 25,
    initialC: 94,
    initialS: 120,
    denatureC: 94,
    denatureS: 20,
    annealS: 30,
    extendC: 68,
    secPerKb: 60,
    minExtendS: 30,
    finalS: 120,
    annealC: 55,
    builtIn: true,
  },
  {
    id: 'q5',
    name: 'Q5 High-Fidelity',
    buffer: 'Q5 reaction buffer',
    bufferX: 5,
    primerUM: 0.5,
    dntpUM: 200,
    dntpStockMM: 10,
    ulPer50: 0.5,
    cycles: 25,
    initialC: 98,
    initialS: 120,
    denatureC: 98,
    denatureS: 20,
    annealS: 30,
    extendC: 72,
    secPerKb: 30,
    minExtendS: 20,
    finalS: 120,
    annealC: 60,
    builtIn: true,
  },
  {
    id: 'q5gc',
    name: 'Q5 + GC enhancer',
    buffer: 'Q5 reaction buffer',
    bufferX: 5,
    primerUM: 0.5,
    dntpUM: 200,
    dntpStockMM: 10,
    ulPer50: 0.5,
    extra: { name: 'Q5 High GC enhancer', perX: 5 },
    cycles: 25,
    initialC: 98,
    initialS: 120,
    denatureC: 98,
    denatureS: 20,
    annealS: 30,
    extendC: 72,
    secPerKb: 30,
    minExtendS: 20,
    finalS: 120,
    annealC: 60,
    builtIn: true,
  },
]

const KEY = 'axolotl:polymerases'
let cache: Polymerase[] | null = null
const listeners = new Set<() => void>()

function read(): Polymerase[] {
  if (cache) return cache
  try {
    const raw = localStorage.getItem(KEY)
    const saved = raw ? (JSON.parse(raw) as Polymerase[]) : []
    const edited = new Map(saved.map((p) => [p.id, p]))
    // Built-ins stay in their order; an edited copy replaces the original.
    const list = BUILT_IN.map((p) => ({ ...p, ...(edited.get(p.id) ?? {}) }))
    for (const p of saved) if (!BUILT_IN.some((b) => b.id === p.id)) list.push(p)
    cache = list
    return list
  } catch {
    cache = [...BUILT_IN]
    return cache
  }
}

function write(list: Polymerase[]) {
  cache = list
  try {
    // Only what differs from the built-ins needs keeping.
    const changed = list.filter((p) => {
      const b = BUILT_IN.find((x) => x.id === p.id)
      return !b || JSON.stringify(b) !== JSON.stringify(p)
    })
    localStorage.setItem(KEY, JSON.stringify(changed))
  } catch {
    // private window or storage full: the list still works for this session
  }
  for (const fn of listeners) fn()
}

export const polymerases = () => read()
export const polymerase = (id: string) => read().find((p) => p.id === id) ?? read()[0]

export function savePolymerase(p: Polymerase) {
  const list = read()
  const i = list.findIndex((x) => x.id === p.id)
  write(i < 0 ? [...list, p] : list.map((x, j) => (j === i ? p : x)))
}

export function removePolymerase(id: string) {
  write(read().filter((p) => p.id !== id))
}

/** Puts an edited built-in back to NEB's conditions. */
export function resetPolymerase(id: string) {
  const b = BUILT_IN.find((x) => x.id === id)
  if (b) write(read().map((p) => (p.id === id ? { ...b } : p)))
}

export function newPolymerase(): Polymerase {
  return { ...BUILT_IN[0], id: `pol-${Date.now().toString(36)}`, name: '', builtIn: false }
}

/** Re-renders anything showing the list when it changes. */
export function usePolymerases(): Polymerase[] {
  return useSyncExternalStore(
    (fn) => {
      listeners.add(fn)
      return () => listeners.delete(fn)
    },
    () => read(),
    () => BUILT_IN,
  )
}
