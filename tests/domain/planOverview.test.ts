import { daysOf, lateInWeek, openingView, planLabel } from '../../src/domain/planView'
import { listProjects, toExperiment, toProject } from '../../src/domain/projects'
import { currentProjects } from '../../src/pages/TodayPage'

// 2026-12-17 is a Thursday, 2026-12-15 a Tuesday.
const TUE = '2026-12-15'
const THU = '2026-12-17'

describe('plan views', () => {
  it('covers the right days', () => {
    expect(daysOf('yesterday', TUE)).toEqual(['2026-12-14'])
    expect(daysOf('tomorrow', TUE)).toEqual(['2026-12-16'])
    expect(daysOf('thisweek', TUE)).toEqual(['2026-12-14', '2026-12-15', '2026-12-16', '2026-12-17', '2026-12-18', '2026-12-19', '2026-12-20'])
    expect(daysOf('nextweek', TUE)[0]).toBe('2026-12-21')
  })

  it('opens This week on next week from Thursday, unless switched off', () => {
    expect([lateInWeek(TUE), lateInWeek(THU), lateInWeek('2026-12-20')]).toEqual([false, true, true])
    expect(openingView({ start: 'thisweek', rollover: true }, TUE)).toBe('thisweek')
    expect(openingView({ start: 'thisweek', rollover: true }, THU)).toBe('nextweek')
    expect(openingView({ start: 'thisweek', rollover: false }, THU)).toBe('thisweek')
    expect(openingView({ start: 'today', rollover: true }, THU)).toBe('today')
  })

  it('names the tab after the view it opens on, shortened to Week on the phone', () => {
    expect(planLabel({ start: 'today', rollover: true }, THU)).toEqual({ label: 'Today', short: 'Today' })
    expect(planLabel({ start: 'thisweek', rollover: true }, THU)).toEqual({ label: 'Next week', short: 'Week' })
    expect(planLabel({ start: 'thisweek', rollover: true }, TUE)).toEqual({ label: 'This week', short: 'Week' })
  })
})

const p = (id: string, code: string, name: string, status = 'active', parent_id: string | null = null, due_date: string | null = null) => toProject({ id, code, name, status, parent_id, due_date, colour: '#000' })
const x = (id: string, project_id: string, planned_date: string | null, status = 'planned') => toExperiment({ id, project_id, code: id, name: id, status, planned_date, settings: {} })

describe('the project list', () => {
  const projects = [p('a', '0001', 'Knock-outs'), p('a1', '0001-0001', 'Zebra lines', 'active', 'a'), p('b', '0002', 'Antibodies', 'done', null, '2026-12-01'), p('c', '0003', 'Microscopy', 'paused', null, '2026-11-01')]
  const exps = [x('e1', 'c', '2026-12-16'), x('e2', 'a1', '2026-12-20'), x('e3', 'a1', null), x('e4', 'b', null, 'done')]
  const names = (r: ReturnType<typeof listProjects>) => r.map((e) => e.project.name)

  it('keeps the tree by number, with the parents of a match', () => {
    const r = listProjects(projects, exps, { search: 'zebra', filter: 'all', sort: 'code' }, TUE)
    expect(r.map((e) => [e.project.name, e.depth])).toEqual([
      ['Knock-outs', 0],
      ['Zebra lines', 1],
    ])
  })

  it('filters by status and sorts flat', () => {
    expect(names(listProjects(projects, exps, { search: '', filter: 'open', sort: 'name' }, TUE))).toEqual(['Knock-outs', 'Microscopy', 'Zebra lines'])
    expect(names(listProjects(projects, exps, { search: '', filter: 'all', sort: 'due' }, TUE)).slice(0, 2)).toEqual(['Microscopy', 'Antibodies'])
    expect(names(listProjects(projects, exps, { search: '', filter: 'all', sort: 'next' }, TUE)).slice(0, 2)).toEqual(['Microscopy', 'Zebra lines'])
    expect(names(listProjects(projects, exps, { search: '', filter: 'all', sort: 'experiments' }, TUE))[0]).toBe('Zebra lines')
  })

  it('picks the projects being worked on now', () => {
    const now = currentProjects(projects, exps, [], new Set(), TUE)
    expect(now.map((n) => n.project.name)).toEqual(['Zebra lines'])
    expect(now[0].planned).toBe(1)
    // Nothing current: every active project.
    expect(currentProjects(projects, [], [], new Set(), TUE).map((n) => n.project.name)).toEqual(['Knock-outs', 'Zebra lines'])
  })
})
