import { newModule, type Module } from '../../src/domain/modules'
import { newProtocol } from '../../src/domain/protocols'
import { closeRun, newRun } from '../../src/domain/runs'
import { outputsOfExperiment, outputsOfRun, toDecision, undecided } from '../../src/domain/runOutputs'

const text = (body: string) => ({ ...newModule('text'), body }) as Module
const checklist = (...items: string[]) => ({ ...newModule('checklist'), items }) as Module
const timer = (label: string) => ({ ...newModule('timer'), label, seconds: 600 }) as Module

const protocol = (name: string, modules: Module[]) => ({ ...newProtocol(name, null), locked: true, modules })

const midiprep = () =>
  protocol('Midiprep', [
    text('Spin down and resuspend in {{Volume 250 µL}} P1.'),
    text('Elute {{Tube 1}} and {{Tube 2}} in 50 µL EB.'),
    checklist('Pool into {{Tube 3}}', 'Label the lid'),
  ])

const digest = () =>
  protocol('Diagnostic digest', [
    text('Cut with EcoRI and HindIII to give {{Fragment 1}} and {{Fragment 2}}.'),
    timer('Incubate {{Mix 1}}'),
    text('Plate 100 µL on LB-amp as {{Plate 1}}.'),
  ])

describe('what a run made', () => {
  it('finds every tube, fragment and plate, once, in the order of the counters', () => {
    const out = outputsOfRun(newRun(midiprep(), 'x-1'))
    expect(out.map((o) => o.label)).toEqual(['Tube 1', 'Tube 2', 'Tube 3'])
    expect(out[0]).toMatchObject({ counter: 'Tube', kind: 'other', protocol: 'Midiprep', stepNo: 2 })
    expect(out[2].stepNo).toBe(3)
  })

  it('leaves #Mix, #Volume and the rest alone, and fills in the usual kind', () => {
    const out = outputsOfRun(newRun(digest(), 'x-1'))
    expect(out.map((o) => o.label)).toEqual(['Fragment 1', 'Fragment 2', 'Plate 1'])
    expect(out.map((o) => o.kind)).toEqual(['dna', 'dna', 'bacteria'])
  })

  it('counts a counter split per condition as its own thing', () => {
    const v = protocol('Arms', [text('Set up {{Tube 1a}}, {{Tube 1b}} and {{Tube 1c}}.')])
    expect(outputsOfRun(newRun(v, null)).map((o) => o.label)).toEqual(['Tube 1a', 'Tube 1b', 'Tube 1c'])
  })

  it('gathers an experiment run by run, oldest first, and skips runs still going', () => {
    const a = closeRun(newRun(midiprep(), 'x-1'), 'finished')
    const b = closeRun({ ...newRun(digest(), 'x-1'), started_at: '2027-01-01T09:00:00Z' }, 'finished')
    const unfinished = newRun(digest(), 'x-1')
    const groups = outputsOfExperiment([b, a, unfinished])
    expect(groups.map((g) => g.protocol)).toEqual(['Midiprep', 'Diagnostic digest'])
    expect(groups.flatMap((g) => g.outputs)).toHaveLength(6)
  })

  it('knows what has not been decided on yet', () => {
    const a = closeRun(newRun(midiprep(), 'x-1'), 'finished')
    const groups = outputsOfExperiment([a])
    const decision = toDecision({ kept: [{ label: 'Tube 1', sample_id: 's1' }], dropped: ['Tube 2'] })
    expect(decision.kept).toEqual([{ label: 'Tube 1', sample_id: 's1' }])
    expect(undecided(groups, [decision]).map((o) => o.label)).toEqual(['Tube 3'])
    expect(undecided(groups, [])).toHaveLength(3)
  })

  it('reads a decision written by an older or broken client without falling over', () => {
    expect(toDecision({})).toEqual({ kept: [], dropped: [] })
    expect(toDecision({ kept: [null, 3, { label: 'Tube 1' }], dropped: ['a', 7] })).toEqual({ kept: [{ label: 'Tube 1', sample_id: '' }], dropped: ['a'] })
  })
})
