import { beforeEach, describe, expect, it } from 'vitest'
import { alertsFor, worstLevel } from '../../src/domain/alerts'
import { DEFAULT_TODO_RULES, readTodoRules, resetTodoRulesCache, saveTodoRules, stillShowing } from '../../src/domain/todoRules'
import { newReagent, newLot } from '../../src/domain/reagents'
import { newTask, toggleTask } from '../../src/domain/tasks'
import { planExperiment } from '../../src/domain/calendar'
import { DEFAULT_WORKING_HOURS } from '../../src/domain/workingHours'

// V2.9.0 alert area and V2.10.0 to-do rules. Both are lists the app decides
// by itself, so the order and the wording are the thing worth pinning down.

const today = '2026-12-01'
const empty = { today, reagents: [], lots: [], lines: [], logs: [], tasks: [] }

describe('the alert area', () => {
  it('says nothing when there is nothing to say', () => {
    expect(alertsFor(empty)).toEqual([])
    expect(worstLevel([])).toBe(null)
  })

  it('puts what the app could not save above everything else', () => {
    const fbs = newReagent('FBS')
    const old = newLot(fbs, today, { expires_on: '2026-11-01' })
    const late = newTask('Order tips', null, '2026-11-20')
    const a = alertsFor({ ...empty, reagents: [fbs], lots: [old], tasks: [late], folderMissing: true, sync: { error: true } })
    expect(a.map((x) => x.id)).toEqual(['folder', 'sync', 'expired', 'todos'])
    expect(a[0].level).toBe('bad')
    expect(worstLevel(a)).toBe('bad')
  })

  it('counts lots and to-dos in plain words, and every line goes somewhere', () => {
    const fbs = newReagent('FBS')
    const soon = [newLot(fbs, today, { expires_on: '2026-12-05' }), newLot(fbs, today, { expires_on: '2026-12-06' })]
    const a = alertsFor({ ...empty, reagents: [fbs], lots: soon, tasks: [newTask('A', null, '2026-11-30')] })
    expect(a.map((x) => x.text)).toEqual(['2 lots expiring soon', '1 to-do overdue'])
    expect(a.every((x) => x.to.startsWith('/'))).toBe(true)
  })

  it('leaves out a to-do that is done, deleted, undated or still to come', () => {
    const tasks = [
      toggleTask(newTask('Done', null, '2026-11-01')),
      { ...newTask('Gone', null, '2026-11-01'), deleted_at: today },
      newTask('No date', null, null),
      newTask('Later', null, '2026-12-09'),
      newTask('Today', null, today),
    ]
    expect(alertsFor({ ...empty, tasks })).toEqual([])
  })

  it('mentions being offline only when something is waiting', () => {
    expect(alertsFor({ ...empty, sync: { offline: true } })).toEqual([])
    const a = alertsFor({ ...empty, sync: { offline: true, pending: 3 } })
    expect(a[0].text).toBe('Offline · 3 changes waiting')
    expect(worstLevel(a)).toBe('note')
  })
})

describe('a ticked-off to-do', () => {
  beforeEach(() => {
    localStorage.clear()
    resetTodoRulesCache()
  })

  it('stays struck through for a day, then goes', () => {
    const now = new Date('2026-12-01T12:00:00Z')
    const open = newTask('Order FBS', null, today)
    expect(stillShowing(open, DEFAULT_TODO_RULES, now)).toBe(true)
    const just = toggleTask(open, new Date('2026-12-01T09:00:00Z'))
    expect(stillShowing(just, DEFAULT_TODO_RULES, now)).toBe(true)
    const yesterday = toggleTask(open, new Date('2026-11-30T08:00:00Z'))
    expect(stillShowing(yesterday, DEFAULT_TODO_RULES, now)).toBe(false)
  })

  it('goes at once when the setting says nothing is kept', () => {
    const now = new Date('2026-12-01T12:00:00Z')
    const just = toggleTask(newTask('Order FBS', null, today), new Date('2026-12-01T11:59:00Z'))
    expect(stillShowing(just, { ...DEFAULT_TODO_RULES, keepDoneHours: 0 }, now)).toBe(false)
  })

  it('remembers the setting, and reads a silly one back as something sane', () => {
    saveTodoRules({ keepDoneHours: 48, weekendBooking: 'keep' })
    expect(JSON.parse(localStorage.getItem('axolotl:todos')!)).toEqual({ keepDoneHours: 48, weekendBooking: 'keep' })
    localStorage.setItem('axolotl:todos', JSON.stringify({ keepDoneHours: 9999, weekendBooking: 'nonsense' }))
    resetTodoRulesCache()
    // Clamped to a week, and an unknown answer falls back to asking.
    expect(readTodoRules()).toEqual({ keepDoneHours: 168, weekendBooking: 'ask' })
  })
})

describe('a booking that falls on a day off', () => {
  const exp = { id: 'exp-1', code: '1-1', name: 'First sync', project_id: 'p1', planned_date: '2026-12-01' }
  const tl = { days: [{ protocol: 0, protocolName: 'P', label: 'Day 1', dayNo: 1, start: 600, workEnd: 660, end: 660 }], steps: [] } as never
  const kit = [{ name: 'Confocal', leadDays: 2, protocol: 0 }]

  it('moves to the working day before when the setting says move', () => {
    const p = planExperiment(exp, tl, [], { equipment: kit, hours: DEFAULT_WORKING_HOURS, weekend: 'move' })
    // 2026-11-29 is a Sunday, so the booking lands on the Friday.
    expect(p.tasks.map((t) => t.due)).toEqual(['2026-11-27'])
    expect(p.weekend).toEqual([])
  })

  it('leaves it where it falls and reports the question when the setting says ask', () => {
    const p = planExperiment(exp, tl, [], { equipment: kit, hours: DEFAULT_WORKING_HOURS, weekend: 'ask' })
    expect(p.tasks.map((t) => t.due)).toEqual(['2026-11-29'])
    expect(p.weekend).toEqual([{ title: 'Book Confocal · 1-1', falls: '2026-11-29', moveTo: '2026-11-27' }])
  })

  it('says nothing when the booking already falls on a working day', () => {
    const p = planExperiment(exp, tl, [], { equipment: [{ name: 'Confocal', leadDays: 1, protocol: 0 }], hours: DEFAULT_WORKING_HOURS, weekend: 'ask' })
    expect(p.tasks.map((t) => t.due)).toEqual(['2026-11-30'])
    expect(p.weekend).toEqual([])
  })

  it('does not ask twice for a booking already ticked off', () => {
    const first = planExperiment(exp, tl, [], { equipment: kit, hours: DEFAULT_WORKING_HOURS, weekend: 'ask' })
    const again = planExperiment(exp, tl, [], { equipment: kit, hours: DEFAULT_WORKING_HOURS, weekend: 'ask', tasks: [toggleTask(first.tasks[0])] })
    expect(again.tasks).toEqual([])
    expect(again.weekend).toEqual([])
  })
})
