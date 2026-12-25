import { describe, expect, it } from 'vitest'
import { DEFAULT_MOUSE_RULES, newMouse, type MouseRules } from '../../src/domain/mice'
import {
  bleedDue,
  countTrack,
  discardCsv,
  endpointState,
  growthPerDay,
  newDiscard,
  newReading,
  projectedCount,
  readingsCsv,
  readingsOf,
  reuseState,
  toDiscard,
  toReading,
} from '../../src/domain/miceWatch'
import { applyMiceModule } from '../../src/mice/linkMice'
import { bleedReminderEvent, mouseEventId, sameMouseReminder } from '../../src/domain/miceCalendar'
import { newModule, type MiceModule } from '../../src/domain/modules'

const rules: MouseRules = DEFAULT_MOUSE_RULES
const at = (iso: string) => new Date(iso)
const count = (mouseId: string, iso: string, value: number) => newReading(mouseId, 'parasitaemia', { parasitaemia: value }, at(iso))

describe('readings', () => {
  it('reads a row back, dropping what makes no sense', () => {
    const r = toReading({ id: 'r1', mouse_id: 'm1', kind: 'nonsense', parasitaemia: '2.5', volume_ul: '', at: '2026-12-20T09:00:00.000Z' })
    expect(r.kind).toBe('note')
    expect(r.parasitaemia).toBe(2.5)
    expect(r.volume_ul).toBeNull()
  })

  it('puts one mouse\u2019s readings in time order', () => {
    const list = [count('m2', '2026-12-20T09:00:00.000Z', 9), count('m1', '2026-12-21T09:00:00.000Z', 2), count('m1', '2026-12-20T09:00:00.000Z', 1)]
    expect(readingsOf(list, 'm1').map((r) => r.parasitaemia)).toEqual([1, 2])
  })
})

describe('growth', () => {
  it('is null until there are two counts far enough apart', () => {
    expect(growthPerDay([count('m1', '2026-12-20T09:00:00.000Z', 1)])).toBeNull()
    expect(growthPerDay([count('m1', '2026-12-20T09:00:00.000Z', 1), count('m1', '2026-12-20T11:00:00.000Z', 2)])).toBeNull()
  })

  it('is the fold change per day between the last two counts', () => {
    const list = [count('m1', '2026-12-20T09:00:00.000Z', 1), count('m1', '2026-12-21T09:00:00.000Z', 3)]
    expect(growthPerDay(list)).toBeCloseTo(3, 10)
  })

  it('allows for counts less than a day apart', () => {
    // Doubling in 12 h is fourfold in 24 h.
    const list = [count('m1', '2026-12-20T09:00:00.000Z', 1), count('m1', '2026-12-20T21:00:00.000Z', 2)]
    expect(growthPerDay(list)).toBeCloseTo(4, 10)
  })

  it('carries the last count forward at that rate', () => {
    const list = [count('m1', '2026-12-20T09:00:00.000Z', 1), count('m1', '2026-12-21T09:00:00.000Z', 2)]
    const p = projectedCount(list, at('2026-12-22T09:00:00.000Z'))!
    expect(p.value).toBeCloseTo(4, 6)
    expect(p.estimated).toBe(true)
  })

  it('shows an old count as it was read, rather than guessing', () => {
    const list = [count('m1', '2026-12-10T09:00:00.000Z', 1), count('m1', '2026-12-11T09:00:00.000Z', 2)]
    const p = projectedCount(list, at('2026-12-25T09:00:00.000Z'))!
    expect(p.value).toBe(2)
    expect(p.estimated).toBe(false)
  })

  it('never carries a count past 100 %', () => {
    const list = [count('m1', '2026-12-20T09:00:00.000Z', 20), count('m1', '2026-12-21T09:00:00.000Z', 60)]
    expect(projectedCount(list, at('2026-12-22T09:00:00.000Z'))!.value).toBe(100)
  })

  it('draws the counts, then now, then where it is heading', () => {
    const list = [count('m1', '2026-12-20T09:00:00.000Z', 1), count('m1', '2026-12-21T09:00:00.000Z', 2)]
    const track = countTrack(list, at('2026-12-21T21:00:00.000Z'), 20)
    expect(track.map((p) => p.kind)).toEqual(['count', 'count', 'now', 'ahead'])
    expect(track[track.length - 1].value).toBeLessThanOrEqual(20.000001)
  })

  it('draws no estimate when the last count is too old', () => {
    const list = [count('m1', '2026-12-01T09:00:00.000Z', 1), count('m1', '2026-12-02T09:00:00.000Z', 2)]
    expect(countTrack(list, at('2026-12-20T09:00:00.000Z'), 20).map((p) => p.kind)).toEqual(['count', 'count'])
  })
})

describe('the endpoint', () => {
  const mouse = newMouse(7, { id: 'm1', status: 'study', infected_on: '2026-12-18' })

  it('says nothing without a count', () => {
    expect(endpointState(mouse, [], rules, at('2026-12-21T09:00:00.000Z')).state).toBe('none')
  })

  it('is over once a count reaches it', () => {
    const got = endpointState(mouse, [count('m1', '2026-12-21T09:00:00.000Z', 20)], rules, at('2026-12-21T10:00:00.000Z'))
    expect(got.state).toBe('over')
    expect(got.estimated).toBe(false)
  })

  it('is over on the estimate as well, and says it is an estimate', () => {
    const list = [count('m1', '2026-12-20T09:00:00.000Z', 6), count('m1', '2026-12-21T09:00:00.000Z', 12)]
    const got = endpointState(mouse, list, rules, at('2026-12-22T09:00:00.000Z'))
    expect(got.state).toBe('over')
    expect(got.estimated).toBe(true)
  })

  it('is near when it gets there within a day', () => {
    const list = [count('m1', '2026-12-20T09:00:00.000Z', 5), count('m1', '2026-12-21T09:00:00.000Z', 10)]
    const got = endpointState(mouse, list, rules, at('2026-12-21T10:00:00.000Z'))
    expect(got.state).toBe('near')
    expect(got.reachesAt).not.toBeNull()
  })

  it('uses the mouse\u2019s own endpoint over the one in Settings', () => {
    const own = { ...mouse, endpoint_percent: 5 }
    expect(endpointState(own, [count('m1', '2026-12-21T09:00:00.000Z', 6)], rules, at('2026-12-21T10:00:00.000Z')).state).toBe('over')
    expect(endpointState(mouse, [count('m1', '2026-12-21T09:00:00.000Z', 6)], rules, at('2026-12-21T10:00:00.000Z')).state).toBe('below')
  })
})

describe('tail bleeds', () => {
  const mouse = newMouse(7, { id: 'm1', status: 'study', infected_on: '2026-12-18' })

  it('counts from the day it was infected until one is taken', () => {
    const due = bleedDue(mouse, [], rules, '2026-12-21')!
    expect(due.day).toBe('2026-12-20')
    expect(due.from).toBe('infection')
    expect(due.overdueDays).toBe(1)
  })

  it('counts from the last bleed once there is one', () => {
    const bled = [newReading('m1', 'bleed', { volume_ul: 20 }, at('2026-12-21T09:00:00.000Z'))]
    const due = bleedDue(mouse, bled, rules, '2026-12-21')!
    expect(due.day).toBe('2026-12-23')
    expect(due.from).toBe('bleed')
    expect(due.overdueDays).toBe(0)
  })

  it('is nothing for a mouse that is not on a study', () => {
    expect(bleedDue(newMouse(8, { id: 'm2' }), [], rules, '2026-12-21')).toBeNull()
  })

  it('follows the interval set on the mouse itself', () => {
    expect(bleedDue({ ...mouse, bleed_every_days: 7 }, [], rules, '2026-12-21')!.day).toBe('2026-12-25')
  })
})

describe('reuse after a transfection', () => {
  const mouse = newMouse(9, { id: 'm1', transfected: true, infected_on: '2026-11-01', status: 'study' })

  it('waits the weeks from Settings', () => {
    const got = reuseState(mouse, [], rules, '2026-11-20')
    expect(got.state).toBe('waiting')
    expect(got.readyOn).toBe('2026-12-13')
  })

  it('becomes reusable once they are up', () => {
    expect(reuseState(mouse, [], rules, '2026-12-14').state).toBe('reusable')
  })

  it('stops for good at a single positive count', () => {
    const got = reuseState(mouse, [count('m1', '2026-11-10T09:00:00.000Z', 0.4)], rules, '2026-12-20')
    expect(got.state).toBe('positive')
    expect(got.lastPositive).toBe('2026-11-10')
  })

  it('does not apply to a mouse that was never transfected', () => {
    expect(reuseState({ ...mouse, transfected: false }, [], rules, '2026-12-20').state).toBe('not-waiting')
  })

  it('counts a zero as not positive', () => {
    expect(reuseState(mouse, [count('m1', '2026-11-10T09:00:00.000Z', 0)], rules, '2026-12-20').state).toBe('reusable')
  })
})

describe('the Mice element', () => {
  const element = (): MiceModule => {
    const m = newModule('mice') as MiceModule
    return { ...m, mouseIds: ['m1'], groups: [{ id: 'g1', name: 'Treated', mouseIds: ['m1'] }], infection: true, parasite: 'P. berghei ANKA', cellLine: 'ANKA-GFP', transfection: true }
  }

  it('puts a mouse on the study, with day 0 and its group', () => {
    const got = applyMiceModule(newMouse(1, { id: 'm1' }), element(), 'x1', 'Berghei study', at('2026-12-21T09:00:00.000Z'))!
    expect(got.mouse.status).toBe('study')
    expect(got.mouse.study_group).toBe('Treated')
    expect(got.mouse.infected_on).toBe('2026-12-21')
    expect(got.mouse.transfected).toBe(true)
    expect(got.text).toContain('Berghei study')
  })

  it('changes nothing the second time, so no line is written twice', () => {
    const first = applyMiceModule(newMouse(1, { id: 'm1' }), element(), 'x1', 'Berghei study', at('2026-12-21T09:00:00.000Z'))!
    expect(applyMiceModule(first.mouse, element(), 'x1', 'Berghei study', at('2026-12-22T09:00:00.000Z'))).toBeNull()
  })

  it('never moves the day a mouse was infected', () => {
    const mouse = newMouse(1, { id: 'm1', infected_on: '2026-12-01' })
    const got = applyMiceModule(mouse, element(), 'x1', 'Berghei study', at('2026-12-21T09:00:00.000Z'))!
    expect(got.mouse.infected_on).toBe('2026-12-01')
  })

  it('leaves a mouse that has left the colony as it is', () => {
    const mouse = newMouse(1, { id: 'm1', status: 'left' })
    expect(applyMiceModule(mouse, element(), 'x1', 'Berghei study', at('2026-12-21T09:00:00.000Z'))!.mouse.status).toBe('left')
  })
})

describe('the mouse calendar', () => {
  const mouse = newMouse(7, { id: '7f1a2b3c-4d5e-4f60-8123-456789abcdef', status: 'study', infected_on: '2026-12-20', experiment_ref: 'x1' })

  it('makes one id per mouse, the same on every device', () => {
    const id = mouseEventId(mouse.id)
    expect(id).toBe(mouseEventId(mouse.id))
    expect(id).not.toBe(mouse.id)
    expect(id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/)
  })

  it('writes the next bleed, naming the experiment', () => {
    const e = bleedReminderEvent(mouse, [], rules, 'Berghei study', at('2026-12-21T09:00:00.000Z'))!
    expect(e.day).toBe('2026-12-22')
    expect(e.title).toContain('M-0007')
    expect(e.notes).toContain('Berghei study')
    expect(e.id).toBe(mouseEventId(mouse.id))
  })

  it('says so when the endpoint has been passed', () => {
    const list = [count(mouse.id, '2026-12-21T09:00:00.000Z', 30)]
    expect(bleedReminderEvent(mouse, list, rules, '', at('2026-12-21T10:00:00.000Z'))!.notes).toContain('endpoint')
  })

  it('leaves an entry that already says the right thing alone', () => {
    const want = bleedReminderEvent(mouse, [], rules, 'Berghei study', at('2026-12-21T09:00:00.000Z'))!
    expect(sameMouseReminder(want, want)).toBe(true)
    expect(sameMouseReminder({ ...want, day: '2026-12-29' }, want)).toBe(false)
    expect(sameMouseReminder({ ...want, deleted_at: '2026-12-21T00:00:00.000Z' }, want)).toBe(false)
  })
})

describe('the files', () => {
  it('writes the discard log with the line a correction corrects', () => {
    const first = newDiscard('m1', { reason: 'Endpoint', method: 'Schedule 1' }, at('2026-12-20T09:00:00.000Z'))
    const fix = newDiscard('m1', { reason: 'Endpoint, 21 %', method: 'Schedule 1', corrects: first.id }, at('2026-12-21T09:00:00.000Z'))
    const csv = discardCsv([fix, first], () => 7)
    expect(csv.split('\n')[0]).toContain('Corrects')
    expect(csv).toContain('M-0007')
    expect(csv).toContain('the line written at 2026-12-20 09:00')
  })

  it('reads a discard row back and fills the day it happened', () => {
    const d = toDiscard({ id: 'd1', mouse_id: 'm1', reason: 'Endpoint', method: 'Schedule 1' })
    expect(d.happened_on).toMatch(/^\d{4}-\d{2}-\d{2}$/)
    expect(d.corrects).toBeNull()
  })

  it('writes the readings with their units in the heading', () => {
    const csv = readingsCsv([count('m1', '2026-12-20T09:00:00.000Z', 2.5)])
    expect(csv.split('\n')[0]).toContain('Parasitaemia %')
    expect(csv).toContain('2.5')
  })

  it('writes nothing when there is nothing', () => {
    expect(readingsCsv([])).toBe('')
    expect(discardCsv([], () => null)).toBe('')
  })
})
