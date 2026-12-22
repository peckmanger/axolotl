import { blocksOf, blockSummary, insertBlock, materialsOf, moveBlock, newBlock, withBlocks } from '../../src/domain/experimentBuild'
import { newModule, type Module } from '../../src/domain/modules'
import { experimentProtocols, toExperiment, type Experiment } from '../../src/domain/projects'

// V2.18.0 and V2.19.0: the experiment's blocks, and what its protocols use.

const exp = (): Experiment => toExperiment({ id: 'x-1', project_id: 'p-1', code: '0001-0000-0031', name: 'Kelch13 digest check', status: 'planned', settings: {} })
const reagent = (name: string, amount: string, reagentId?: string) => ({ ...newModule('reagent'), name, amount, unit: 'µL', reagentId }) as Module
const incubation = (incubator: string, temperature: string) => ({ ...newModule('incubation'), incubator, temperature }) as Module

describe('the experiment as blocks', () => {
  it('starts from the protocols an older experiment already runs', () => {
    const x = { ...exp(), settings: { protocols: [{ templateId: 't-1' }, { templateId: 't-2' }] } }
    expect(blocksOf(x).map((b) => [b.type, b.templateId])).toEqual([
      ['protocol', 't-1'],
      ['protocol', 't-2'],
    ])
  })

  it('writes the protocol list back out of the protocol blocks, in their order', () => {
    const x = exp()
    const blocks = [newBlock('aim', { text: 'Confirm the midiprep' }), newBlock('protocol', { templateId: 't-2' }), newBlock('protocol', { templateId: 't-1' })]
    const patch = withBlocks(x, blocks)
    expect(patch.protocol_template_id).toBe('t-2')
    expect(experimentProtocols({ ...x, ...patch })).toEqual(['t-2', 't-1'])
    // And reading them back gives what was saved, aim included.
    expect(blocksOf({ ...x, ...patch })[0]).toMatchObject({ type: 'aim', text: 'Confirm the midiprep' })
  })

  it('drops the protocol list when the last protocol block goes', () => {
    const x = { ...exp(), settings: { protocols: [{ templateId: 't-1' }] }, protocol_template_id: 't-1' }
    const patch = withBlocks(x, [newBlock('verdict', { verdict: 'worked' })])
    expect(patch.protocol_template_id).toBeNull()
    expect(experimentProtocols({ ...x, ...patch })).toEqual([])
  })

  it('moves a block and leaves an impossible move alone', () => {
    const a = newBlock('aim')
    const b = newBlock('protocol')
    const c = newBlock('verdict')
    expect(moveBlock([a, b, c], 2, 0).map((x) => x.id)).toEqual([c.id, a.id, b.id])
    expect(moveBlock([a, b, c], 0, 9)).toEqual([a, b, c])
    expect(insertBlock([a, c], b, 1).map((x) => x.id)).toEqual([a.id, b.id, c.id])
  })

  it('says what each block holds in one line', () => {
    expect(blockSummary(newBlock('protocol', { templateId: 't-1' }), () => 'Midiprep')).toBe('Midiprep')
    expect(blockSummary(newBlock('reading', { label: 'OD600', value: '0.42' }))).toBe('OD600 · 0.42')
    expect(blockSummary(newBlock('count', { unit: '%', perArm: { DMSO: '0.4', '10 µM': '2.1' } }))).toBe('DMSO 0.4% · 10 µM 2.1%')
    expect(blockSummary(newBlock('gel', { lanes: ['Ladder', '', 'Cut'] }))).toBe('2 lanes · Ladder')
    expect(blockSummary(newBlock('verdict', { verdict: 'failed' }))).toBe('It did not work')
    expect(blockSummary(newBlock('aim'))).toBe('Nothing written yet')
  })
})

describe('everything the protocols use', () => {
  it('gathers reagents, equipment and instruments, once each', () => {
    const used = materialsOf([
      { name: 'Midiprep', modules: [reagent('NucleoBond midi kit', '1', 'r-1'), reagent('Isopropanol', '700'), incubation('Incubator 2', '37 °C')] },
      { name: 'Digest', modules: [reagent('NucleoBond midi kit', '1', 'r-1'), { ...newModule('equipment'), name: 'Nanodrop', leadDays: 1 } as Module] },
    ])
    expect(used.map((m) => [m.kind, m.name])).toEqual([
      ['reagent', 'NucleoBond midi kit'],
      ['reagent', 'Isopropanol'],
      ['instrument', 'Incubator 2'],
      ['equipment', 'Nanodrop'],
    ])
    expect(used[0]).toMatchObject({ detail: '1 µL', id: 'r-1', protocol: 'Midiprep' })
    expect(used[3].detail).toBe('book 1 day ahead')
  })

  it('leaves out a module that names nothing', () => {
    expect(materialsOf([{ name: 'Empty', modules: [reagent('', '1'), incubation('', '37 °C')] }])).toEqual([])
  })
})
