import { sameThingKey, twinOf } from '../../src/domain/labLibrary'
import type { LocalRecord } from '../../src/storage/cache'

const rec = (id: string, data: Record<string, unknown>, lab?: string): LocalRecord => ({ kind: 'plasmids', id, data: { id, ...data }, serverUpdatedAt: null, deleted: false, dirty: false, lab })

it('knows a circular plasmid from any starting base and either strand', () => {
  const key = (sequence: string, circular = true) => sameThingKey('plasmids', { sequence, circular })
  expect(key('AACGTTTGGC')).toBe(key('tttggcaacg'))
  expect(key('AACGTTTGGC')).toBe(key('GCCAAACGTT'))
  expect(key('AACGTTTGGC')).not.toBe(key('AACGTTTGGG'))
  expect(key('AACGTTTGGC', false)).not.toBe(key('TTTGGCAACG', false))
  expect(key('AACGTTTGGC', false)).toBe(key('GCCAAACGTT', false))
  expect(key('')).toBeNull()
})

it('compares a reagent by supplier and catalogue number, and guesses nothing without one', () => {
  expect(sameThingKey('reagents', { supplier: 'Sigma-Aldrich', catalogue_no: 'T-1503' })).toBe(sameThingKey('reagents', { supplier: 'sigma aldrich', catalogue_no: 't1503' }))
  expect(sameThingKey('reagents', { name: 'Tris', supplier: 'Sigma' })).toBeNull()
})

it('only finds a twin that is in the library', () => {
  const a = rec('a', { sequence: 'ACGTA' })
  expect(twinOf('plasmids', a, [a, rec('b', { sequence: 'ACGTA' })])).toBeUndefined()
  expect(twinOf('plasmids', a, [a, rec('b', { sequence: 'ACGTA' }, 'lab')])?.id).toBe('b')
})
