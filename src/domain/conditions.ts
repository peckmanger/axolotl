import type { Module } from './modules'

// Conditions (V2.2.0): one protocol covering several arms — vehicle, 5 mM,
// 10 mM — without being written three times. A conditions element near the
// top defines the arms once. An arm is generic: it carries one or more
// variables, each with a name, a kind and a unit, so arms can differ by a
// concentration, a time point, a cell line, or a concentration crossed with
// a time. Any step below can be marked "per condition" and then reads as
// columns, one per arm, with the numbers and tube labels filled in for each.

export interface ConditionVariable {
  id: string
  name: string
  kind: 'number' | 'text'
  /** For a number: mM, µM, h, … */
  unit?: string
}

export interface ConditionArm {
  id: string
  name: string
  /** Variable id → value as typed. */
  values: Record<string, string>
  /** A control arm. 'vehicle' is the one suggested from the solvent. */
  control?: 'vehicle' | 'positive' | 'negative'
}

export interface ConditionSet {
  variables: ConditionVariable[]
  arms: ConditionArm[]
  /** Each arm is done this many times. */
  replicates: number
  /** What the compound is dissolved in, e.g. "DMSO". A vehicle arm is suggested from it. */
  vehicle?: string
  /** Set when the suggested vehicle arm was removed, so it does not come back. */
  vehicleDismissed?: boolean
}

const newId = () => crypto.randomUUID()

export function newConditionSet(): ConditionSet {
  const conc: ConditionVariable = { id: newId(), name: 'Concentration', kind: 'number', unit: 'µM' }
  return {
    variables: [conc],
    arms: [
      { id: newId(), name: 'Low', values: { [conc.id]: '1' } },
      { id: newId(), name: 'High', values: { [conc.id]: '10' } },
    ],
    replicates: 1,
  }
}

/** a, b, c … z, then aa, ab … — how an arm's tubes are told apart on the bench. */
export function armLetter(i: number): string {
  const a = 'abcdefghijklmnopqrstuvwxyz'
  return i < 26 ? a[i] : a[Math.floor(i / 26) - 1] + a[i % 26]
}

/** How many reactions the arms make: arms × replicates. */
export const reactionCount = (c: ConditionSet) => c.arms.length * Math.max(1, Math.floor(c.replicates || 1))

/** One value of an arm, with its unit: "10 µM". Empty when not set. */
export function armValue(arm: ConditionArm, v: ConditionVariable): string {
  const raw = (arm.values[v.id] ?? '').trim()
  if (!raw) return ''
  // The vehicle arm gets no compound, only the solvent it is dissolved in.
  if (arm.control === 'vehicle' && v.kind === 'number' && Number(raw) === 0) return 'solvent only'
  return v.kind === 'number' && v.unit ? `${raw} ${v.unit}` : raw
}

/** "10 µM · 24 h", for a column head. */
export const armDescription = (c: ConditionSet, arm: ConditionArm) =>
  c.variables
    .map((v) => armValue(arm, v))
    .filter(Boolean)
    .join(' · ')

/**
 * The suggested vehicle arm: when the set names a vehicle and has no vehicle
 * arm yet (and one was not removed before), one is put first, with every
 * number at 0. Only when `suggest` is on (Settings → Protocol editor).
 */
export function withVehicle(c: ConditionSet, suggest: boolean): ConditionSet {
  const vehicle = c.vehicle?.trim()
  const auto = /^Vehicle \(.*\)$/
  // An arm we named follows the solvent as you type it.
  if (vehicle && c.arms.some((a) => a.control === 'vehicle' && auto.test(a.name) && a.name !== `Vehicle (${vehicle})`))
    return { ...c, arms: c.arms.map((a) => (a.control === 'vehicle' && auto.test(a.name) ? { ...a, name: `Vehicle (${vehicle})` } : a)) }
  if (!suggest || !vehicle || c.vehicleDismissed || c.arms.some((a) => a.control === 'vehicle')) return c
  const values = Object.fromEntries(c.variables.filter((v) => v.kind === 'number').map((v) => [v.id, '0']))
  return { ...c, arms: [{ id: newId(), name: `Vehicle (${vehicle})`, values, control: 'vehicle' }, ...c.arms] }
}

/** Removing an arm; removing the vehicle arm stops it being suggested again. */
export function removeArm(c: ConditionSet, id: string): ConditionSet {
  const arm = c.arms.find((a) => a.id === id)
  return { ...c, arms: c.arms.filter((a) => a.id !== id), ...(arm?.control === 'vehicle' ? { vehicleDismissed: true } : {}) }
}

/** The conditions that apply at a module: the nearest conditions element above it. */
export function conditionsFor(modules: Module[], moduleId: string): ConditionSet | null {
  const at = modules.findIndex((m) => m.id === moduleId)
  for (let i = (at < 0 ? modules.length : at) - 1; i >= 0; i--) {
    const m = modules[i]
    if (m.type === 'conditions') return m.set
  }
  return null
}

const COUNTERS = /\{\{(Tube|Fragment|Sample|Plate|Flask|Mix|[A-Z][A-Za-z]*) (\d+)\}\}/g

/**
 * A step's text as one arm reads it: {Concentration} becomes "10 µM", and a
 * numbered item becomes that arm's own — tube 3 is 3a, 3b, 3c across the arms.
 */
export function textForArm(text: string, c: ConditionSet, armIndex: number): string {
  const arm = c.arms[armIndex]
  if (!arm) return text
  const letter = armLetter(armIndex)
  const byName = new Map(c.variables.map((v) => [v.name.trim().toLowerCase(), v]))
  return text
    .replace(COUNTERS, (all, name: string, n: string) => (name === 'Time' || name === 'Temp' ? all : `{{${name} ${n}${letter}}}`))
    .replace(/(?<!\{)\{([^{}\n]+)\}(?!\})/g, (all, name: string) => {
      const v = byName.get(name.trim().toLowerCase())
      return v ? armValue(arm, v) || '—' : all
    })
}
