import { BUILT_IN, newPolymerase, polymerase, polymerases, removePolymerase, resetPolymerase, savePolymerase } from '../../src/calc/polymerases'
import { calcDef } from '../../src/calc'
import { defaults } from '../../src/calc/types'

// Adding a polymerase has to reach the PCR calculator: the mix, the
// elongation speed and the cycler temperatures all come from this record.

const run = (over: Record<string, string> = {}) => {
  const def = calcDef('pcr')!
  return def.compute({ ...defaults(def), pcrs: '1', volume: '25', templateConc: '4', primerStock: '10', amplicon: '3000', ...over })
}
const table = (r: ReturnType<typeof run>, title: string) => r.tables!.find((t) => t.title!.startsWith(title))!
const cell = (r: ReturnType<typeof run>, title: string, row: string, col: number) => table(r, title).rows.find((x) => x[0].startsWith(row))![col]

describe('the polymerase list', () => {
  afterEach(() => {
    localStorage.clear()
    for (const b of BUILT_IN) resetPolymerase(b.id)
  })

  it('starts with the four NEB ones', () => {
    expect(polymerases().map((p) => p.id)).toEqual(['taq', 'onetaq', 'q5', 'q5gc'])
  })

  it('a new polymerase shows up in the calculator and brings its own conditions', () => {
    const mine = { ...newPolymerase(), id: 'phusion', name: 'Phusion', buffer: 'HF buffer', bufferX: 5, ulPer50: 0.5, secPerKb: 30, extendC: 72, cycles: 30 }
    savePolymerase(mine)
    expect(calcDef('pcr')!.fields.find((f) => f.key === 'polymerase')).toMatchObject({ options: expect.arrayContaining([{ id: 'phusion', label: 'Phusion' }]) })

    const r = run({ polymerase: 'phusion' })
    expect(cell(r, 'Master mix', '5× HF buffer', 1)).toBe('5')
    expect(cell(r, 'Each tube', 'Phusion', 1)).toBe('0.25')
    expect(cell(r, 'Cycler', 'Elongation', 2)).toBe('72 °C')
    expect(cell(r, 'Cycler', 'Elongation', 3)).toBe('01:30')
    expect(cell(r, 'Cycler', 'Denaturation', 1)).toBe('30×')

    removePolymerase('phusion')
    expect(polymerases().some((p) => p.id === 'phusion')).toBe(false)
  })

  it('a built-in can be changed to match the lab, and put back again', () => {
    savePolymerase({ ...polymerase('taq'), secPerKb: 90, denatureC: 98 })
    expect(cell(run({ polymerase: 'taq' }), 'Cycler', 'Elongation', 3)).toBe('04:30')
    expect(cell(run({ polymerase: 'taq' }), 'Cycler', 'Denaturation', 2)).toBe('98 °C')
    resetPolymerase('taq')
    expect(cell(run({ polymerase: 'taq' }), 'Cycler', 'Elongation', 3)).toBe('03:00')
  })

  it('survives a reload, because it is kept on the device', () => {
    savePolymerase({ ...polymerase('q5'), name: 'Q5 (our aliquot)' })
    expect(localStorage.getItem('axolotl:polymerases')).toMatch(/our aliquot/)
  })
})
