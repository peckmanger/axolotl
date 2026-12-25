import {
  ageText,
  changeEvent,
  cleanMouseRules,
  DEFAULT_MOUSE_RULES,
  freeMarking,
  groupCages,
  isAlone,
  markingText,
  miceCsv,
  miceIn,
  moveMouse,
  moveWarnings,
  needsOf,
  newCage,
  newMouse,
  nextNumber,
  showCage,
  showMouse,
  sortMice,
  type Cage,
  type Mouse,
  type MouseLookups,
} from '../../src/domain/mice'
import { code128Bars, code128Values } from '../../src/domain/code128'
import { toCsv } from '../../src/domain/csv'

// The Mouse House (V2.M1.0): the rules behind the cages and the cards.

const cage = (n: number, fields: Partial<Cage> = {}) => ({ ...newCage(n), id: `c${n}`, ...fields })
const mouse = (n: number, fields: Partial<Mouse> = {}) => ({ ...newMouse(n), id: `m${n}`, ...fields })
const look: MouseLookups = { cage: () => undefined, mouse: () => undefined, experiment: () => '' }

describe('numbers', () => {
  it('writes them the way the labels do', () => {
    expect(showMouse(248)).toBe('M-0248')
    expect(showCage(14)).toBe('C-014')
  })

  it('never hands the same number out twice, deleted ones included', () => {
    const list = [{ number: 3 }, { number: 7 }, { number: 5 }]
    expect(nextNumber(list)).toBe(8)
    expect(nextNumber([])).toBe(1)
  })
})

describe('markings', () => {
  it('gives the first number nobody in the cage has', () => {
    const mice = [mouse(1, { cage_id: 'c1', marking: 1 }), mouse(2, { cage_id: 'c1', marking: 3 })]
    expect(freeMarking(mice, 'c1')).toBe(2)
  })

  it('has nothing left once all three stripes are taken', () => {
    const mice = [1, 2, 3].map((k) => mouse(k, { cage_id: 'c1', marking: k }))
    expect(freeMarking(mice, 'c1')).toBeNull()
  })

  it('reads the stripes out in words', () => {
    expect(markingText({ marking_scheme: 'tail', marking: 1 })).toBe('Tail · 1 stripe')
    expect(markingText({ marking_scheme: 'tail', marking: 2 })).toBe('Tail · 2 stripes')
    expect(markingText({ marking_scheme: 'tail', marking: null })).toBe('Tail · no stripe')
  })

  it('says so plainly for a scheme it does not draw, rather than guess', () => {
    expect(markingText({ marking_scheme: 'ear', marking: 4 })).toBe('Marking not drawn')
  })
})

describe('what a cage warns about', () => {
  const rules = DEFAULT_MOUSE_RULES

  it('marks a cage with one mouse in it', () => {
    const mice = [mouse(1, { cage_id: 'c1', marking: 1 })]
    expect(isAlone(mice, 'c1', rules)).toBe(true)
    expect(needsOf(mice[0], mice, rules)).toContain('Alone in its cage')
  })

  it('says nothing when the warning is off', () => {
    const mice = [mouse(1, { cage_id: 'c1' })]
    expect(isAlone(mice, 'c1', { ...rules, warnAlone: false })).toBe(false)
  })

  it('notices a mouse with no cage, and two with the same marking', () => {
    expect(needsOf(mouse(1), [mouse(1)], rules)).toEqual(['Has no cage'])
    const pair = [mouse(1, { cage_id: 'c1', marking: 2 }), mouse(2, { cage_id: 'c1', marking: 2 })]
    expect(needsOf(pair[0], pair, rules)).toContain('Same marking as a cage mate')
  })

  it('leaves a mouse that has gone out of it', () => {
    const gone = mouse(1, { cage_id: 'c1', status: 'left' })
    expect(needsOf(gone, [gone], rules)).toEqual([])
    expect(miceIn([gone], 'c1')).toEqual([])
  })
})

describe('moving a mouse', () => {
  const rules = DEFAULT_MOUSE_RULES

  it('writes the move into the history, naming both cages', () => {
    const from = cage(9)
    const to = cage(14)
    const m = mouse(248, { cage_id: 'c9' })
    const move = moveMouse(m, to, [from, to])!
    expect(move.mouse.cage_id).toBe('c14')
    expect(move.event.text).toBe('Moved from C-009 to C-014')
    expect(move.event.from_cage).toBe('c9')
    expect(move.event.to_cage).toBe('c14')
  })

  it('is nothing at all when the mouse is already there', () => {
    const to = cage(14)
    expect(moveMouse(mouse(1, { cage_id: 'c14' }), to, [to])).toBeNull()
  })

  it('asks first when the cage would go over the limit', () => {
    const to = cage(14)
    const mice = [1, 2, 3].map((k) => mouse(k, { cage_id: 'c14', marking: k }))
    const warnings = moveWarnings(mouse(9), to, mice, rules)
    expect(warnings[0]).toContain('would hold 4 mice')
  })

  it('asks first when it would leave one mouse behind on its own', () => {
    const to = cage(14)
    const mice = [mouse(1, { cage_id: 'c9' }), mouse(2, { cage_id: 'c9' })]
    expect(moveWarnings(mice[0], to, mice, rules).some((w) => w.includes('leave one mouse alone'))).toBe(true)
  })
})

describe('the history', () => {
  it('names every field that changed, with what it was', () => {
    const before = mouse(1, { strain: 'BALB/c', genotype: 'WT' })
    const e = changeEvent(before, { ...before, strain: 'C57BL/6J' })!
    expect(e.kind).toBe('changed')
    expect(e.text).toBe('Strain: BALB/c → C57BL/6J')
  })

  it('is nothing when nothing watched changed', () => {
    const m = mouse(1)
    expect(changeEvent(m, { ...m, notes: 'Quiet one' })).toBeNull()
  })

  it('records a mouse leaving as its own kind of line', () => {
    const m = mouse(1)
    expect(changeEvent(m, { ...m, status: 'left' })!.kind).toBe('left')
  })
})

describe('age', () => {
  it('counts days while it is young and weeks after that', () => {
    expect(ageText('2026-12-01', '2026-12-20')).toBe('19 days')
    expect(ageText('2026-10-06', '2026-12-22')).toBe('11 weeks')
    expect(ageText(null, '2026-12-22')).toBe('not known')
  })
})

describe('the lists', () => {
  const cages = [cage(3, { location: 'Rack 1' }), cage(1, { location: 'Rack 2' }), cage(2, { location: 'Rack 1' })]
  const mice = [mouse(1, { cage_id: 'c1' }), mouse(2, { cage_id: 'c1' }), mouse(3, { cage_id: 'c3' })]

  it('sorts cages by number, by how full they are, and by where they stand', () => {
    expect(groupCages(cages, mice, 'none', 'number', () => '')[0].cages.map((c) => c.number)).toEqual([1, 2, 3])
    expect(groupCages(cages, mice, 'none', 'full', () => '')[0].cages[0].number).toBe(1)
    expect(groupCages(cages, mice, 'none', 'location', () => '')[0].cages.map((c) => c.location)).toEqual(['Rack 1', 'Rack 1', 'Rack 2'])
  })

  it('groups them, and puts the ones with nothing to group by last', () => {
    const list = [cage(1, { location: 'Rack 2' }), cage(2)]
    const groups = groupCages(list, [], 'location', 'number', () => '')
    expect(groups.map((g) => g.label)).toEqual(['Rack 2', 'No location'])
  })

  it('sorts mice by a column, both ways', () => {
    const cageNo = (id: string | null) => (id === 'c1' ? 1 : 3)
    const by = (up: boolean) => sortMice(mice, 'cage', up, cageNo, () => 0).map((m) => m.number)
    expect(by(true)).toEqual([1, 2, 3])
    expect(by(false)).toEqual([3, 1, 2])
  })
})

describe('the file a card is saved as', () => {
  it('has one column per fact and the mouse in a row', () => {
    const text = miceCsv([mouse(248, { lab_no: '31', strain: 'C57BL/6J' })], look)
    const [head, body] = text.trim().split('\r\n')
    expect(head.startsWith('Mouse,Lab number,Cage,Marking')).toBe(true)
    expect(body.startsWith('M-0248,31,,Tail · no stripe')).toBe(true)
  })

  it('does not let a cell be read as a formula', () => {
    expect(toCsv([['=2+5']])).toBe("'=2+5\r\n")
  })
})

describe('the barcode', () => {
  it('starts in set B and ends with the check symbol', () => {
    // 104 + 35·1 + 47·2 + 36·3 + 37·4 + 17·5 + 18·6 + 24·7 = 850, and 850 mod 103 = 26.
    expect(code128Values('CODE128')).toEqual([104, 35, 47, 36, 37, 17, 18, 24, 26])
  })

  it('draws the bars widest-first and ends on a bar', () => {
    const { bars, width } = code128Bars('M-0248')
    expect(bars.length).toBeGreaterThan(10)
    expect(width).toBe(11 * (code128Values('M-0248').length) + 13)
  })

  it('refuses something it cannot hold', () => {
    expect(() => code128Values('M\u2013248')).toThrow(/plain letters/)
  })
})

describe('the settings', () => {
  it('falls back to the defaults for anything odd', () => {
    expect(cleanMouseRules(null)).toEqual(DEFAULT_MOUSE_RULES)
    expect(cleanMouseRules({ cageLimit: 0 }).cageLimit).toBe(3)
    expect(cleanMouseRules({ cageLimit: 999 }).cageLimit).toBe(20)
  })

  it('never takes a marking scheme the app does not draw', () => {
    expect(cleanMouseRules({ scheme: 'ear' }).scheme).toBe('tail')
  })
})
