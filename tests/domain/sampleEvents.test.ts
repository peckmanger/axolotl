import { newSample } from '../../src/domain/samples'
import { ancestryOf, familyOf, historyOf, newEvent, thawsIn, toEvent, usedIn } from '../../src/domain/sampleEvents'

const at = (e: ReturnType<typeof newEvent>, when: string) => ({ ...e, at: when })

describe('a sample’s history', () => {
  const s = newSample(1, 'pKelch13 mini')
  const events = [
    at(newEvent(s, 'made', 'Made in X-0031', { experiment_ref: 'x-1' }), '2026-12-21T09:00:00Z'),
    at(newEvent(s, 'out', 'Taken out'), '2026-12-21T11:00:00Z'),
    at(newEvent(s, 'back', 'Put back'), '2026-12-21T12:00:00Z'),
    at(newEvent(s, 'out', 'Taken out'), '2026-12-22T09:00:00Z'),
    at(newEvent(s, 'used', 'Digested', { experiment_ref: 'x-2' }), '2026-12-22T10:00:00Z'),
    at(newEvent(s, 'used', 'Digested again', { experiment_ref: 'x-2' }), '2026-12-22T11:00:00Z'),
    at(newEvent({ id: 'someone-else' }, 'made', 'Another tube'), '2026-12-22T11:00:00Z'),
  ]

  it('is this tube’s own, newest first', () => {
    const h = historyOf(events, s.id)
    expect(h).toHaveLength(6)
    expect(h[0].text).toBe('Digested again')
    expect(h[5].kind).toBe('made')
  })

  it('counts a thaw for every time it came out', () => {
    expect(thawsIn(events, s.id)).toBe(2)
  })

  it('names each experiment that used it once, newest first', () => {
    expect(usedIn(events, s.id)).toEqual([{ experiment_ref: 'x-2', at: '2026-12-22T11:00:00Z' }])
  })

  it('keeps a line short enough for the page, and survives a broken row', () => {
    expect(newEvent(s, 'note', 'x'.repeat(500)).text).toHaveLength(400)
    expect(toEvent({ id: 'e', sample_id: 's', kind: 'not a kind' })).toMatchObject({ kind: 'note', text: '' })
  })
})

describe('a sample’s family', () => {
  const parent = newSample(1, 'pKelch13 mini')
  const a = { ...newSample(3, 'aliquot A'), parent_id: parent.id }
  const b = { ...newSample(2, 'aliquot B'), parent_id: parent.id }
  const gone = { ...newSample(4, 'thrown away'), parent_id: parent.id, deleted_at: '2026-12-22T10:00:00Z' }
  const all = [parent, a, b, gone]

  it('is its parent, its aliquots in number order, and its siblings', () => {
    expect(familyOf(all, parent)).toMatchObject({ parent: null, children: [b, a], siblings: [] })
    expect(familyOf(all, a)).toMatchObject({ parent, children: [], siblings: [b] })
  })

  it('leaves out a sample that has been retired', () => {
    expect(familyOf(all, parent).children.map((c) => c.name)).not.toContain('thrown away')
  })

  it('walks up the parents and stops if they point at each other', () => {
    const grand = newSample(10, 'grand')
    const mid = { ...newSample(11, 'mid'), parent_id: grand.id }
    const kid = { ...newSample(12, 'kid'), parent_id: mid.id }
    expect(ancestryOf([grand, mid, kid], kid).map((s) => s.name)).toEqual(['mid', 'grand'])
    const loopA = newSample(20, 'a')
    const loopB = { ...newSample(21, 'b'), parent_id: loopA.id }
    // a is b's parent and b is a's: the walk stops rather than going round.
    expect(ancestryOf([{ ...loopA, parent_id: loopB.id }, loopB], loopB).map((s) => s.name)).toEqual(['a'])
  })
})
