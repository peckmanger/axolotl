import {
  addDays,
  addMonths,
  cancelOccurrence,
  describeRule,
  eventsOn,
  eventRow,
  formatRule,
  newEvent,
  occurrences,
  parseRule,
  planExperiment,
  toEvent,
  weekOf,
} from '../../src/domain/calendar'
import { experimentTimeline } from '../../src/domain/schedule'
import type { Module } from '../../src/domain/modules'
import { dueBy, newTask, overdue, sortTasks, toggleTask } from '../../src/domain/tasks'

// A recurring event is one record plus a rule, so the expansion is where the
// bugs would be. Days are local days throughout: a Tuesday stays a Tuesday.

describe('days and weeks', () => {
  it('counts days without daylight saving moving them', () => {
    // The UK puts the clocks back on 25 Oct 2026.
    expect(addDays('2026-10-24', 1)).toBe('2026-10-25')
    expect(addDays('2026-10-25', 1)).toBe('2026-10-26')
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01')
    expect(addDays('2027-03-01', -1)).toBe('2027-02-28')
  })

  it('a week runs Monday to Sunday', () => {
    const w = weekOf('2026-11-29') // a Sunday
    expect(w[0]).toBe('2026-11-23')
    expect(w[6]).toBe('2026-11-29')
    expect(weekOf('2026-11-23')[0]).toBe('2026-11-23')
  })

  it('a month later keeps the day, or the last one there is', () => {
    expect(addMonths('2026-11-29', 1)).toBe('2026-12-29')
    expect(addMonths('2026-01-31', 1)).toBe('2026-02-28')
    expect(addMonths('2026-12-15', 2)).toBe('2027-02-15')
  })
})

describe('recurrence rules', () => {
  it('survives a round trip through the stored string', () => {
    const r = { freq: 'WEEKLY' as const, interval: 2, byday: [1, 3], count: null, until: '2027-01-31' }
    expect(formatRule(r)).toBe('FREQ=WEEKLY;INTERVAL=2;BYDAY=MO,WE;UNTIL=2027-01-31')
    expect(parseRule(formatRule(r))).toEqual(r)
    expect(parseRule(null)).toBeNull()
    expect(parseRule('nonsense')).toBeNull()
  })

  it('says what it means in words', () => {
    expect(describeRule(null)).toBe('Once')
    expect(describeRule('FREQ=DAILY')).toBe('Every day')
    expect(describeRule('FREQ=WEEKLY;INTERVAL=2;BYDAY=MO,WE;COUNT=6')).toBe('Every 2 weeks on Mon, Wed, 6 times')
  })
})

describe('what falls on which day', () => {
  const at = (day: string, rrule: string | null = null) => ({ ...newEvent('Split culture', day), rrule })

  it('a one-off falls once', () => {
    expect(occurrences(at('2026-12-01'), '2026-11-01', '2026-12-31')).toEqual(['2026-12-01'])
    expect(occurrences(at('2026-12-01'), '2026-11-01', '2026-11-30')).toEqual([])
  })

  it('every other day, counted', () => {
    expect(occurrences(at('2026-12-01', 'FREQ=DAILY;INTERVAL=2;COUNT=3'), '2026-01-01', '2027-12-31')).toEqual(['2026-12-01', '2026-12-03', '2026-12-05'])
  })

  it('weekly on chosen days, until a date', () => {
    // 1 Dec 2026 is a Tuesday. Mondays and Wednesdays until the 14th.
    const days = occurrences(at('2026-12-01', 'FREQ=WEEKLY;BYDAY=MO,WE;UNTIL=2026-12-14'), '2026-01-01', '2027-12-31')
    expect(days).toEqual(['2026-12-02', '2026-12-07', '2026-12-09', '2026-12-14'])
  })

  it('monthly keeps the date', () => {
    expect(occurrences(at('2026-12-31', 'FREQ=MONTHLY;COUNT=3'), '2026-01-01', '2027-12-31')).toEqual(['2026-12-31', '2027-01-31', '2027-02-28'])
  })

  it('an endless rule still answers for a window', () => {
    const days = occurrences(at('2026-01-01', 'FREQ=DAILY'), '2026-12-01', '2026-12-05')
    expect(days).toEqual(['2026-12-01', '2026-12-02', '2026-12-03', '2026-12-04', '2026-12-05'])
  })

  it('one cancelled occurrence leaves the rest of the series alone', () => {
    const weekly = at('2026-12-01', 'FREQ=DAILY;COUNT=4')
    const minusOne = cancelOccurrence(weekly, '2026-12-02')
    expect(occurrences(minusOne, '2026-01-01', '2027-12-31')).toEqual(['2026-12-01', '2026-12-03', '2026-12-04'])
    // Cancelling the same day twice changes nothing.
    expect(cancelOccurrence(minusOne, '2026-12-02').exdates).toEqual(['2026-12-02'])
  })

  it('a day lists all-day entries before timed ones, then by the clock', () => {
    const list = [
      { ...newEvent('Afternoon', '2026-12-01'), time: '14:00' },
      newEvent('All day', '2026-12-01'),
      { ...newEvent('Morning', '2026-12-01'), time: '09:00' },
      newEvent('Another day', '2026-12-02'),
    ]
    expect(eventsOn(list, '2026-12-01').map((e) => e.title)).toEqual(['All day', 'Morning', 'Afternoon'])
  })
})

describe('a record and back', () => {
  it('keeps the day, the time and the exceptions', () => {
    const e = { ...newEvent('Split culture', '2026-12-01'), time: '09:30', minutes: 45, rrule: 'FREQ=DAILY', exdates: ['2026-12-03'], kind: 'culture' as const }
    const back = toEvent(eventRow(e))
    expect(back).toMatchObject({ day: '2026-12-01', time: '09:30', minutes: 45, rrule: 'FREQ=DAILY', exdates: ['2026-12-03'], kind: 'culture' })
  })

  it('an all-day entry has no time on the way back', () => {
    expect(toEvent(eventRow(newEvent('Order FBS', '2026-12-01'))).time).toBeNull()
  })
})

describe('planning an experiment', () => {
  const exp = { id: 'exp-1', code: '1-1', name: 'First sync', project_id: 'p1', planned_date: '2026-12-01' }
  const day = (label: string, n: number): Module => ({ id: `d${n}`, type: 'day', label, day: n })
  const text = (id: string, minutes?: number): Module => ({ id, type: 'text', body: id, ...(minutes ? { estimateMinutes: minutes } : {}) })
  const tl = (modules: Module[]) => experimentTimeline([{ name: 'P', modules }])

  it('plans one timed entry per protocol day, offset by its day number', () => {
    const { events } = planExperiment(exp, tl([day('Day 1', 1), text('a', 90), day('Day 2', 2), text('b', 30), day('Day 4', 4), text('c')]))
    expect(events.map((e) => [e.day, e.time, e.minutes, e.title])).toEqual([
      ['2026-12-01', '10:00', 90, '1-1 First sync · Day 1'],
      ['2026-12-02', '10:00', 30, '1-1 First sync · Day 2'],
      ['2026-12-04', '10:00', null, '1-1 First sync · Day 4'],
    ])
    expect(events.every((e) => e.kind === 'experiment' && e.experiment_ref === 'exp-1' && e.project_id === 'p1')).toBe(true)
  })

  it('plans the one day when the protocol has no day markers', () => {
    expect(planExperiment(exp, tl([text('a')])).events.map((e) => e.title)).toEqual(['1-1 First sync'])
  })

  it('plans nothing without a date, and re-planning replaces what it planned before', () => {
    expect(planExperiment({ ...exp, planned_date: null }, tl([text('a')])).events).toEqual([])
    const first = planExperiment(exp, tl([text('a')])).events
    const other = newEvent('Unrelated', '2026-12-01')
    const again = planExperiment(exp, tl([text('a')]), [...first, other])
    expect(again.replaces).toEqual(first)
    expect(again.replaces).not.toContain(other)
  })

  it('books kit as a to-do on the booking day, never as a calendar entry', () => {
    const p = planExperiment(exp, tl([text('a')]), [], { equipment: [{ name: 'Confocal', leadDays: 2, protocol: 0 }] })
    expect(p.events.map((e) => e.kind)).toEqual(['experiment'])
    expect(p.tasks.map((t) => [t.title, t.due, t.experiment_ref])).toEqual([['Book Confocal · 1-1', '2026-11-29', 'exp-1']])
  })

  it('re-planning retires the open to-dos it made, and does not repeat ticked ones', () => {
    const first = planExperiment(exp, tl([text('a')]), [], { equipment: [{ name: 'Confocal', leadDays: 1, protocol: 0 }], remindDaysBefore: 3 })
    const ticked = toggleTask(first.tasks[0])
    const mine = newTask('Write it up', 'p1', null, 'exp-1')
    const again = planExperiment(exp, tl([text('a')]), [], { tasks: [ticked, first.tasks[1], mine], equipment: [{ name: 'Confocal', leadDays: 1, protocol: 0 }], remindDaysBefore: 3 })
    expect(again.retire).toEqual([first.tasks[1]])
    expect(again.tasks.map((t) => t.title)).toEqual(['Get ready for 1-1 First sync'])
  })
})

describe('to-dos', () => {
  it('open first by due date, then the done ones', () => {
    const a = { ...newTask('Order FBS', null, '2026-12-05'), id: 'a' }
    const b = { ...newTask('Book the centrifuge', null, '2026-12-01'), id: 'b' }
    const c = { ...newTask('Someday', null, null), id: 'c' }
    const d = toggleTask({ ...newTask('Done', null, '2026-11-01'), id: 'd' })
    expect(sortTasks([a, d, c, b]).map((t) => t.id)).toEqual(['b', 'a', 'c', 'd'])
  })

  it('what today owes you is everything dated up to today, overdue included', () => {
    const list = [newTask('Late', null, '2026-11-20'), newTask('Today', null, '2026-11-29'), newTask('Later', null, '2026-12-05'), newTask('Undated', null, null)]
    expect(dueBy(list, '2026-11-29').map((t) => t.title)).toEqual(['Late', 'Today'])
    expect(overdue(list, '2026-11-29').map((t) => t.title)).toEqual(['Late'])
  })

  it('ticking one records when, and unticking takes it back', () => {
    const t = toggleTask(newTask('Order FBS', null), new Date('2026-11-29T10:00:00Z'))
    expect(t.done).toBe(true)
    expect(t.done_at).toBe('2026-11-29T10:00:00.000Z')
    expect(toggleTask(t)).toMatchObject({ done: false, done_at: null })
  })
})
