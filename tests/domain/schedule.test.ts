import { layoutDay, monthGrid, newEvent } from '../../src/domain/calendar'
import type { Module } from '../../src/domain/modules'
import { experimentProtocols, toSettings, withProtocols, type Experiment } from '../../src/domain/projects'
import { clock, experimentTimeline, formatMinutes, nextStart, parseMinutes, protocolTimeline, stepCost } from '../../src/domain/schedule'
import { matchTask, newTask, scheduleGroups } from '../../src/domain/tasks'

// The clock the calendar runs on: estimates, incubations and day markers.

const day = (label: string, n: number, start?: string): Module => ({ id: `d${n}`, type: 'day', label, day: n, ...(start ? { start } : {}) })
const text = (id: string, minutes?: number): Module => ({ id, type: 'text', body: id, ...(minutes !== undefined ? { estimateMinutes: minutes } : {}) })
const timer = (id: string, seconds: number): Module => ({ id, type: 'timer', label: id, seconds })
const incubate = (id: string, hours: number): Module => ({ id, type: 'incubation', incubator: 'Incubator 2', temperature: '37 °C', seconds: hours * 3600, timer: false } as unknown as Module)
const at = (m: number) => `${Math.floor(m / 1440)}d ${clock(m)}`

describe('reading and writing durations', () => {
  it('reads what people type', () => {
    expect(parseMinutes('20')).toBe(20)
    expect(parseMinutes('1:30')).toBe(90)
    expect(parseMinutes('1h 30')).toBe(90)
    expect(parseMinutes('1.5 h')).toBe(90)
    expect(parseMinutes('45 min')).toBe(45)
    expect(parseMinutes('2 d')).toBe(2880)
    expect(parseMinutes('1 day 4 h')).toBe(1680)
    expect(parseMinutes('')).toBeNull()
    expect(parseMinutes('soon')).toBeNull()
  })
  it('writes them back short', () => {
    expect(formatMinutes(90)).toBe('1 h 30 min')
    expect(formatMinutes(1500)).toBe('1 d 1 h')
    expect(formatMinutes(0)).toBe('0 min')
  })
})

describe('a step', () => {
  it('costs its estimate, or its timers when they are longer', () => {
    expect(stepCost([text('a', 10), timer('t', 30 * 60)]).active).toBe(30)
    expect(stepCost([text('a', 45), timer('t', 30 * 60)]).active).toBe(45)
    expect(stepCost([text('a')]).known).toBe(false)
  })
  it('waits for an incubation after the hands-on part', () => {
    const c = stepCost([text('a', 5), incubate('i', 24)])
    expect(c).toMatchObject({ active: 5, wait: 1440, waitLabel: '37 °C · Incubator 2', known: true })
  })
})

describe('a protocol on the clock', () => {
  it('starts at 10:00 and runs the steps one after another', () => {
    const t = protocolTimeline({ name: 'P', modules: [text('a', 30), text('b', 15)] }, 0)
    expect(t.items.map((i) => [i.label, at(i.start), i.minutes])).toEqual([
      ['a', '0d 10:00', 30],
      ['b', '0d 10:30', 15],
    ])
    expect(t.days).toHaveLength(1)
    expect(at(t.days[0].workEnd)).toBe('0d 10:45')
  })

  it('starts Day 2 at estimates + incubation when that is after 10:00', () => {
    const t = protocolTimeline({ name: 'P', modules: [day('Day 1', 1), text('a', 120), text('b', 30), incubate('i', 24), day('Day 2', 2), text('c', 60)] }, 0)
    expect(t.days.map((d) => [d.label, at(d.start), at(d.workEnd)])).toEqual([
      ['Day 1', '0d 10:00', '0d 12:30'],
      ['Day 2', '1d 12:30', '1d 13:30'],
    ])
  })

  it('starts the next day at 10:00 when nothing runs over, and honours a day start or a #Time', () => {
    const t = protocolTimeline({ name: 'P', modules: [day('Day 1', 1, '08:30'), text('a', 30), day('Day 3', 3), { id: 't', type: 'text', body: '{{Time 14:00}} Harvest' }] }, 0)
    expect(t.days.map((d) => at(d.start))).toEqual(['0d 08:30', '2d 14:00'])
  })

  it('puts steps before a Day 2 marker on Day 1', () => {
    const t = protocolTimeline({ name: 'P', modules: [text('a', 10), day('Day 2', 2), text('b', 10)] }, 0)
    expect(t.days.map((d) => [d.label, at(d.start)])).toEqual([
      ['', '0d 10:00'],
      ['Day 2', '1d 10:00'],
    ])
  })

  it('counts steps without an estimate', () => {
    expect(protocolTimeline({ name: 'P', modules: [text('a'), text('b', 5)] }, 0).unknown).toBe(1)
  })
})

describe('several protocols', () => {
  const a = { name: 'Transfect', modules: [text('a', 120)] }
  const b = { name: 'Stain', modules: [text('b', 60)] }
  it('in sequence, the second starts when the first ends', () => {
    const t = experimentTimeline([a, b], 'sequence')
    expect(t.days.map((d) => [d.protocolName, at(d.start)])).toEqual([
      ['Transfect', '0d 10:00'],
      ['Stain', '0d 12:00'],
    ])
  })
  it('in parallel, they start together', () => {
    const t = experimentTimeline([a, b], 'parallel')
    expect(t.days.map((d) => at(d.start))).toEqual(['0d 10:00', '0d 10:00'])
  })
  it('after 18:00 the next one waits for the morning', () => {
    expect(at(nextStart(18 * 60 + 5))).toBe('1d 10:00')
    expect(at(nextStart(24 * 60 + 2 * 60))).toBe('1d 10:00')
    expect(at(nextStart(15 * 60))).toBe('0d 15:00')
  })
})

describe('experiment protocols in settings', () => {
  const x = { id: 'x', protocol_template_id: 't1', settings: {} } as unknown as Experiment
  it('falls back to the one protocol, and keeps the first in protocol_template_id', () => {
    expect(experimentProtocols(x)).toEqual(['t1'])
    const p = withProtocols(x, ['t2', 't1', 't2'])
    expect(p.protocol_template_id).toBe('t2')
    expect(experimentProtocols({ ...x, ...p })).toEqual(['t2', 't1'])
  })
  it('reads only what it understands', () => {
    expect(toSettings({ protocols: [{ templateId: 'a' }, 'b', { nope: 1 }, { templateId: 'a' }], layout: 'parallel', startTime: '9:00' })).toEqual({
      protocols: [{ templateId: 'a' }, { templateId: 'b' }],
      layout: 'parallel',
    })
  })
})

describe('calendar views', () => {
  it('a month is six Monday-first weeks', () => {
    const g = monthGrid('2026-12-17')
    expect(g).toHaveLength(42)
    expect(g[0]).toBe('2026-11-30')
    expect(g[1]).toBe('2026-12-01')
  })
  it('overlapping entries share the width', () => {
    const e = (title: string, time: string, minutes: number) => ({ ...newEvent(title, '2026-12-01'), time, minutes })
    const placed = layoutDay([e('A', '10:00', 120), e('B', '11:00', 60), e('C', '13:00', 30)])
    expect(placed.map((p) => [p.event.title, p.lane, p.lanes])).toEqual([
      ['A', 0, 2],
      ['B', 1, 2],
      ['C', 0, 1],
    ])
  })
})

describe('scheduled to-dos', () => {
  const t = (title: string, due: string | null) => newTask(title, null, due)
  it('lays them out like a diary', () => {
    const g = scheduleGroups([t('late', '2026-11-30'), t('now', '2026-12-02'), t('fri', '2026-12-04'), t('xmas', '2026-12-24'), t('jan', '2027-01-15'), t('far', '2027-09-01'), t('someday', null)], '2026-12-02')
    const shown = g.filter((x) => x.tasks.length).map((x) => [x.title, x.tasks.map((y) => y.title).join()])
    expect(shown).toEqual([
      ['Overdue', 'late'],
      ['Today', 'now'],
      ['Friday', 'fri'],
      ['Rest of December', 'xmas'],
      ['January 2027', 'jan'],
      ['Later', 'far'],
      ['No date', 'someday'],
    ])
    expect(g.find((x) => x.title === 'Tomorrow')!.add).toBe('2026-12-03')
    expect(g.find((x) => x.title === 'Overdue')!.add).toBe(false)
  })
  it('search needs every word', () => {
    expect(matchTask(t('Order FBS from Gibco', null), 'fbs gibco')).toBe(true)
    expect(matchTask(t('Order FBS', null), 'fbs gibco')).toBe(false)
  })
})
