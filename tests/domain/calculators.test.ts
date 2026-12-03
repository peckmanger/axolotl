import { calcDef, CALCULATORS } from '../../src/calc'
import { sig } from '../../src/calc/format'
import { defaults, type Values } from '../../src/calc/types'

const run = (id: string, over: Values = {}) => {
  const def = calcDef(id)!
  return def.compute({ ...defaults(def), ...over })
}
const value = (r: ReturnType<typeof run>, label: string) => r.rows.find((x) => x.label.startsWith(label))?.value
const cell = (r: ReturnType<typeof run>, row: string, col: number) => r.table!.rows.find((x) => x[0].startsWith(row))![col]
/** A calculator with several tables (PCR): pick one by its title. */
const tbl = (r: ReturnType<typeof run>, title: string) => r.tables!.find((t) => t.title!.startsWith(title))!
const tcell = (r: ReturnType<typeof run>, title: string, row: string, col: number) => tbl(r, title).rows.find((x) => x[0].startsWith(row))![col]

// Molarity cannot guess a molecular weight, so its blank field is the point.
const NEEDS_A_NUMBER = ['molarity']

describe('every calculator', () => {
  it('computes something sensible from its own defaults', () => {
    for (const def of CALCULATORS.filter((d) => !NEEDS_A_NUMBER.includes(d.id))) {
      const r = def.compute(defaults(def))
      expect(`${def.id}: ${r.error ?? ''}`).toBe(`${def.id}: `)
      expect(r.summary).not.toBe('')
    }
  })

  it('asks for the molecular weight instead of assuming one', () => {
    expect(run('molarity').error).toBe('Pick a compound or enter the molecular weight.')
    expect(calcDef('molarity')!.fields.find((f) => f.key === 'compound')).toMatchObject({ lookup: 'mw', fills: 'mw' })
  })

  it('asks for a number rather than showing NaN when a field is empty', () => {
    for (const def of CALCULATORS) {
      const empty = Object.fromEntries(Object.entries(defaults(def)).map(([k, v]) => [k, Array.isArray(v) ? [] : '']))
      const r = def.compute(empty)
      expect(`${def.id}: ${r.error ? 'asks' : r.summary}`).toBe(`${def.id}: asks`)
      expect(JSON.stringify(r)).not.toMatch(/NaN|Infinity/)
    }
  })
})

describe('significant figures (the bug in the old sheet)', () => {
  it('0.3 mg in 30 ml is 0.001 %, not 0.00 %', () => {
    const r = run('percent', { basis: 'wv', solve: 'percent', mass: '0.3', mass__unit: 'mg', volume: '30', volume__unit: 'ml' })
    expect(value(r, 'Concentration')).toBe('0.001 % (w/v)')
  })
  it('goes to exponent notation rather than rounding a tiny value to zero', () => {
    const r = run('percent', { basis: 'wv', solve: 'percent', mass: '0.3', mass__unit: 'ug', volume: '30', volume__unit: 'ml' })
    expect(value(r, 'Concentration')).toBe('1.00×10^-6 % (w/v)')
  })
  it('keeps three significant figures below 1, and whole numbers whole', () => {
    // Paul reads volumes off the table, so 1,235 µL beats 1.23×10^3 µL.
    expect([sig(0.000123456), sig(1234.5), sig(0.5), sig(1000)]).toEqual(['0.000123', '1,235', '0.5', '1,000'])
  })
})

describe('percentages — w/v, w/w and v/v', () => {
  it('w/v: 5 % in 30 mL is 1.5 g, and the same numbers run backwards', () => {
    expect(value(run('percent', { basis: 'wv', solve: 'amount', percent: '5', volume: '30', volume__unit: 'ml' }), 'Weigh')).toBe('1.5 g')
    expect(value(run('percent', { basis: 'wv', solve: 'percent', mass: '1.5', mass__unit: 'g', volume: '30', volume__unit: 'ml' }), 'Concentration')).toBe('5 % (w/v)')
    expect(value(run('percent', { basis: 'wv', solve: 'total', percent: '5', mass: '1.5', mass__unit: 'g' }), 'Make up to')).toBe('30 mL')
  })

  it('w/w works in grams of mixture, and says how much solvent that leaves', () => {
    const r = run('percent', { basis: 'ww', solve: 'amount', percent: '10', totalMass: '200', totalMass__unit: 'g' })
    expect(value(r, 'Weigh')).toBe('20 g')
    expect(r.summary).toBe('Weigh 20 g into 180 g of solvent, 200 g in all')
    expect(value(run('percent', { basis: 'ww', solve: 'percent', mass: '20', mass__unit: 'g', totalMass: '200', totalMass__unit: 'g' }), 'Concentration')).toBe('10 % (w/w)')
  })

  it('v/v measures a volume out instead of weighing it', () => {
    const r = run('percent', { basis: 'vv', solve: 'amount', percent: '70', volume: '500', volume__unit: 'ml' })
    expect(value(r, 'Measure out')).toBe('350 mL')
    expect(value(run('percent', { basis: 'vv', solve: 'percent', addVol: '350', addVol__unit: 'ml', volume: '500', volume__unit: 'ml' }), 'Concentration')).toBe('70 % (v/v)')
    expect(value(run('percent', { basis: 'vv', solve: 'total', percent: '70', addVol: '350', addVol__unit: 'ml' }), 'Make up to')).toBe('500 mL')
  })
})

describe('molarity and dilution', () => {
  it('1 M NaCl in 100 ml is 5.84 g', () => {
    expect(value(run('molarity', { mw: '58.44' }), 'Weigh')).toBe('5.84 g')
  })
  it('C1V1 = C2V2', () => {
    const r = run('dilution', { c1: '10', c1__unit: 'mM', c2: '1', c2__unit: 'mM', v2: '1', v2__unit: 'ml' })
    expect([value(r, 'Stock'), value(r, 'Diluent')]).toEqual(['100 µL', '900 µL'])
  })
  it('refuses to compare molar with mg/ml, and refuses concentrating', () => {
    expect(run('dilution', { c1__unit: 'mM', c2__unit: 'mgml' }).error).toMatch(/same kind of unit/)
    expect(run('dilution', { c1: '1', c2: '10' }).error).toMatch(/higher than the stock/)
  })
  it('a serial dilution gives one row per tube', () => {
    const r = run('dilution', { mode: 'serial', c1: '10', c1__unit: 'mM', factor: '10', steps: '3', transfer: '100', transfer__unit: 'ul' })
    expect(r.table!.rows.map((x) => x[2])).toEqual(['1 mM', '0.1 mM', '0.01 mM'])
    expect(value(r, 'Diluent per tube')).toBe('900 µL')
  })
})

describe('gels and the centrifuge', () => {
  it('a 1 % 50 ml gel takes 0.5 g agarose', () => {
    expect(value(run('agarose', { percent: '1', volume: '50' }), 'Agarose')).toBe('500 mg')
  })
  it('the gel percentage is free to change', () => {
    expect(value(run('agarose', { percent: '2.5', volume: '100' }), 'Agarose')).toBe('2.5 g')
  })
  it('RCF and RPM convert back to each other', () => {
    const g = run('rcf', { mode: 'rcf', radius: '8.4', rpm: '13000' })
    expect(value(g, 'Force')).toBe('15,871 × g')
    expect(value(run('rcf', { mode: 'rpm', radius: '8.4', rcf: '15871' }), 'Speed')).toBe('13,000 rpm')
  })
})

describe('SDS-PAGE', () => {
  it('the stacking percentage is a real input, not fixed at 4 %', () => {
    const at4 = cell(run('sds_page', { gels: '1', excess: '0', stackVol: '2', stacking: '4' }), '30 % acrylamide', 2)
    const at5 = cell(run('sds_page', { gels: '1', excess: '0', stackVol: '2', stacking: '5' }), '30 % acrylamide', 2)
    expect([at4, at5]).toEqual(['266.67', '333.33'])
  })

  it('buffer volumes follow the stated stock strengths', () => {
    const r = run('sds_page', { gels: '1', excess: '0', resVol: '4', stackVol: '2', resBuf: '4', stackBuf: '8' })
    expect(cell(r, 'Tris buffer', 1)).toBe('1,000') // 4 mL ÷ 4
    expect(cell(r, 'Tris buffer', 2)).toBe('250') // 2 ml ÷ 8
    expect(r.table!.columns[1]).toContain('12 %')
  })

  it('refuses a gel stronger than the acrylamide stock', () => {
    expect(run('sds_page', { resolving: '40', stock: '30' }).error).toMatch(/can't be stronger/)
  })
})

describe('PCR — follows the sheet', () => {
  // The supplied sheet, line for line: 1 PCR, 25 µL, Taq, plasmid at 4 ng/µL, 10 µM
  // primers, 20 % extra. Master mix carries water, buffer, dNTPs and template;
  // primers and enzyme go into each tube.
  const sheet = { polymerase: 'taq', pcrs: '1', volume: '25', templateConc: '4', primerStock: '10', excess: '20', amplicon: '3000' }

  it('splits the master mix from what each tube gets', () => {
    const r = run('pcr', sheet)
    expect(tcell(r, 'Master mix', 'MilliQ', 1)).toBe('18.75')
    expect(tcell(r, 'Master mix', '10× ThermoPol', 1)).toBe('2.5')
    expect(tcell(r, 'Master mix', 'dNTPs', 1)).toBe('0.5')
    expect(tcell(r, 'Master mix', 'Template DNA', 1)).toBe('0.625') // 2.5 ng at 4 ng/µL
    // The sheet's second column: every tube plus 20 %.
    expect(tcell(r, 'Master mix', 'MilliQ', 2)).toBe('22.5')
    expect(tbl(r, 'Master mix').total).toEqual(['Sum master mix', '22.38', '26.85'])

    expect(tcell(r, 'Each tube', 'Master mix', 1)).toBe('22.38')
    expect(tcell(r, 'Each tube', 'Forward primer', 1)).toBe('1.25')
    expect(tcell(r, 'Each tube', 'Taq', 1)).toBe('0.125')
    expect(tbl(r, 'Each tube').total).toEqual(['Sum per tube', '25'])
  })

  it('a gradient is one PCR over several tubes, and scales the mix', () => {
    const single = run('pcr', sheet)
    const grad = run('pcr', { ...sheet, type: 'gradient', gradTubes: '8', annealLow: '55', annealHigh: '68' })
    expect(value(single, 'Tubes')).toBe('1')
    expect(value(grad, 'Tubes')).toBe('8')
    expect(grad.summary).toMatch(/8-tube gradient/)
    expect(tcell(grad, 'Cycler', 'Primer annealing', 2)).toBe('55–68 °C')
    // Eight tubes of the same mix: eight times as much.
    expect(tbl(grad, 'Master mix').total![2]).toBe('214.8')
  })

  it('several PCRs share one mix', () => {
    const r = run('pcr', { ...sheet, pcrs: '4' })
    expect(value(r, 'Tubes')).toBe('4')
    expect(tbl(r, 'Master mix').title).toMatch(/4 tubes plus 20 %/)
  })

  it('the amplicon length sets the elongation time', () => {
    expect(tcell(run('pcr', sheet), 'Cycler', 'Elongation', 3)).toBe('03:00') // 3 kb at 60 s/kb
    expect(tcell(run('pcr', { ...sheet, amplicon: '500' }), 'Cycler', 'Elongation', 3)).toBe('00:30') // never below the floor
    expect(tcell(run('pcr', { ...sheet, polymerase: 'q5' }), 'Cycler', 'Elongation', 3)).toBe('01:30') // Q5 is 30 s/kb
  })

  it('template amounts follow NEB and stay editable', () => {
    expect(tcell(run('pcr', { ...sheet, template: 'genomic', templateConc: '50' }), 'Master mix', 'Template DNA', 1)).toBe('1') // 50 ng at 50 ng/µL
    expect(tcell(run('pcr', { ...sheet, templateNg: '20', templateConc: '10' }), 'Master mix', 'Template DNA', 1)).toBe('2')
    expect(calcDef('pcr')!.notes!.join(' ')).toMatch(/NEB/)
  })

  it('a colony leaves the template out of the mix', () => {
    const r = run('pcr', { ...sheet, template: 'colony' })
    expect(tbl(r, 'Master mix').rows.some((x) => x[0].startsWith('Template'))).toBe(false)
    expect(tbl(r, 'Each tube').note).toMatch(/by hand/)
  })

  it('refuses a primer dilution weaker than the reaction needs', () => {
    expect(run('pcr', { ...sheet, primerStock: '0.1' }).error).toMatch(/at least/)
  })
})

describe('Gibson', () => {
  it('insert amounts follow the pmol ratio', () => {
    const r = run('gibson', { vectorBp: '5000', vectorNg: '50', vectorConc: '50', inserts: [{ name: 'A', bp: '1000', conc: '20' }] })
    // vector 50 ng / (5000 × 0.65) = 0.0154 pmol; insert at 2:1 = 0.0308 pmol = 20 ng
    expect(cell(r, 'A', 2)).toBe('20')
    expect(cell(r, 'A', 3)).toBe('0.031')
  })

  it('the number of fragments is free, and the ratio follows NEB when left empty', () => {
    const four = run('gibson', {
      reaction: '20',
      vectorBp: '5000',
      vectorNg: '50',
      vectorConc: '50',
      inserts: [
        { name: 'A', bp: '1000', conc: '50' },
        { name: 'B', bp: '1000', conc: '50' },
        { name: 'C', bp: '1000', conc: '50' },
      ],
    })
    expect(four.table!.rows).toHaveLength(4)
    expect(four.table!.rows[1][1]).toContain('1:1') // four fragments: 1:1
  })

  it('refuses a reaction the DNA cannot fit into, instead of topping it up', () => {
    const r = run('gibson', {
      reaction: '10',
      vectorBp: '5000',
      vectorNg: '100',
      vectorConc: '10',
      inserts: [
        { name: 'A', bp: '1500', conc: '5' },
        { name: 'B', bp: '1500', conc: '5' },
        { name: 'C', bp: '1500', conc: '5' },
        { name: 'D', bp: '1500', conc: '5' },
      ],
    })
    expect(r.error).toMatch(/more than the .* left/)
    expect(r.error).toMatch(/ng of vector/)
    expect(r.summary).toBe('')
  })

  it('warns when the total pmol is outside what NEB suggests', () => {
    const r = run('gibson', { vectorBp: '5000', vectorNg: '5', vectorConc: '50', inserts: [{ name: 'A', bp: '1000', conc: '20' }] })
    expect(r.warnings.join(' ')).toMatch(/pmol/)
  })
})

describe('master mix and buffers', () => {
  it('scales each component and totals them', () => {
    const r = run('master_mix', { reactions: '10', excess: '10', components: [{ name: 'Buffer', ul: '2' }, { name: 'Water', ul: '8' }] })
    expect(r.table!.total).toEqual(['Total', '10', '110'])
  })
  it('a buffer from stocks makes up the rest with diluent', () => {
    const r = run('medium', { volume: '500', volume__unit: 'ml', components: [{ name: 'Albumax', stock: '10', final: '0.5', unit: '%' }] })
    expect(r.table!.rows[0][4]).toBe('25 mL')
    expect(value(r, 'Water')).toBe('475 mL')
  })
  it('refuses a component that would be stronger than its stock', () => {
    expect(run('medium', { components: [{ name: 'X', stock: '1', final: '2', unit: 'mM' }] }).error).toMatch(/stronger than its stock/)
  })
})
