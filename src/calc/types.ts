import type { CalcKind } from '../domain/modules'
import { num } from './format'

// A calculator is a list of fields plus a pure compute function. The same
// definitions drive the stand-alone pages, the protocol builder and runs, so
// the maths is written once and tested on its own.

export type Values = Record<string, string | Record<string, string>[]>

export interface Unit {
  id: string
  label: string
  /** Multiply by this to get the base unit (litre, gram, molar). */
  factor: number
  /** Units of different families can't be compared (molar vs mg/ml). */
  family?: string
}

interface FieldBase {
  key: string
  label: string
  hint?: string
  /** Hidden when this returns false, so each mode only shows what it needs. */
  showIf?: (v: Values) => boolean
}

export interface NumberField extends FieldBase {
  kind: 'number'
  /** A how-many field (reactions, PCRs, conditions) that conditions can fill: arms × replicates. */
  count?: true
  default: string
  unit?: string
  units?: Unit[]
  defaultUnit?: string
  placeholder?: string
}
export interface TextField extends FieldBase {
  kind: 'text'
  default: string
  placeholder?: string
  /**
   * Suggest as you type. 'mw' searches the chemical library and your
   * reagents, and fills the field named by `fills` with the molar mass.
   */
  lookup?: 'mw'
  fills?: string
}
export interface SelectField extends FieldBase {
  kind: 'select'
  options: { id: string; label: string }[]
  default: string
}
export interface ListField extends FieldBase {
  kind: 'list'
  item: (NumberField | TextField)[]
  default: Record<string, string>[]
  addLabel: string
  max?: number
}
export type Field = NumberField | SelectField | ListField | TextField

export interface CalcTable {
  /** Shown above the table when a result has more than one. */
  title?: string
  columns: string[]
  rows: string[][]
  total?: string[]
  note?: string
  /** Cells that run down several rows, e.g. "25×" beside the three cycling steps. */
  spans?: { row: number; col: number; rows: number }[]
}

export interface CalcResult {
  /** One line, e.g. "Weigh 0.5 g agarose into 50 mL 1× TAE". */
  summary: string
  rows: { label: string; value: string; strong?: boolean }[]
  table?: CalcTable
  /** Further tables, e.g. the master mix and then each tube. */
  tables?: CalcTable[]
  warnings: string[]
  /** Set when the inputs can't give a sensible answer. */
  error?: string
  /** Numbers another calculator can take as an input (V2.2.0 chaining). */
  outputs?: CalcOutput[]
}

/** What a result can hand on: a concentration, a volume or a mass. */
export type Quantity = 'conc' | 'volume' | 'mass'

export interface CalcOutput {
  key: string
  label: string
  quantity: Quantity
  /** In base units: molar (or mg/mL, %, ×), litres, grams. */
  value: number
  /** The unit it reads best in, e.g. 'mM'. */
  unit: string
  /** For a concentration: molar, mass, percent or fold. Only the same family can be handed on. */
  family?: string
}

export interface CalcDef {
  id: CalcKind
  label: string
  blurb: string
  fields: Field[]
  /** Assumptions, shown under the result rather than hidden in help text. */
  notes?: string[]
  compute(v: Values): CalcResult
}

// ------------------------------------------------------------------ units

export const VOL: Unit[] = [
  { id: 'l', label: 'L', factor: 1 },
  { id: 'ml', label: 'mL', factor: 1e-3 },
  { id: 'ul', label: 'µL', factor: 1e-6 },
  { id: 'nl', label: 'nL', factor: 1e-9 },
]
export const MASS: Unit[] = [
  { id: 'g', label: 'g', factor: 1 },
  { id: 'mg', label: 'mg', factor: 1e-3 },
  { id: 'ug', label: 'µg', factor: 1e-6 },
  { id: 'ng', label: 'ng', factor: 1e-9 },
]
export const MOLAR: Unit[] = [
  { id: 'M', label: 'M', factor: 1 },
  { id: 'mM', label: 'mM', factor: 1e-3 },
  { id: 'uM', label: 'µM', factor: 1e-6 },
  { id: 'nM', label: 'nM', factor: 1e-9 },
]
/** Concentrations of mixed kinds; only units of one family can be compared. */
export const CONC: Unit[] = [
  ...MOLAR.map((u) => ({ ...u, family: 'molar' })),
  { id: 'mgml', label: 'mg/mL', factor: 1, family: 'mass' },
  { id: 'ugml', label: 'µg/mL', factor: 1e-3, family: 'mass' },
  { id: 'ngul', label: 'ng/µL', factor: 1e-3, family: 'mass' },
  { id: 'pct', label: '%', factor: 1, family: 'percent' },
  { id: 'x', label: '×', factor: 1, family: 'fold' },
]

export function unitOf(fields: Field[], v: Values, key: string): Unit {
  const f = fields.find((x) => x.key === key) as NumberField
  const id = (v[`${key}__unit`] as string) ?? f?.defaultUnit
  return f?.units?.find((u) => u.id === id) ?? f?.units?.[0] ?? { id: '', label: f?.unit ?? '', factor: 1 }
}

/** A number field's value in base units (litres, grams, molar). NaN when empty. */
export function base(fields: Field[], v: Values, key: string): number {
  const f = fields.find((x) => x.key === key) as NumberField
  return num(v[key] ?? f?.default) * unitOf(fields, v, key).factor
}

export function defaults(def: CalcDef): Values {
  const out: Values = {}
  for (const f of def.fields) {
    out[f.key] = f.kind === 'list' ? structuredClone(f.default) : f.default
    if (f.kind === 'number' && f.units) out[`${f.key}__unit`] = f.defaultUnit ?? f.units[0].id
  }
  return out
}

/** Inputs saved earlier (e.g. in a protocol) laid over the defaults. */
export function withDefaults(def: CalcDef, saved: Record<string, unknown> | undefined): Values {
  return { ...defaults(def), ...((saved ?? {}) as Values) }
}

export const fail = (error: string, extra: Partial<CalcResult> = {}): CalcResult => ({ summary: '', rows: [], warnings: [], error, ...extra })
export const rowsOf = (v: Values, key: string) => (Array.isArray(v[key]) ? (v[key] as Record<string, string>[]) : [])
export const str = (v: Values, key: string) => String(v[key] ?? '')

/** pmol of double-stranded DNA: ng ÷ (bp × 0.65). */
export const pmol = (ng: number, bp: number) => ng / (bp * 0.65)

/** What a number field takes, judged by its units: a concentration, a volume or a mass. */
export function quantityOf(f: Field): { quantity: Quantity; families?: string[] } | null {
  if (f.kind !== 'number' || !f.units?.length) return null
  if (f.units.some((u) => VOL.some((x) => x.id === u.id && x.factor === u.factor))) return { quantity: 'volume' }
  if (f.units.some((u) => MASS.some((x) => x.id === u.id && x.factor === u.factor))) return { quantity: 'mass' }
  return { quantity: 'conc', families: [...new Set(f.units.map((u) => u.family ?? 'molar'))] }
}

/** Whether an output can go into a field. */
export function fits(o: CalcOutput, f: Field): boolean {
  const q = quantityOf(f)
  if (!q || q.quantity !== o.quantity) return false
  return o.quantity !== 'conc' || (q.families ?? ['molar']).includes(o.family ?? 'molar')
}

/** The field's new value and unit for an output, in the output's own unit when the field has it. */
export function valueFor(o: CalcOutput, f: NumberField): { value: string; unit: string } {
  const units = (f.units ?? []).filter((u) => o.quantity !== 'conc' || (u.family ?? 'molar') === (o.family ?? 'molar'))
  const u = units.find((x) => x.id === o.unit) ?? units.find((x) => o.value / x.factor >= 1 && o.value / x.factor < 1000) ?? units[0]
  const n = o.value / u.factor
  return { value: String(Number(n.toPrecision(6))), unit: u.id }
}
