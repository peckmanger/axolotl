import { cultureDue, growthCurve, growthPer48h, growthTrack, logOf, newLine, newLog, projected, splitPlan, statusOf, toLine, toLog } from '../../src/domain/cultures'
import { addDays, alertText, daysBetween, digestDue, eveningDigest, localClock, minutesOf, morningDigest, readPrefs, DEFAULT_PREFS } from '../../supabase/functions/_shared/schedule'

const AT = (day: string, time = '09:00') => `${day}T${time}:00.000Z`

describe('days', () => {
  it('adds and subtracts days without a time zone shifting one', () => {
    expect(addDays('2026-03-28', 2)).toBe('2026-03-30') // across European summer time
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01')
    expect(daysBetween('2026-11-29', '2026-12-01')).toBe(2)
    expect(daysBetween('2026-12-01', '2026-11-29')).toBe(-2)
  })

  it('reads a clock in another time zone', () => {
    const { day, minutes } = localClock(new Date('2026-12-01T23:30:00Z'), 'Europe/Berlin')
    expect(day).toBe('2026-12-02')
    expect(minutes).toBe(30)
  })

  it('falls back to UTC for a time zone it does not know', () => {
    expect(localClock(new Date('2026-12-01T10:00:00Z'), 'Mars/Olympus').minutes).toBe(600)
  })

  it('reads HH:MM, and refuses nonsense', () => {
    expect(minutesOf('08:30', 0)).toBe(510)
    expect(minutesOf('24:00', 7)).toBe(7)
    expect(minutesOf('nope', 7)).toBe(7)
  })
})

describe('what a culture needs', () => {
  const line = { ...newLine('3D7', '2026-11-20'), blood_every_days: 4, medium_every_days: 2 }

  it('counts from the thaw day until something is logged', () => {
    const due = cultureDue(line, [], '2026-11-22')
    expect(due.day).toBe(2)
    expect(due.bloodDue).toBe('2026-11-24')
    expect(due.mediumDue).toBe('2026-11-22')
    expect(due.alerts.map((a) => a.kind)).toContain('medium_due')
  })

  it('counts from the last entry of each kind, and a split counts as both', () => {
    const logs = [
      { kind: 'medium', at: AT('2026-11-25') },
      { kind: 'split', at: AT('2026-11-27') },
    ]
    const due = cultureDue(line, logs, '2026-11-28')
    expect(due.bloodDue).toBe('2026-12-01')
    expect(due.mediumDue).toBe('2026-11-29')
    expect(due.alerts).toEqual([])
  })

  it('marks blood overdue, and does not also ask for medium when blood is due', () => {
    const logs = [{ kind: 'split', at: AT('2026-11-20') }]
    const due = cultureDue(line, logs, '2026-11-26')
    expect(due.alerts.map((a) => [a.kind, a.level])).toEqual([['blood_due', 'overdue']])
    expect(alertText(due.alerts[0])).toBe('blood overdue since 2026-11-24')
  })

  it('warns before blood expires and after it has', () => {
    const soon = cultureDue({ ...line, blood_expires_on: '2026-11-24' }, [{ kind: 'split', at: AT('2026-11-22') }], '2026-11-22')
    expect(soon.alerts.map((a) => a.kind)).toEqual(['blood_expiry'])
    expect(soon.alerts[0].level).toBe('soon')
    const gone = cultureDue({ ...line, medium_expires_on: '2026-11-21' }, [{ kind: 'split', at: AT('2026-11-22') }], '2026-11-22')
    expect(gone.alerts[0]).toMatchObject({ kind: 'medium_expiry', level: 'expired' })
  })

  it('says nothing about a line that is not in culture', () => {
    expect(cultureDue({ ...line, status: 'frozen' }, [], '2027-01-01').alerts).toEqual([])
    // The days are still counted, so the record reads correctly.
    expect(cultureDue({ ...line, status: 'frozen' }, [], '2026-11-30').day).toBe(10)
  })

  it('schedules nothing when no interval is set', () => {
    const due = cultureDue({ ...line, blood_every_days: null, medium_every_days: null }, [], '2026-12-01')
    expect(due.bloodDue).toBeNull()
    expect(due.alerts).toEqual([])
  })

  it('reads a line and its log back from the database shape', () => {
    const line = toLine({ id: 'a', name: 'HB3', thawed_on: '2026-11-20T00:00:00+00:00', blood_every_days: '4', status: 'nonsense', haematocrit: '' })
    expect(line).toMatchObject({ thawed_on: '2026-11-20', blood_every_days: 4, status: 'active', haematocrit: null })
    expect(toLog({ id: 'b', line_id: 'a', at: AT('2026-11-21'), kind: 'what' }).kind).toBe('note')
  })

  it('statusOf uses only that line’s entries, and skips retired ones', () => {
    const other = newLog('other-line', 'split', {}, new Date(AT('2026-11-27')))
    const retired = { ...newLog(line.id, 'split', {}, new Date(AT('2026-11-27'))), deleted_at: AT('2026-11-27') }
    const logs = [other, retired]
    expect(logOf(line.id, logs)).toEqual([])
    expect(statusOf(line, logs, '2026-11-26').alerts.map((a) => a.kind)).toEqual(['blood_due'])
  })
})

describe('growth', () => {
  const log = [
    newLog('l', 'count', { parasitaemia: 0.5 }, new Date(AT('2026-11-20'))),
    newLog('l', 'split', { split_factor: 10 }, new Date(AT('2026-11-22'))),
    newLog('l', 'count', { parasitaemia: 0.4 }, new Date(AT('2026-11-22', '10:00'))),
  ]

  it('multiplies splits back in, so growth across a split is visible', () => {
    const curve = growthCurve(log)
    expect(curve.map((p) => p.parasitaemia)).toEqual([0.5, 0.4])
    expect(curve.map((p) => p.cumulative)).toEqual([0.5, 4])
    expect(growthPer48h(curve)).toBeCloseTo(7.7, 1)
  })

  it('needs two counts and a sensible gap', () => {
    expect(growthPer48h(growthCurve(log.slice(0, 1)))).toBeNull()
    const tooClose = [newLog('l', 'count', { parasitaemia: 1 }, new Date(AT('2026-11-20', '09:00'))), newLog('l', 'count', { parasitaemia: 2 }, new Date(AT('2026-11-20', '10:00')))]
    expect(growthPer48h(growthCurve(tooClose))).toBeNull()
  })

  it('projects forward from the last count, and divides by a split made since', () => {
    const now = projected(log, new Date(AT('2026-11-23', '10:00')))
    expect(now!.hours).toBe(24)
    expect(now!.value).toBeGreaterThan(0.4)
    const afterSplit = projected([...log, newLog('l', 'split', { split_factor: 8 }, new Date(AT('2026-11-23')))], new Date(AT('2026-11-23', '10:00')))
    expect(afterSplit!.value).toBeCloseTo(now!.value / 8, 6)
  })

  it('never reports more than a wholly infected culture, and stops guessing after three days', () => {
    const fast = [
      newLog('l', 'count', { parasitaemia: 1 }, new Date(AT('2026-11-20'))),
      newLog('l', 'count', { parasitaemia: 20 }, new Date(AT('2026-11-22'))),
    ]
    expect(projected(fast, new Date(AT('2026-11-24')))!.value).toBe(100)
    const stale = projected(fast, new Date(AT('2026-11-30')))!
    expect(stale.estimated).toBe(false)
    expect(stale.value).toBe(20)
  })

  it('has nothing to project with no counts', () => {
    expect(projected([], new Date())).toBeNull()
  })
})

describe('splitting', () => {
  it('works out what to carry over, and the volumes add up', () => {
    const plan = splitPlan({ parasitaemia: 4, target: 0.5, volume: 10, haematocrit: 4 })
    if ('error' in plan) throw new Error(plan.error)
    expect(plan.factor).toBe(8)
    expect(plan.carryMl).toBeCloseTo(0.05, 6)
    expect(plan.bloodMl).toBeCloseTo(0.35, 6)
    expect(plan.carryMl + plan.bloodMl + plan.mediumMl).toBeCloseTo(10, 6)
    // The cells carried over bring their own parasites: 0.05 mL at 4 % in 0.4 mL of cells is 0.5 %.
    expect((plan.carryMl * 4) / (plan.carryMl + plan.bloodMl)).toBeCloseTo(0.5, 6)
    expect(plan.warnings).toEqual([])
  })

  it('warns when the volume to carry is too small to pipette, or the step is a big one', () => {
    const tiny = splitPlan({ parasitaemia: 20, target: 0.5, volume: 5, haematocrit: 2 })
    if ('error' in tiny) throw new Error(tiny.error)
    expect(tiny.carryMl).toBeCloseTo(0.0025, 6)
    expect(tiny.warnings.join(' ')).toMatch(/50 µL/)
    expect(tiny.warnings.join(' ')).toMatch(/40-fold/)
  })

  it('refuses the impossible, in words', () => {
    expect(splitPlan({ parasitaemia: 0.5, target: 1, volume: 10, haematocrit: 4 })).toEqual({ error: expect.stringContaining('not below') })
    expect(splitPlan({ parasitaemia: 0, target: 1, volume: 10, haematocrit: 4 })).toEqual({ error: expect.stringContaining('above zero') })
    expect(splitPlan({ parasitaemia: 4, target: 0.5, volume: 0, haematocrit: 4 })).toEqual({ error: expect.stringContaining('volume') })
    expect(splitPlan({ parasitaemia: 4, target: 0.5, volume: 10, haematocrit: 0 })).toEqual({ error: expect.stringContaining('haematocrit') })
  })
})

describe('what a device is sent', () => {
  const prefs = { ...DEFAULT_PREFS }

  it('reads stored choices, and fills in anything missing', () => {
    expect(readPrefs({ timers: false, morningAt: '7:05' })).toMatchObject({ timers: false, todos: true, morningAt: '07:05' })
    expect(readPrefs(null)).toEqual(DEFAULT_PREFS)
    expect(readPrefs({ morningAt: '99:99' }).morningAt).toBe(DEFAULT_PREFS.morningAt)
  })

  it('sends a summary once, inside the window after the chosen time', () => {
    expect(digestDue('08:00', { day: '2026-12-01', minutes: 8 * 60 }, null)).toBe(true)
    expect(digestDue('08:00', { day: '2026-12-01', minutes: 7 * 60 + 59 }, null)).toBe(false)
    expect(digestDue('08:00', { day: '2026-12-01', minutes: 11 * 60 }, null)).toBe(false) // too late to be a morning
    expect(digestDue('08:00', { day: '2026-12-01', minutes: 8 * 60 }, '2026-12-01')).toBe(false) // already sent today
    expect(digestDue('08:00', { day: '2026-12-02', minutes: 8 * 60 }, '2026-12-01')).toBe(true)
  })

  it('writes a morning summary of to-dos and cultures', () => {
    const msg = morningDigest(
      prefs,
      '2026-12-01',
      [
        { title: 'Order FBS', due: '2026-11-28', done: false },
        { title: 'Book the microscope', due: '2026-12-01', done: false },
        { title: 'Done already', due: '2026-12-01', done: true },
      ],
      [{ name: '3D7', alerts: [{ kind: 'blood_due', day: '2026-12-01', level: 'due' }] }],
    )
    expect(msg!.title).toBe('Today: to-dos and cultures')
    expect(msg!.body).toContain('2 to-dos (1 overdue)')
    expect(msg!.body).toContain('3D7: blood due today')
  })

  it('says nothing when there is nothing to say, or when the device does not want it', () => {
    expect(morningDigest(prefs, '2026-12-01', [], [])).toBeNull()
    expect(morningDigest({ ...prefs, todos: false }, '2026-12-01', [{ title: 'x', due: '2026-12-01', done: false }], [])).toBeNull()
  })

  it('checks in the evening for runs left open', () => {
    const runs = [
      { name: 'PCR of PfHSP70', status: 'running', started_at: AT('2026-12-01') },
      { name: 'Finished one', status: 'finished', started_at: AT('2026-12-01') },
    ]
    expect(eveningDigest(prefs, '2026-12-01', runs)!.title).toBe('A run is still open')
    expect(eveningDigest({ ...prefs, overnight: false }, '2026-12-01', runs)).toBeNull()
    expect(eveningDigest(prefs, '2026-12-01', runs.slice(1))).toBeNull()
  })
})

describe('the growth track the chart draws', () => {
  const t = (d: number, h: number) => new Date(2026, 11, d, h)
  const logs = [
    newLog('L', 'count', { parasitaemia: 1 }, t(1, 9)),
    newLog('L', 'count', { parasitaemia: 2 }, t(3, 9)),
    newLog('L', 'split', { split_factor: 4, parasitaemia: 0.5, stage: 'weekend' }, t(3, 12)),
  ]

  it('drops at a split from where the count had grown to, down to the count aimed for', () => {
    const track = growthTrack(logs, t(4, 9), 4)
    expect(track.map((p) => p.kind)).toEqual(['count', 'count', 'split-from', 'split-to', 'now', 'ahead'])
    expect(track[2].value).toBeCloseTo(2 * 2 ** (3 / 48), 6)
    expect(track[3]).toEqual(expect.objectContaining({ value: 0.5, weekend: true, estimated: true }))
    // Carries on from 0.5 % at the measured rate: doubling every 48 h.
    expect(track[4].value).toBeCloseTo(0.5 * 2 ** (21 / 48), 6)
    // Two days on at most, short of the 4 % maximum.
    expect(Date.parse(track[5].at) - t(4, 9).getTime()).toBeCloseTo(48 * 3_600_000, -3)
  })

  it('works out the count after from the dilution when none is stored', () => {
    const plain = logs.map((e) => (e.kind === 'split' ? { ...e, parasitaemia: null, stage: null } : e))
    const track = growthTrack(plain, t(3, 13))
    expect(track[3].value).toBeCloseTo(track[2].value / 4, 6)
    expect(track[3].weekend).toBe(false)
  })

  it('stops at the last entry when the count is too old to carry forward', () => {
    expect(growthTrack(logs, t(9, 9)).map((p) => p.kind)).toEqual(['count', 'count', 'split-from', 'split-to'])
  })
})

describe('culture care on the weekend', () => {
  const line = { status: 'active', thawed_on: '2026-11-30', blood_every_days: 4, medium_every_days: 2, blood_expires_on: null, medium_expires_on: null }
  const split = [{ kind: 'split', at: '2026-12-02T10:00:00Z' }]

  it('asks on Friday for blood due on Sunday', () => {
    const due = cultureDue(line, split, '2026-12-04')
    expect(due.bloodDue).toBe('2026-12-06')
    expect(due.alerts).toEqual([{ kind: 'blood_due', day: '2026-12-06', level: 'due', early: true }])
    expect(alertText(due.alerts[0])).toBe('blood due Sunday, give it today')
  })

  it('is not early on Thursday, and every day counts when you work every day', () => {
    expect(cultureDue(line, split, '2026-12-03').alerts.filter((a) => a.kind === 'blood_due')).toEqual([])
    expect(cultureDue(line, split, '2026-12-04', [0, 1, 2, 3, 4, 5, 6]).alerts.map((a) => a.kind)).toEqual(['medium_due'])
  })
})

describe('a weekend job just done on Friday', () => {
  it('waits for Monday instead of asking again on Friday', () => {
    const line = { status: 'active', thawed_on: '2026-11-30', blood_every_days: 4, medium_every_days: 2, blood_expires_on: null, medium_expires_on: null }
    const due = cultureDue(line, [{ kind: 'split', at: '2026-12-04T15:00:00Z' }], '2026-12-04')
    expect(due.mediumDue).toBe('2026-12-06')
    expect(due.alerts).toEqual([])
  })
})
