import { groupSteps, joinStepAbove, keyForDrop, newModule, normaliseSteps, splitStepAt, type Module } from '../../src/domain/modules'

const mods = (...types: Module['type'][]) => types.map((t, i) => newModule(t, `m${i}`))
const shape = (ms: Module[]) => groupSteps(ms).map((g) => g.modules.map((m) => m.id).join('+'))

describe('several modules in one step', () => {
  it('each module is its own step until joined', () => {
    const ms = mods('text', 'plate', 'timer')
    expect(shape(ms)).toEqual(['m0', 'm1', 'm2'])
    const joined = joinStepAbove(ms, 1)
    expect(shape(joined)).toEqual(['m0+m1', 'm2'])
    expect(shape(splitStepAt(joined, 1))).toEqual(['m0', 'm1', 'm2'])
  })

  it('day markers never join a step', () => {
    const ms = mods('text', 'day', 'text')
    expect(shape(joinStepAbove(ms, 1))).toEqual(['m0', 'm1', 'm2'])
    expect(shape(joinStepAbove(ms, 2))).toEqual(['m0', 'm1', 'm2'])
  })

  it('a module dropped between two parts of a step joins it; elsewhere it is a new step', () => {
    const ms = joinStepAbove(mods('text', 'plate', 'timer'), 1)
    expect(keyForDrop(ms, 1)).toBe('m0')
    expect(keyForDrop(ms, 2)).toBeUndefined()
  })

  it('keeps step keys unique when a part of a step is moved away', () => {
    const ms = joinStepAbove(mods('text', 'plate', 'timer'), 1) // m0+m1, m2
    const moved = normaliseSteps([ms[0], ms[2], ms[1]]) // m1 still says step m0, but is no longer next to it
    expect(shape(moved)).toEqual(['m0', 'm2', 'm1'])
    expect(moved.every((m) => m.step === undefined)).toBe(true)
  })
})
