import { planExperiment } from '../../src/domain/calendar'
import type { Module } from '../../src/domain/modules'
import { clock, experimentTimeline } from '../../src/domain/schedule'
import { DEFAULT_WORKING_HOURS, type WorkingHours } from '../../src/domain/workingHours'
import {
  cleanWorkingHours,
  describeWorkingHours,
  isWorkDay,
  isWorkTime,
  lastWorkMomentBefore,
  nextWorkMoment,
  previousWorkDay,
  workDayOnOrAfter,
  workDayOnOrBefore,
} from '../../src/domain/workTime'
import { arrange, desktopEntries, DESKTOP_MAIN, move, phoneEntries, PHONE_SLOTS, setInSidebar, setOnPhoneBar, setShown, sidebarEntries, type NavEntry } from '../../src/shell/navPrefs'

// Working hours (Settings → Working hours) and the sidebar layout (Settings → Sidebar).

const H: WorkingHours = { start: '08:30', end: '17:00', days: [1, 2, 3, 4, 5] }
const local = (s: string) => new Date(s) // no Z: local time, like the app
const show = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')} ${clock(d.getHours() * 60 + d.getMinutes())}`

// 5 Dec 2026 is a Saturday.
describe('working days and times', () => {
  it('knows the working days', () => {
    expect(isWorkDay('2026-12-04', H)).toBe(true) // Fri
    expect(isWorkDay('2026-12-05', H)).toBe(false) // Sat
    expect(workDayOnOrBefore('2026-12-06', H)).toBe('2026-12-04')
    expect(workDayOnOrAfter('2026-12-06', H)).toBe('2026-12-07')
    expect(previousWorkDay('2026-12-07', H)).toBe('2026-12-04')
    expect(workDayOnOrBefore('2026-12-03', H)).toBe('2026-12-03')
  })

  it('finds the next moment you are in the lab', () => {
    expect(isWorkTime(local('2026-12-04T10:00'), H)).toBe(true)
    expect(show(nextWorkMoment(local('2026-12-04T07:00'), H))).toBe('2026-12-04 08:30')
    expect(show(nextWorkMoment(local('2026-12-04T19:00'), H))).toBe('2026-12-07 08:30')
    expect(show(nextWorkMoment(local('2026-12-05T11:00'), H))).toBe('2026-12-07 08:30')
  })

  it('moves something due on the weekend or before Monday morning to Friday afternoon', () => {
    expect(show(lastWorkMomentBefore(local('2026-12-05T11:00'), H))).toBe('2026-12-04 16:00')
    expect(show(lastWorkMomentBefore(local('2026-12-07T06:00'), H))).toBe('2026-12-04 16:00')
    expect(show(lastWorkMomentBefore(local('2026-12-03T20:00'), H, 30))).toBe('2026-12-03 16:30')
    expect(show(lastWorkMomentBefore(local('2026-12-03T12:00'), H))).toBe('2026-12-03 12:00')
  })

  it('cleans what it reads back', () => {
    expect(cleanWorkingHours(null)).toEqual(DEFAULT_WORKING_HOURS)
    expect(cleanWorkingHours({ start: '18:00', end: '09:00', days: [] })).toEqual(DEFAULT_WORKING_HOURS)
    expect(cleanWorkingHours({ start: '7:45', end: '16:15', days: [6, 1, 1, 9] })).toEqual({ start: '07:45', end: '16:15', days: [1, 6] })
  })

  it('says them in words', () => {
    expect(describeWorkingHours(DEFAULT_WORKING_HOURS)).toBe('Mon–Fri, 09:00–18:00')
    expect(describeWorkingHours({ start: '08:00', end: '12:00', days: [1, 3, 6, 0] })).toBe('Mon, Wed, Sat, Sun, 08:00–12:00')
  })
})

describe('planning with working hours', () => {
  const text = (id: string, minutes: number): Module => ({ id, type: 'text', body: id, estimateMinutes: minutes }) as Module
  const p = (name: string, ...m: Module[]) => ({ name, modules: m })

  it('starts the day when you start, and waits for the next morning after you finish', () => {
    const t = experimentTimeline([p('A', text('a', 7 * 60)), p('B', text('b', 30))], 'sequence', null, H)
    expect(clock(t.days[0].start)).toBe('08:30')
    // A ends 15:30, before 17:00: B follows straight on.
    expect(clock(t.days[1].start)).toBe('15:30')
    const late = experimentTimeline([p('A', text('a', 9 * 60)), p('B', text('b', 30))], 'sequence', null, H)
    // A ends 17:30, after 17:00: B is the next morning at 08:30.
    expect(late.days[1].start).toBe(24 * 60 + 8 * 60 + 30)
  })

  it('without working hours it is 10:00 as before', () => {
    expect(clock(experimentTimeline([p('A', text('a', 30))]).days[0].start)).toBe('10:00')
  })

  it('puts a booking that would fall on a day off on the working day before', () => {
    const t = experimentTimeline([p('A', text('a', 30))], 'sequence', null, H)
    const x = { id: 'x1', code: '0001-0000-0001', name: 'Blot', project_id: null, planned_date: '2026-12-08' } // Tue
    const { tasks } = planExperiment(x, t, [], { equipment: [{ name: 'Imager', leadDays: 2, protocol: 0 }], remindDaysBefore: 3, hours: H })
    // Two days before Tuesday is Sunday, three days before is Saturday: both go to Friday.
    expect(tasks.map((k) => k.due)).toEqual(['2026-12-04', '2026-12-04'])
    const without = planExperiment(x, t, [], { equipment: [{ name: 'Imager', leadDays: 2, protocol: 0 }] })
    expect(without.tasks.map((k) => k.due)).toEqual(['2026-12-06'])
  })
})

describe('the sidebar layout', () => {
  const ALL: NavEntry[] = [
    { to: '/', label: 'Today', phone: true },
    { to: '/projects', label: 'Projects' },
    { to: '/experiments', label: 'Experiments', phone: true },
    { to: '/calendar', label: 'Calendar', phone: true },
    { to: '/todos', label: 'To-dos', phone: true },
    { to: '/calc', label: 'Calculators' },
  ]
  const paths = (x: NavEntry[]) => x.map((n) => n.to)

  it('is the built-in one until you change it', () => {
    expect(paths(sidebarEntries(ALL, null))).toEqual(paths(ALL))
    expect(paths(phoneEntries(ALL, null).bar)).toEqual(['/', '/experiments', '/calendar', '/todos'])
    expect(paths(phoneEntries(ALL, null).more)).toEqual(['/projects', '/calc'])
  })

  it('moves, hides and puts places on the phone bar', () => {
    let p = move(ALL, null, '/calc', -1)
    expect(paths(arrange(ALL, p)).slice(-2)).toEqual(['/calc', '/todos'])
    p = setShown(ALL, p, '/projects', false)
    expect(paths(sidebarEntries(ALL, p))).not.toContain('/projects')
    // The bar is full: adding a fifth does nothing until one comes off.
    expect(setOnPhoneBar(ALL, p, '/calc', true).phone).toHaveLength(PHONE_SLOTS)
    expect(setOnPhoneBar(ALL, p, '/calc', true).phone).not.toContain('/calc')
    p = setOnPhoneBar(ALL, p, '/calendar', false)
    p = setOnPhoneBar(ALL, p, '/calc', true)
    // Bar order follows the list order.
    expect(paths(phoneEntries(ALL, p).bar)).toEqual(['/', '/experiments', '/calc', '/todos'])
    expect(paths(phoneEntries(ALL, p).more)).toEqual(['/calendar'])
  })

  it('lets every place be switched off: Settings is not in this list, so there is always a way back (V2.9.0)', () => {
    let p = null as ReturnType<typeof setShown> | null
    for (const n of ALL) p = setShown(ALL, p, n.to, false)
    expect(sidebarEntries(ALL, p)).toHaveLength(0)
    p = setShown(ALL, p, '/calendar', true)
    expect(paths(sidebarEntries(ALL, p))).toEqual(['/calendar'])
  })

  it("the computer's sidebar lists a few places and keeps the rest under More", () => {
    expect(DESKTOP_MAIN).toContain('/')
    let d = desktopEntries(ALL, null)
    expect(paths(d.main)).toEqual(['/', '/projects', '/experiments', '/calendar'])
    expect(paths(d.more)).toEqual(['/todos', '/calc'])
    let p = setInSidebar(ALL, null, '/projects', false)
    p = setInSidebar(ALL, p, '/calc', true)
    d = desktopEntries(ALL, p)
    expect(paths(d.main)).toEqual(['/', '/experiments', '/calendar', '/calc'])
    expect(paths(d.more)).toEqual(['/projects', '/todos'])
    // A switched-off place is in neither.
    p = setShown(ALL, p, '/projects', false)
    expect(paths(desktopEntries(ALL, p).more)).toEqual(['/todos'])
    // A place new in a later version goes under More.
    const later = [...ALL, { to: '/primers', label: 'Primers' }]
    expect(paths(desktopEntries(later, p).more)).toEqual(['/todos', '/primers'])
  })

  it('a place new in this version shows up after the one it follows', () => {
    const saved = { order: ['/calc', '/', '/projects', '/experiments', '/todos'], hidden: [], phone: ['/'] }
    expect(paths(arrange(ALL, saved))).toEqual(['/calc', '/', '/projects', '/experiments', '/calendar', '/todos'])
  })
})
