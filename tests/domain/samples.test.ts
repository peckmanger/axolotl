import { describe, expect, it } from 'vitest'
import {
  boxFill,
  boxGrid,
  boxesByUnit,
  firstFreePosition,
  listSamples,
  newBox,
  newSample,
  newUnit,
  nextSampleNumber,
  parsePosition,
  placeOf,
  positionAt,
  positionProblem,
  showSampleNumber,
  toBox,
  toSample,
  type Sample,
} from '../../src/domain/samples'

// V2.13.0. The two things to get right are the numbering, which is permanent,
// and the grid, which decides what the box looks like and what is free.

const unit = newUnit('F3')
const box = newBox(unit, 'Box 1', { rows: 2, cols: 3 })
const at = (n: number, position: string | null, fields: Partial<Sample> = {}) => newSample(n, `S${n}`, { box_id: position ? box.id : null, position, ...fields })

describe('sample numbers', () => {
  it('read as S-0248 and are never handed out twice', () => {
    expect(showSampleNumber(248)).toBe('S-0248')
    expect(showSampleNumber(12345)).toBe('S-12345')
    expect(nextSampleNumber([])).toBe(1)
    const used = [at(1, 'A1'), { ...at(7, null), deleted_at: '2026-12-01T00:00:00Z' }, at(3, 'A2')]
    // The retired one still counts: its number belongs to that tube for ever.
    expect(nextSampleNumber(used)).toBe(8)
  })
})

describe('positions in a box', () => {
  it('counts rows as letters and columns from 1', () => {
    expect(positionAt(0, 0)).toBe('A1')
    expect(positionAt(2, 11)).toBe('C12')
    expect(parsePosition('c12')).toEqual({ row: 2, col: 11 })
    expect(parsePosition('A0')).toBe(null)
    expect(parsePosition('hello')).toBe(null)
    expect(parsePosition(null)).toBe(null)
  })

  it('lays the whole grid out in reading order, with what is in it', () => {
    const grid = boxGrid(box, [at(1, 'A1'), at(2, 'B3')])
    expect(grid.map((c) => c.position)).toEqual(['A1', 'A2', 'A3', 'B1', 'B2', 'B3'])
    expect(grid.filter((c) => c.sample).map((c) => c.position)).toEqual(['A1', 'B3'])
    expect(boxFill(box, [at(1, 'A1'), at(2, 'B3')])).toEqual({ used: 2, size: 6 })
  })

  it('leaves out a tube that has gone, and one in another box', () => {
    const gone = { ...at(1, 'A1'), deleted_at: '2026-12-01T00:00:00Z' }
    const elsewhere = { ...at(2, 'A2'), box_id: 'other-box' }
    expect(boxGrid(box, [gone, elsewhere]).filter((c) => c.sample)).toEqual([])
    expect(boxFill(box, [gone, elsewhere])).toEqual({ used: 0, size: 6 })
  })

  it('offers the first free position, and says when the box is full', () => {
    expect(firstFreePosition(box, [at(1, 'A1')])).toBe('A2')
    const full = ['A1', 'A2', 'A3', 'B1', 'B2', 'B3'].map((p, i) => at(i + 1, p))
    expect(firstFreePosition(box, full)).toBe(null)
  })

  it('explains what is wrong with a position instead of just refusing it', () => {
    expect(positionProblem(box, [], 'A1')).toBe(null)
    expect(positionProblem(box, [], 'hello')).toMatch(/looks like A1/)
    expect(positionProblem(box, [], 'D1')).toMatch(/2 × 3.*last position is B3/)
    const taken = at(248, 'A2')
    expect(positionProblem(box, [taken], 'a2')).toMatch(/S-0248 S248 is already in A2/)
    // Moving a sample to where it already is is not a clash.
    expect(positionProblem(box, [taken], 'A2', taken.id)).toBe(null)
  })
})

describe('the sample table', () => {
  const unitB = newUnit('Fridge 2', { kind: 'fridge' })
  const box2 = newBox(unitB, 'Box 9', { rows: 2, cols: 2 })
  const units = [unit, unitB]
  const boxes = [box, box2]
  const samples: Sample[] = [
    newSample(3, 'Gel-purified insert', { kind: 'dna', box_id: box.id, position: 'A1', stored_on: '2026-11-02' }),
    newSample(1, 'Thawed ring stages', { kind: 'parasite', box_id: box2.id, position: 'B2', stored_on: '2026-12-01', own_ref: 'PF-11' }),
    newSample(2, 'Spare lysate', { kind: 'protein', stored_on: '2026-10-05' }),
    { ...newSample(4, 'Old tube', { box_id: box.id, position: 'A2' }), deleted_at: '2026-12-01T00:00:00Z' },
  ]

  it('says where a sample is in words', () => {
    expect(placeOf(samples[0], boxes, units)).toBe('F3 · Box 1 · A1')
    expect(placeOf(samples[2], boxes, units)).toBe('Not stored yet')
  })

  it('sorts by number by default and leaves out what has gone', () => {
    expect(listSamples(samples, boxes, units).map((s) => s.number)).toEqual([1, 2, 3])
  })

  it('searches the number, the name, your own label and the place', () => {
    const find = (query: string) => listSamples(samples, boxes, units, { query }).map((s) => s.number)
    expect(find('S-0003')).toEqual([3])
    expect(find('lysate')).toEqual([2])
    expect(find('pf-11')).toEqual([1])
    expect(find('Box 1')).toEqual([3])
    expect(find('nothing here')).toEqual([])
  })

  it('filters by kind, freezer, box and what has no place yet', () => {
    expect(listSamples(samples, boxes, units, { kind: 'protein' }).map((s) => s.number)).toEqual([2])
    expect(listSamples(samples, boxes, units, { unit: unitB.id }).map((s) => s.number)).toEqual([1])
    expect(listSamples(samples, boxes, units, { box: box.id }).map((s) => s.number)).toEqual([3])
    expect(listSamples(samples, boxes, units, { unplaced: true }).map((s) => s.number)).toEqual([2])
  })

  it('sorts by name, place and date, and turns round', () => {
    expect(listSamples(samples, boxes, units, { sort: 'name' }).map((s) => s.number)).toEqual([3, 2, 1])
    expect(listSamples(samples, boxes, units, { sort: 'date' }).map((s) => s.number)).toEqual([2, 3, 1])
    expect(listSamples(samples, boxes, units, { sort: 'date', descending: true }).map((s) => s.number)).toEqual([1, 3, 2])
    expect(listSamples(samples, boxes, units, { sort: 'place' }).map((s) => s.number)).toEqual([3, 1, 2])
  })

  it('groups boxes under the freezer they are in', () => {
    const grouped = boxesByUnit(units, boxes)
    expect(grouped.map((g) => [g.unit.name, g.boxes.map((b) => b.name)])).toEqual([
      ['F3', ['Box 1']],
      ['Fridge 2', ['Box 9']],
    ])
  })
})

describe('reading a row back', () => {
  it('keeps a box inside sensible limits and a position in capitals', () => {
    expect(toBox({ id: 'b', unit_id: 'u', name: 'B', rows: 400, cols: 0 })).toMatchObject({ rows: 20, cols: 1 })
    expect(toBox({ id: 'b', unit_id: 'u', name: 'B' })).toMatchObject({ rows: 9, cols: 9 })
    expect(toSample({ id: 's', number: '12', name: 'x', kind: 'rock', position: 'c3' })).toMatchObject({ number: 12, kind: 'other', position: 'C3' })
  })
})
