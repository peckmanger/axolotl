import { calcDef } from '../../src/calc'
import { reflow, savedFrom, targetsFor } from '../../src/calc/chain'
import { niceDown, niceUp } from '../../src/calc/stock'
import { defaults, type Values } from '../../src/calc/types'
import { armLetter, reactionCount, removeArm, textForArm, withVehicle, type ConditionSet } from '../../src/domain/conditions'
import type { CalculatorModule, Module } from '../../src/domain/modules'

const run = (id: string, over: Values = {}) => {
  const def = calcDef(id)!
  return def.compute({ ...defaults(def), ...over })
}
const row = (r: ReturnType<typeof run>, label: string) => r.rows.find((x) => x.label.startsWith(label))?.value

const calc = (id: string, calcId: string, over: Values = {}, extra: Partial<CalculatorModule> = {}): CalculatorModule => {
  const def = calcDef(calcId)!
  const inputs = { ...defaults(def), ...over }
  return { id, type: 'calculator', calc: calcId as CalculatorModule['calc'], inputs, result: savedFrom(def, inputs, def.compute(inputs), 't0'), ...extra }
}

const set = (over: Partial<ConditionSet> = {}): ConditionSet => ({
  variables: [{ id: 'c', name: 'Concentration', kind: 'number', unit: 'µM' }],
  arms: [
    { id: 'lo', name: 'Low', values: { c: '1' } },
    { id: 'hi', name: 'High', values: { c: '10' } },
  ],
  replicates: 3,
  ...over,
})

describe('stock and working solution', () => {
  it('works through the 10 mM in 40 mL from a 100 mM DMSO stock example, and says 10 % DMSO is too much', () => {
    const r = run('stock', { stock: '100', stock__unit: 'mM', working: '10', working__unit: 'mM', workVol: '40', workVol__unit: 'ml', mw: '319.9' })
    expect(r.error).toBeUndefined()
    expect(row(r, 'Stock per condition')).toBe('4 mL')
    expect(row(r, 'Diluent per condition')).toBe('36 mL')
    expect(row(r, 'DMSO in each condition')).toBe('10 %')
    expect(r.warnings?.[0]).toMatch(/10 % DMSO .* above your limit of 0.5 %\. A stock of 2 M or more/)
  })

  it('gives the mass to weigh and warns about sub-microlitre volumes', () => {
    const r = run('stock', { mw: '100', stock: '100', stock__unit: 'mM', stockVol: '1', stockVol__unit: 'ml', working: '1', working__unit: 'uM', workVol: '0.5', workVol__unit: 'ml' })
    expect(row(r, 'Weigh')).toBe('10 mg')
    expect(r.warnings?.some((w) => /below 1 µL/.test(w))).toBe(true)
  })

  it('rounds suggestions to round numbers', () => {
    expect([niceUp(1.3), niceUp(2000), niceUp(4.9)]).toEqual([2, 2000, 5])
    expect([niceDown(1.3), niceDown(4.9), niceDown(700)]).toEqual([1, 2, 500])
  })
})

describe('chained calculators', () => {
  it('offers a result only to calculators further down with a field that takes it', () => {
    const a = calc('a', 'stock')
    const b = calc('b', 'dilution')
    const o = a.result!.outputs!.find((x) => x.key === 'working')!
    expect(targetsFor([a, b], 'a', o).map((t) => `${t.module.id}.${t.field.key}`)).toContain('b.c1')
    expect(targetsFor([b, a], 'a', o)).toEqual([])
  })

  it('reflows a linked calculator when the one above changes', () => {
    const a = calc('a', 'stock', { working: '10', working__unit: 'mM' })
    const b = calc('b', 'dilution', { c2: '1', c2__unit: 'mM' }, { links: { c1: { module: 'a', output: 'working' } } })
    const first = reflow([a, b], { reflow: true, countFromConditions: true }) as CalculatorModule[]
    expect(first[1].inputs.c1).toBe('10')
    expect(first[1].inputs.c1__unit).toBe('mM')

    const changed = calc('a', 'stock', { working: '20', working__unit: 'mM' })
    const second = reflow([changed, first[1]], { reflow: true, countFromConditions: true }) as CalculatorModule[]
    expect(second[1].inputs.c1).toBe('20')
    expect(second[1].result!.summary).not.toBe(first[1].result!.summary)
  })

  it('leaves links alone when the setting is off', () => {
    const a = calc('a', 'stock', { working: '20', working__unit: 'mM' })
    const b = calc('b', 'dilution', { c1: '5', c1__unit: 'mM' }, { links: { c1: { module: 'a', output: 'working' } } })
    const out = reflow([a, b], { reflow: false, countFromConditions: true }) as CalculatorModule[]
    expect(out[1].inputs.c1).toBe('5')
  })

  it('counts PCRs from the conditions above: arms × replicates', () => {
    const conds: Module = { id: 'k', type: 'conditions', set: set() }
    const pcr = calc('p', 'pcr')
    const [, p] = reflow([conds, pcr], { reflow: true, countFromConditions: true }) as [Module, CalculatorModule]
    expect(p.inputs.pcrs).toBe('6')
    const [, off] = reflow([conds, { ...pcr, countFromConditions: false }], { reflow: true, countFromConditions: true }) as [Module, CalculatorModule]
    expect(off.inputs.pcrs).toBe('1')
  })

  it('works a calculator out once per arm, with the vehicle getting the solvent of the strongest arm', () => {
    const s = withVehicle(set({ vehicle: 'DMSO' }), true)
    const conds: Module = { id: 'k', type: 'conditions', set: s }
    const st = calc('s', 'stock', { stock: '10', stock__unit: 'mM', workVol: '1', workVol__unit: 'ml' }, { perCondition: true, armField: { field: 'working', variable: 'c' } })
    const [, out] = reflow([conds, st], { reflow: true, countFromConditions: true }) as [Module, CalculatorModule]
    const veh = s.arms.find((a) => a.control === 'vehicle')!
    expect(out.armResults!.lo.rows.find((r) => r.label === 'Stock per condition')!.value).toBe('100 nL')
    expect(out.armResults!.hi.rows.find((r) => r.label === 'Stock per condition')!.value).toBe('1 µL')
    expect(out.armResults![veh.id].summary).toMatch(/^Solvent only, as much as High/)
  })
})

describe('conditions', () => {
  it('adds a vehicle arm when a solvent is named, follows its name, and stays gone once removed', () => {
    const s = withVehicle(set({ vehicle: 'D' }), true)
    expect(s.arms[0]).toMatchObject({ name: 'Vehicle (D)', control: 'vehicle', values: { c: '0' } })
    const typed = withVehicle({ ...s, vehicle: 'DMSO' }, true)
    expect(typed.arms[0].name).toBe('Vehicle (DMSO)')
    expect(typed.arms).toHaveLength(3)
    const gone = removeArm(typed, typed.arms[0].id)
    expect(withVehicle(gone, true).arms).toHaveLength(2)
    expect(withVehicle(set({ vehicle: 'DMSO' }), false).arms).toHaveLength(2)
  })

  it('puts each arm into a per-condition text: values and lettered tubes', () => {
    const s = set()
    expect(textForArm('Add {Concentration} to {{Tube 3}} at {{Time 1}}', s, 1)).toBe('Add 10 µM to {{Tube 3b}} at {{Time 1}}')
    expect(armLetter(0) + armLetter(25) + armLetter(26)).toBe('azaa')
    expect(reactionCount(s)).toBe(6)
  })
})

describe('the vehicle arm in per-condition text', () => {
  it('reads "solvent only" instead of 0 µM, and keeps its other values', () => {
    const s = withVehicle(set({ vehicle: 'DMSO', variables: [{ id: 'c', name: 'Concentration', kind: 'number', unit: 'µM' }, { id: 't', name: 'Time', kind: 'number', unit: 'h' }] }), true)
    s.arms[0].values.t = '24'
    expect(textForArm('Add {Concentration} for {Time}', s, 0)).toBe('Add solvent only for 24 h')
    expect(textForArm('Add {Concentration} for {Time}', s, 1)).toBe('Add 1 µM for —')
  })
})
