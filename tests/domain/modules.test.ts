import { cloneModule, insertAt, MODULE_INFO, moduleSummary, moveItem, newModule, nextDayMarker, plateWells, readModules, setPlateFormat, wellRange, type PlateModule } from '../../src/domain/modules'

describe('module set', () => {
  it('has every element, each with a working default', () => {
    expect(MODULE_INFO.map((m) => m.type)).toEqual([
      'text',
      'checklist',
      'timer',
      'table',
      'plate',
      'reagent',
      'calculator',
      'equipment',
      'day',
      'callout',
      'incubation',
      'imaging',
      'gel',
      'conditions',
      // The DNA tools and the instruments (V2.20.0–V2.22.0), and the section
      // that gathers the DNA at the top of a protocol (V2.25.0).
      'dna_used',
      'sequence',
      'pcr',
      'digest',
      'gibson',
      'instrument',
      'mice',
    ])
    for (const { type } of MODULE_INFO) {
      const m = newModule(type)
      expect(m.type).toBe(type)
      expect(moduleSummary(m)).toBeTruthy()
    }
  })

  it('reading modules from a file drops anything it cannot understand', () => {
    expect(readModules([newModule('text', 'a'), { type: 'hologram', id: 'b' }, null, { type: 'timer' }]).map((m) => m.id)).toEqual(['a'])
    expect(readModules('nope')).toEqual([])
  })

  it('duplicating a plate gives new ids but keeps the layout', () => {
    const p = newModule('plate') as PlateModule
    p.wells = { A1: p.conditions[0].id }
    const c = cloneModule(p) as PlateModule
    expect(c.id).not.toBe(p.id)
    expect(c.conditions[0].id).not.toBe(p.conditions[0].id)
    expect(c.wells.A1).toBe(c.conditions[0].id)
  })
})

describe('reordering', () => {
  const l = ['a', 'b', 'c', 'd']
  it('moves an item to before another', () => {
    expect(moveItem(l, 3, 0)).toEqual(['d', 'a', 'b', 'c'])
    expect(moveItem(l, 0, 2)).toEqual(['b', 'a', 'c', 'd'])
    expect(moveItem(l, 0, 4)).toEqual(['b', 'c', 'd', 'a'])
    expect(moveItem(l, 1, 1)).toEqual(l)
    expect(moveItem(l, 1, 2)).toEqual(l)
  })
  it('inserts at a position, clamped to the list', () => {
    expect(insertAt(l, 1, 'x')).toEqual(['a', 'x', 'b', 'c', 'd'])
    expect(insertAt(l, 99, 'x')).toEqual([...l, 'x'])
  })
})

describe('plates', () => {
  it('knows every format', () => {
    expect(plateWells(6)).toEqual(['A1', 'A2', 'A3', 'B1', 'B2', 'B3'])
    expect(plateWells(96)).toHaveLength(96)
    expect(plateWells(384).at(-1)).toBe('P24')
  })
  it('paints a rectangle whichever way you drag', () => {
    expect(wellRange('B3', 'A2')).toEqual(['A2', 'A3', 'B2', 'B3'])
  })
  it('switching to a smaller plate drops wells that no longer exist', () => {
    const p = { ...(newModule('plate') as PlateModule), wells: { A1: 'c', H12: 'c' } }
    expect(setPlateFormat(p, 24).wells).toEqual({ A1: 'c' })
  })
})

describe('day markers', () => {
  const day = (id: string, n: number, label?: string) => ({ id, type: 'day' as const, day: n, label: label ?? `Day ${n}` })

  it('the first one is Day 1', () => {
    expect(nextDayMarker([])).toEqual({ day: 1, label: 'Day 1' })
    expect(nextDayMarker([{ id: 'a', type: 'text', body: 'x' }])).toEqual({ day: 1, label: 'Day 1' })
  })
  it('counts on from the markers already there', () => {
    expect(nextDayMarker([day('a', 1), { id: 'b', type: 'text', body: 'x' }, day('c', 2)])).toEqual({ day: 3, label: 'Day 3' })
  })
  it('keeps the wording in use', () => {
    expect(nextDayMarker([day('a', 1, 'Harvest 1')])).toEqual({ day: 2, label: 'Harvest 2' })
    expect(nextDayMarker([day('a', 2, 'Day 2 (morning)')])).toEqual({ day: 3, label: 'Day 3 (morning)' })
    expect(nextDayMarker([day('a', 4, 'Thaw')])).toEqual({ day: 5, label: 'Day 5' })
  })
})
