import { calcDef, CALCULATORS } from '../../src/calc'
import { sig } from '../../src/calc/format'
import { defaults, type Values } from '../../src/calc/types'

const run = (id: string, over: Values = {}) => {
  const def = calcDef(id)!
  return def.compute({ ...defaults(def), ...over })
}
const value = (r: ReturnType<typeof run>, label: string) => r.rows.find((x) => x.label.startsWith(label))?.value
const cell = (r: ReturnType<typeof run>, row: string, col: number) => r.table!.rows.find((x) => x[0].startsWith(row))![col]

describe('every calculator', () => {
  it('computes something sensible from its own defaults', () => {
    for (const def of CALCULATORS) {
      const r = def.compute(defaults(def))
      expect(`${def.id}: ${r.error ?? ''}`).toBe(`${def.id}: `)
      expect(r.summary).not.toBe('')
    }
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
    const r = run('percent', { solve: 'percent', mass: '0.3', mass__unit: 'mg', volume: '30', volume__unit: 'ml' })
    expect(value(r, 'Concentration')).toBe('0.001 % (w/v)')
  })
  it('goes to exponent notation rather than rounding a tiny value to zero', () => {
    const r = run('percent', { solve: 'percent', mass: '0.3', mass__unit: 'ug', volume: '30', volume__unit: 'ml' })
    expect(value(r, 'Concentration')).toBe('1.00×10^-6 % (w/v)')
  })
  it('keeps three significant figures over a wide range', () => {
    expect([sig(0.000123456), sig(1234.5), sig(0.5)]).toEqual(['0.000123', '1230', '0.5'])
  })
})

describe('molarity and dilution', () => {
  it('1 M NaCl in 100 ml is 5.84 g', () => {
    expect(value(run('molarity', { mw: '58.44' }), 'Weigh')).toBe('5.84 g')
  })
  it('C1V1 = C2V2', () => {
    const r = run('dilution', { c1: '10', c1__unit: 'mM', c2: '1', c2__unit: 'mM', v2: '1', v2__unit: 'ml' })
    expect([value(r, 'Stock'), value(r, 'Diluent')]).toEqual(['100 µl', '900 µl'])
  })
  it('refuses to compare molar with mg/ml, and refuses concentrating', () => {
    expect(run('dilution', { c1__unit: 'mM', c2__unit: 'mgml' }).error).toMatch(/same kind of unit/)
    expect(run('dilution', { c1: '1', c2: '10' }).error).toMatch(/higher than the stock/)
  })
  it('a serial dilution gives one row per tube', () => {
    const r = run('dilution', { mode: 'serial', c1: '10', c1__unit: 'mM', factor: '10', steps: '3', transfer: '100', transfer__unit: 'ul' })
    expect(r.table!.rows.map((x) => x[2])).toEqual(['1 mM', '0.1 mM', '0.01 mM'])
    expect(value(r, 'Diluent per tube')).toBe('900 µl')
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
    expect([at4, at5]).toEqual(['267', '333'])
  })

  it('buffer volumes follow the stated stock strengths', () => {
    const r = run('sds_page', { gels: '1', excess: '0', resVol: '4', stackVol: '2', resBuf: '4', stackBuf: '8' })
    expect(cell(r, 'Tris buffer', 1)).toBe('1000') // 4 ml ÷ 4
    expect(cell(r, 'Tris buffer', 2)).toBe('250') // 2 ml ÷ 8
    expect(r.table!.columns[1]).toContain('12 %')
  })

  it('refuses a gel stronger than the acrylamide stock', () => {
    expect(run('sds_page', { resolving: '40', stock: '30' }).error).toMatch(/can't be stronger/)
  })
})

describe('PCR', () => {
  it('a 25 µl Q5 reaction: 5 µl buffer, 0.5 µl dNTPs, 1.25 µl of each primer', () => {
    const r = run('pcr', { polymerase: 'q5', volume: '25', reactions: '10', excess: '0', primerStock: '10' })
    expect(cell(r, '5× Q5', 1)).toBe('5')
    expect(cell(r, '10 mM dNTPs', 1)).toBe('0.5')
    expect(cell(r, 'Forward primer', 1)).toBe('1.25')
    expect(cell(r, 'Q5 High-Fidelity polymerase', 1)).toBe('0.25')
  })

  it('template amount and the assumptions are visible and editable', () => {
    expect(value(run('pcr', { template: 'genomic', templateConc: '50' }), 'Template per tube')).toBe('2 µl')
    expect(value(run('pcr', { template: 'plasmid', templateConc: '10' }), 'Template per tube')).toBe('0.5 µl')
    expect(value(run('pcr', { template: 'plasmid', templateNg: '20', templateConc: '10' }), 'Template per tube')).toBe('2 µl')
    expect(calcDef('pcr')!.notes!.join(' ')).toMatch(/NEB/)
  })

  it('scales the whole mix by reactions plus extra, leaving the template out', () => {
    const r = run('pcr', { volume: '25', reactions: '10', excess: '10', templateConc: '10' })
    expect(r.table!.total).toEqual(['Master mix', '24.5', '270'])
  })

  it('refuses a primer stock weaker than the final concentration', () => {
    expect(run('pcr', { primerStock: '0.1' }).error).toMatch(/stronger/)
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
    expect(r.table!.rows[0][4]).toBe('25 ml')
    expect(value(r, 'Water')).toBe('475 ml')
  })
  it('refuses a component that would be stronger than its stock', () => {
    expect(run('medium', { components: [{ name: 'X', stock: '1', final: '2', unit: 'mM' }] }).error).toMatch(/stronger than its stock/)
  })
})
