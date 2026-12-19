import type { CalcSaved, CalculatorModule, Module } from '../domain/modules'
import { conditionsFor, reactionCount, type ConditionSet } from '../domain/conditions'
import { calcDef } from './index'
import { fits, valueFor, type CalcDef, type CalcOutput, type CalcResult, type NumberField, type Values } from './types'

// Chained calculators and per-condition numbers (V2.2.0).
//
// A calculator's result can carry outputs: a concentration, a volume, a mass.
// A later calculator in the protocol can take one as an input, and the
// protocol remembers the link, so changing the stock concentration reflows
// every calculation below it. The same pass fills how-many fields from the
// conditions (arms × replicates) and works a per-condition calculator out
// once per arm.

/** What a step keeps of a result: the headline numbers, the tables and the outputs. */
export function savedFrom(def: CalcDef, inputs: Values, result: CalcResult, savedAt = new Date().toISOString()): CalcSaved {
  return {
    calc: def.id,
    inputs,
    summary: result.summary,
    rows: result.rows.filter((r) => r.strong).map((r) => ({ label: r.label, value: r.value })),
    ...(result.table ? { table: result.table } : {}),
    ...(result.tables ? { tables: result.tables } : {}),
    ...(result.outputs ? { outputs: result.outputs } : {}),
    savedAt,
  }
}

/** Where a calculator could send an output: later calculators with a field that takes it. */
export function targetsFor(modules: Module[], fromId: string, o: CalcOutput): { module: CalculatorModule; field: NumberField }[] {
  const at = modules.findIndex((m) => m.id === fromId)
  const out: { module: CalculatorModule; field: NumberField }[] = []
  for (const m of modules.slice(at + 1)) {
    if (m.type !== 'calculator') continue
    const def = calcDef(m.calc)
    for (const f of def?.fields ?? []) if (f.kind === 'number' && fits(o, f)) out.push({ module: m, field: f })
  }
  return out
}

/** The field of a calculator that counts reactions, PCRs or conditions, if it has one. */
export const countField = (def: CalcDef | undefined) => def?.fields.find((f): f is NumberField => f.kind === 'number' && !!f.count)

export interface ChainRules {
  /** Recompute linked calculators when the one they take from changes. */
  reflow: boolean
  /** Fill how-many fields from the conditions above (arms × replicates). */
  countFromConditions: boolean
}

function setNumber(inputs: Values, f: NumberField, value: string, unit?: string): Values {
  const next = { ...inputs, [f.key]: value }
  if (unit && f.units?.some((u) => u.id === unit)) next[`${f.key}__unit`] = unit
  return next
}

/** A unit label as an arm variable writes it ("µM", "uM", "mM") matched to a field's unit id. */
function unitFromLabel(f: NumberField, label: string | undefined): string | undefined {
  if (!label) return undefined
  const norm = (s: string) => s.trim().toLowerCase().replace('µ', 'u').replace('μ', 'u')
  return f.units?.find((u) => norm(u.label) === norm(label) || norm(u.id) === norm(label))?.id
}

/**
 * The protocol with every chained and per-condition calculator brought up to
 * date, in order, so a change flows all the way down. Only calculators with a
 * link, a per-condition setting or a count field are touched; everything else
 * comes back as it was. A link always points up the protocol, never down, so
 * there is no loop.
 */
export function reflow(modules: Module[], rules: ChainRules, now = new Date().toISOString()): Module[] {
  const out = modules.slice()
  const byId = new Map(out.map((m, i) => [m.id, i]))
  out.forEach((m, i) => {
    if (m.type !== 'calculator') return
    const def = calcDef(m.calc)
    if (!def) return
    const conds = conditionsFor(out, m.id)
    const count = countField(def)
    const follows = rules.countFromConditions && !!conds && !!count && m.countFromConditions !== false
    const linked = rules.reflow && !!m.links && Object.keys(m.links).length > 0
    const perArm = m.perCondition && !!conds && !!m.armField
    if (!follows && !linked && !perArm) return

    let inputs: Values = { ...(m.result?.inputs ?? m.inputs) } as Values
    if (linked)
      for (const [key, link] of Object.entries(m.links!)) {
        const j = byId.get(link.module)
        const from = j !== undefined && j < i ? out[j] : undefined
        const o = from?.type === 'calculator' ? from.result?.outputs?.find((x) => x.key === link.output) : undefined
        const f = def.fields.find((x): x is NumberField => x.kind === 'number' && x.key === key)
        if (o && f && fits(o, f)) {
          const { value, unit } = valueFor(o, f)
          inputs = setNumber(inputs, f, value, unit)
        }
      }
    if (follows) inputs = setNumber(inputs, count!, String(reactionCount(conds!)))

    const changed = JSON.stringify(inputs) !== JSON.stringify(m.result?.inputs ?? m.inputs)
    let next: CalculatorModule = m
    if (changed || (!m.result && (linked || follows))) {
      const r = def.compute(inputs)
      next = { ...m, inputs, result: r.error ? m.result && { ...m.result, inputs, summary: r.error, rows: [], outputs: [] } : savedFrom(def, inputs, r, now) }
      if (r.error && !m.result) next = { ...m, inputs }
    }
    if (perArm) next = { ...next, armResults: armResults(def, inputs, conds!, m.armField!, now) }
    out[i] = next
  })
  return out
}

/** One result per arm: the arm's value goes into the chosen field. */
export function armResults(def: CalcDef, inputs: Values, conds: ConditionSet, armField: { field: string; variable: string }, now: string): Record<string, CalcSaved> {
  const f = def.fields.find((x): x is NumberField => x.kind === 'number' && x.key === armField.field)
  const v = conds.variables.find((x) => x.id === armField.variable)
  const out: Record<string, CalcSaved> = {}
  if (!f || !v) return out
  const highest = conds.arms.filter((a) => a.control !== 'vehicle').reduce<(typeof conds.arms)[number] | undefined>((best, a) => (!best || Number(a.values[v.id]) > Number(best.values[v.id]) ? a : best), undefined)
  for (const arm of conds.arms) {
    if (arm.control === 'vehicle' && highest) {
      // The vehicle arm gets the solvent the strongest arm gets, with no compound.
      const raw = (highest.values[v.id] ?? '').trim()
      const r = def.compute(setNumber(inputs, f, raw, unitFromLabel(f, v.unit)))
      if (!r.error) {
        const s = savedFrom(def, inputs, r, now)
        out[arm.id] = { ...s, summary: `Solvent only, as much as ${highest.name}: ${r.summary}` }
        continue
      }
    }
    const raw = (arm.values[v.id] ?? '').trim()
    const armInputs = setNumber(inputs, f, raw, unitFromLabel(f, v.unit))
    const r = def.compute(armInputs)
    out[arm.id] = r.error ? { calc: def.id, inputs: armInputs, summary: r.error, rows: [], savedAt: now } : savedFrom(def, armInputs, r, now)
  }
  return out
}
