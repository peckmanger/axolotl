import { carePlan, careWeek, sameReminder, splitDeadline, splitEventId, splitReminderAt, splitReminderEvent } from '../../src/domain/cultureCare'
import { newLine, newLog, toLine, type CultureLog } from '../../src/domain/cultures'
import { setExperimentCulture, toSettings } from '../../src/domain/projects'

// Local times throughout, built with the Date(y, m, d, h) constructor, so the
// tests mean the same thing in any time zone.
const local = (d: number, h: number, m = 0) => new Date(2026, 11, d, h, m)
const log = (kind: CultureLog['kind'], at: Date, fields: Partial<CultureLog> = {}) => newLog('L', kind, fields, at)
const line = (patch = {}) => ({ ...newLine('3D7', '2026-11-28'), id: 'L', blood_every_days: 4, medium_every_days: 2, ...patch })

describe('the split reminder time', () => {
  it('is three hours before the deadline inside the lab day', () => {
    expect(splitReminderAt(local(3, 15))).toEqual(local(3, 12))
    expect(splitReminderAt(local(3, 21))).toEqual(local(3, 18)) // 18:00 itself is still fine
  })
  it('moves to 17:00 when it would fall after 18:00', () => {
    expect(splitReminderAt(local(3, 22))).toEqual(local(3, 17))
    expect(splitReminderAt(local(3, 23, 30))).toEqual(local(3, 17))
  })
  it('moves to 17:00 the evening before when it would fall before 09:00', () => {
    expect(splitReminderAt(local(4, 2))).toEqual(local(3, 17)) // 23:00 the night before
    expect(splitReminderAt(local(4, 10))).toEqual(local(3, 17)) // 07:00
    expect(splitReminderAt(local(4, 11, 30))).toEqual(local(3, 17)) // 08:30
    expect(splitReminderAt(local(4, 12))).toEqual(local(4, 9))
  })
})

describe('the split deadline', () => {
  const counts = [log('count', local(1, 9), { parasitaemia: 1 }), log('count', local(3, 9), { parasitaemia: 2 })]

  it('asks for a maximum first', () => {
    expect(splitDeadline(line(), counts, local(3, 10)).state).toBe('unknown')
  })

  it('works out when the count reaches the maximum at the measured growth', () => {
    // Doubling every 48 h from 2 % on the 3rd: 4 % on the 5th at 09:00.
    const d = splitDeadline(line({ max_parasitaemia: 4 }), counts, local(3, 10))
    expect(d.state).toBe('due')
    if (d.state !== 'due') return
    expect(d.at.getTime()).toBeCloseTo(local(5, 9).getTime(), -4)
    expect(d.reachedAlready).toBe(false)
  })

  it('allows for a split since the last count', () => {
    const split = log('split', local(3, 12), { split_factor: 4 })
    const d = splitDeadline(line({ max_parasitaemia: 4 }), [...counts, split], local(3, 13))
    // From 0.5 % it takes three doublings: 6 days after the count.
    if (d.state !== 'due') throw new Error(d.why)
    expect(d.at.getTime()).toBeCloseTo(local(9, 9).getTime(), -4)
  })

  it('says it is due now when the last count is already over', () => {
    const d = splitDeadline(line({ max_parasitaemia: 1.5 }), counts, local(3, 10))
    expect(d.state === 'due' && d.reachedAlready).toBe(true)
  })

  it('needs two counts, growth, a fresh count, and a line in culture', () => {
    expect(splitDeadline(line({ max_parasitaemia: 4 }), counts.slice(1), local(3, 10)).state).toBe('unknown')
    const shrinking = [log('count', local(1, 9), { parasitaemia: 2 }), log('count', local(3, 9), { parasitaemia: 1 })]
    expect(splitDeadline(line({ max_parasitaemia: 4 }), shrinking, local(3, 10)).state).toBe('unknown')
    expect(splitDeadline(line({ max_parasitaemia: 4 }), counts, local(7, 10)).state).toBe('unknown')
    expect(splitDeadline(line({ max_parasitaemia: 4, status: 'frozen' }), counts, local(3, 10)).state).toBe('unknown')
  })
})

describe("a week's care", () => {
  it('plans blood and medium from the last time each was given', () => {
    // Split on the 1st: medium due the 3rd, blood the 5th (with medium), medium the 7th.
    const plan = carePlan(line(), [log('split', local(1, 10))], '2026-12-02', local(2, 10))
    expect(plan.map((i) => [i.day, i.kind])).toEqual([
      ['2026-12-03', 'medium'],
      ['2026-12-05', 'blood'],
      ['2026-12-07', 'medium'],
    ])
  })

  it('puts anything overdue on today and says since when', () => {
    const plan = carePlan(line(), [log('split', local(1, 10))], '2026-12-06', local(6, 10), 1)
    expect(plan).toEqual([expect.objectContaining({ day: '2026-12-06', kind: 'blood', overdueSince: '2026-12-05' })])
  })

  it('adds the split on the day of its reminder, and the schedule restarts from it', () => {
    // Peaks at 09:00 on the 5th, so the reminder is 17:00 on the 4th, and that is the day to split.
    const logs = [log('count', local(1, 9), { parasitaemia: 1 }), log('blood', local(3, 8)), log('count', local(3, 9), { parasitaemia: 2 })]
    const plan = carePlan(line({ max_parasitaemia: 4 }), logs, '2026-12-03', local(3, 10))
    expect(plan.map((i) => [i.day, i.kind])).toEqual([
      ['2026-12-04', 'split'],
      ['2026-12-06', 'medium'],
      ['2026-12-08', 'blood'],
    ])
  })

  it('stops when the line is frozen or discarded', () => {
    expect(carePlan(line({ status: 'frozen' }), [], '2026-12-02', local(2, 10))).toEqual([])
    expect(carePlan(line({ status: 'ended' }), [], '2026-12-02', local(2, 10))).toEqual([])
  })

  it('lists every line by day', () => {
    const a = { ...line(), id: 'A', name: 'A' }
    const b = { ...line({ thawed_on: '2026-12-01' }), id: 'B', name: 'B' }
    const week = careWeek([b, a], [], '2026-12-02', local(2, 10), 3)
    expect(week.map((i) => `${i.day} ${i.lineName} ${i.kind}`)).toEqual(['2026-12-02 A blood', '2026-12-03 B medium', '2026-12-04 A medium'])
  })
})

describe('the reminder on the calendar', () => {
  const id = '2f0c6a1e-8a51-4c1e-9b7a-3d2c1b0a9f8e'
  const counts = [newLog(id, 'count', { parasitaemia: 1 }, local(1, 9)), newLog(id, 'count', { parasitaemia: 2 }, local(3, 9))]

  it('has an id made from the line, the same every time and not the line itself', () => {
    expect(splitEventId(id)).toBe(splitEventId(id))
    expect(splitEventId(id)).not.toBe(id)
    expect(splitEventId(id)).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/)
  })

  it('is a culture entry three hours before, on the quarter hour', () => {
    const e = splitReminderEvent({ ...line({ max_parasitaemia: 4 }), id }, counts, local(3, 10))!
    expect(e.kind).toBe('culture')
    expect(e.title).toBe('Split 3D7')
    // Deadline 09:00 on the 5th; 06:00 is too early, so 17:00 the evening before.
    expect(e.day).toBe('2026-12-04')
    expect(e.time).toBe('17:00')
    expect(e.notes).toContain('4 %')
  })

  it('keeps an afternoon deadline three hours ahead, rounded down to the quarter hour', () => {
    const later = [newLog(id, 'count', { parasitaemia: 1 }, local(1, 15, 10)), newLog(id, 'count', { parasitaemia: 2 }, local(3, 15, 10))]
    const e = splitReminderEvent({ ...line({ max_parasitaemia: 4 }), id }, later, local(3, 16))!
    expect([e.day, e.time]).toEqual(['2026-12-05', '12:00'])
  })

  it('is none without a maximum, and compares on what you see', () => {
    expect(splitReminderEvent({ ...line(), id }, counts, local(3, 10))).toBeNull()
    const e = splitReminderEvent({ ...line({ max_parasitaemia: 4 }), id }, counts, local(3, 10))!
    expect(sameReminder(e, { ...e })).toBe(true)
    expect(sameReminder(e, { ...e, time: '10:00' })).toBe(false)
    expect(sameReminder(e, { ...e, deleted_at: 'x' })).toBe(false)
  })
})

describe('the new fields', () => {
  it('reads the maximum and the lab item number', () => {
    const l = toLine({ id: 'x', name: 'x', max_parasitaemia: '5', lab_item_no: ' PF-1 ', status: 'frozen' })
    expect(l.max_parasitaemia).toBe(5)
    expect(l.lab_item_no).toBe(' PF-1 ')
    expect(toLine({ id: 'x', name: 'x' }).max_parasitaemia).toBeNull()
  })

  it('links cultures to an experiment once each, and unlinks them', () => {
    let s = setExperimentCulture({}, 'a', true)
    s = setExperimentCulture(s, 'b', true)
    s = setExperimentCulture(s, 'a', true)
    expect(s.cultureIds).toEqual(['b', 'a'])
    expect(setExperimentCulture(setExperimentCulture(s, 'a', false), 'b', false)).toEqual({})
    expect(toSettings({ cultureIds: ['a', 'a', '', 3] }).cultureIds).toEqual(['a', '3'])
  })
})
