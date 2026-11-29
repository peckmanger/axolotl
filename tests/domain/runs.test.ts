import { newModule } from '../../src/domain/modules'
import { newProtocol } from '../../src/domain/protocols'
import { clock, closeRun, newEntry, newRun, remaining, replay, snapshotOf, stepsOf, timerStart, timerStop } from '../../src/domain/runs'

const locked = () => ({
  ...newProtocol('Sorbitol sync', null),
  locked: true,
  modules: [{ ...newModule('day'), label: 'Day 1' }, newModule('text'), newModule('timer'), { ...newModule('day'), label: 'Day 2' }, newModule('checklist')],
})

describe('runs', () => {
  it('only start from a locked version, and keep their own copy of it', () => {
    expect(() => newRun({ ...locked(), locked: false }, null)).toThrow(/Lock/)
    const v = locked()
    const run = newRun(v, 'exp-1')
    v.modules.pop()
    v.name = 'edited later'
    expect(snapshotOf(run).name).toBe('Sorbitol sync')
    expect(snapshotOf(run).modules).toHaveLength(5)
    expect(run).toMatchObject({ status: 'running', experiment_ref: 'exp-1', protocol_version_id: v.id })
  })

  it('closing changes only status and finish time', () => {
    const run = newRun(locked(), null)
    const closed = closeRun(run, 'finished', new Date('2026-12-01T10:00:00Z'))
    expect({ ...closed, status: run.status, finished_at: null }).toEqual(run)
  })

  it('day markers group steps but are not steps', () => {
    const s = stepsOf(locked())
    expect(s.map((x) => [x.index, x.modules[0].type, x.day])).toEqual([
      [0, 'text', 'Day 1'],
      [1, 'timer', 'Day 1'],
      [2, 'checklist', 'Day 2'],
    ])
  })
})

describe('replaying entries', () => {
  const run = newRun(locked(), null)
  const at = (s: number) => new Date(Date.UTC(2026, 11, 1, 9, 0, s))

  it('works out done steps, ticks, notes and timers in recorded order', () => {
    const start = timerStart('Spin', 300, at(10))
    const entries = [
      newEntry(run, 'step_done', 'a', {}, at(1)),
      newEntry(run, 'step_done', 'b', {}, at(2)),
      newEntry(run, 'step_undone', 'a', {}, at(3)),
      newEntry(run, 'value', 'c', { kind: 'check', item: 1, checked: true }, at(4)),
      newEntry(run, 'deviation', 'b', { text: 'spun 6 min' }, at(5)),
      newEntry(run, 'timer', 'b', start, at(10)),
      newEntry(run, 'timer', 'b', timerStop(String(start.timer_id)), at(20)),
    ].reverse() // order in storage doesn't matter
    const s = replay(entries)
    expect([...s.done]).toEqual(['b'])
    expect(s.checks.c).toEqual([undefined, true])
    expect(s.notes.map((n) => n.body.text)).toEqual(['spun 6 min'])
    expect(s.timers).toHaveLength(1)
    expect(s.timers[0]).toMatchObject({ label: 'Spin', seconds: 300, stoppedAt: at(20).toISOString() })
    expect(remaining(s.timers[0], at(10).getTime())).toBe(300_000)
  })

  it('formats clocks, with overtime after zero', () => {
    expect(clock(754_000)).toBe('12:34')
    expect(clock(3_723_000)).toBe('1:02:03')
    expect(clock(-5_000)).toBe('+0:05')
  })
})
