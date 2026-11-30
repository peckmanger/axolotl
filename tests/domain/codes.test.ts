import { compareCodes, isNewCode, nextExperimentCode, nextProjectCode, showCode, storeCode, upgradeCode } from '../../src/domain/codes'

describe('codes', () => {
  it('shows a stored code without its padding', () => {
    expect(showCode('0001-0010-0001')).toBe('1-10-1')
    expect(showCode('0001-0000-0003')).toBe('1-0-3')
    expect(showCode('0012')).toBe('12')
  })
  it('reads one back', () => {
    expect(storeCode('1-10-1')).toBe('0001-0010-0001')
    expect(storeCode(showCode('0001-0000-0003'))).toBe('0001-0000-0003')
  })
  it('hands out project and sub-project numbers', () => {
    const all = [{ code: '0001' }, { code: '0002' }, { code: '0001-0001' }]
    expect(nextProjectCode(all)).toBe('0003')
    expect(nextProjectCode(all, { code: '0001' })).toBe('0001-0002')
    expect(nextProjectCode([], null)).toBe('0001')
  })
  it('puts the empty sub-project slot in for an experiment on a top-level project', () => {
    expect(nextExperimentCode('0001', [])).toBe('0001-0000-0001')
    expect(nextExperimentCode('0001', [{ code: '0001-0000-0001' }])).toBe('0001-0000-0002')
    expect(nextExperimentCode('0001-0002', [])).toBe('0001-0002-0001')
  })
  it('counts deleted codes too, so none is reused', () => {
    expect(nextExperimentCode('0001', [{ code: '0001-0000-0007' }])).toBe('0001-0000-0008')
  })
  it('sorts by number, not by text', () => {
    expect(['0001-0010', '0001-0002'].sort(compareCodes)).toEqual(['0001-0002', '0001-0010'])
  })
  it('upgrades the old numbering', () => {
    expect(upgradeCode('1', 'project')).toBe('0001')
    expect(upgradeCode('1.2', 'project')).toBe('0001-0002')
    expect(upgradeCode('1-3', 'experiment')).toBe('0001-0000-0003')
    expect(upgradeCode('1.2-3', 'experiment')).toBe('0001-0002-0003')
    expect(upgradeCode('1.2.3', 'project')).toBe('0001-0002-0003')
  })
  it('knows a code that is already new', () => {
    expect(isNewCode('0001-0000-0001')).toBe(true)
    expect(isNewCode('1-1')).toBe(false)
  })
})
