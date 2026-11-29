import { cloneModule, insertAt, MODULE_INFO, moduleSummary, moveItem, newModule, plateWells, readModules, setPlateFormat, wellRange, type PlateModule } from '../../src/domain/modules'

describe('module set', () => {
  it('has the ten v1 modules, each with a working default', () => {
    expect(MODULE_INFO.map((m) => m.type)).toEqual(['text', 'checklist', 'timer', 'table', 'plate', 'reagent', 'calculator', 'equipment', 'day', 'callout'])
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
