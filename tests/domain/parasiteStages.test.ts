import {
  DEFAULT_LINES,
  FALCIPARUM_STAGES,
  cleanLines,
  lineFor,
  predictStage,
  stageAtHour,
  stageText,
  stageWindows,
  stagesHours,
  type ParasiteLine,
} from '../../src/domain/parasiteStages'

// Parasite stages (V2.28.0): a line's cycle and stages, and the stage a
// culture is in now worked out from the last one written down.

const line: ParasiteLine = { id: 'f', name: 'P. falciparum (48 h)', cycleHours: 48, stages: FALCIPARUM_STAGES }
const at = (hours: number) => new Date(Date.parse('2026-12-22T08:00:00Z') + hours * 3_600_000)

describe('the cycle', () => {
  it('lays the stages end to end across it', () => {
    expect(stagesHours(line)).toBe(48)
    expect(stageWindows(line).map((w) => [w.stage.name, w.from, w.to])).toEqual([
      ['Ring', 0, 22],
      ['Early trophozoite', 22, 30],
      ['Late trophozoite', 30, 38],
      ['Schizont', 38, 48],
    ])
  })

  it('stretches the last stage when the durations fall short of the cycle', () => {
    const short: ParasiteLine = { ...line, stages: [FALCIPARUM_STAGES[0], FALCIPARUM_STAGES[1]] }
    expect(stageWindows(short).map((w) => w.to)).toEqual([22, 48])
  })

  it('squeezes them in proportion when they come to more, so the cycle always wins', () => {
    const long: ParasiteLine = { ...line, cycleHours: 24 }
    const windows = stageWindows(long)
    expect(windows[0].to).toBeCloseTo(11)
    expect(windows[windows.length - 1].to).toBe(24)
  })

  it('reads the stage at any hour, wrapping round the cycle', () => {
    expect(stageAtHour(line, 0)?.name).toBe('Ring')
    expect(stageAtHour(line, 25)?.name).toBe('Early trophozoite')
    expect(stageAtHour(line, 47)?.name).toBe('Schizont')
    // Two days on is the same point in the next cycle.
    expect(stageAtHour(line, 48 + 25)?.name).toBe('Early trophozoite')
    expect(stageAtHour(line, -1)?.name).toBe('Schizont')
  })
})

describe('predicting where a culture is', () => {
  it('carries a ring stage forward through the cycle', () => {
    const seen = { stage: 'ring', at: at(0).toISOString() }
    // Rings at 08:00, read as the middle of the ring window (11 h in).
    expect(predictStage(line, seen, at(0))?.stage.name).toBe('Ring')
    expect(predictStage(line, seen, at(12))?.stage.name).toBe('Early trophozoite')
    expect(predictStage(line, seen, at(22))?.stage.name).toBe('Late trophozoite')
    expect(predictStage(line, seen, at(30))?.stage.name).toBe('Schizont')
    // One whole cycle on it is back to rings, in the next cycle.
    const next = predictStage(line, seen, at(48))
    expect(next?.stage.name).toBe('Ring')
    expect(next?.cycles).toBe(1)
  })

  it('says what comes next and when', () => {
    const p = predictStage(line, { stage: 'Schizont', at: at(0).toISOString() }, at(1))!
    expect(p.stage.name).toBe('Schizont')
    expect(p.next.name).toBe('Ring')
    expect(p.nextAt.getTime()).toBeGreaterThan(at(1).getTime())
    expect(stageText(p)).toMatch(/^Schizont, about 6 h in · ring from /)
  })

  it('refuses to guess from a stage nobody wrote down, or one too old to carry', () => {
    expect(predictStage(line, { stage: 'not a stage', at: at(0).toISOString() }, at(1))).toBeNull()
    expect(predictStage(line, { stage: 'ring', at: at(0).toISOString() }, at(100))).toBeNull()
    expect(predictStage(line, { stage: 'ring', at: at(10).toISOString() }, at(1))).toBeNull()
  })

  it('matches a stage by name as well as by id, because that is what a count carries', () => {
    expect(predictStage(line, { stage: 'Early trophozoite', at: at(0).toISOString() }, at(0))?.stage.name).toBe('Early trophozoite')
  })
})

describe('the setting', () => {
  it('falls back to the blood stages when there is nothing saved', () => {
    expect(cleanLines(undefined).map((l) => l.name)).toEqual(DEFAULT_LINES.map((l) => l.name))
    expect(cleanLines({ lines: [] })).toHaveLength(1)
  })

  it('drops what it cannot read and fills in what is missing', () => {
    const read = cleanLines([{ name: 'Mine', stages: [{ name: 'One', hours: 'wrong' }, { name: '' }] }, { name: '' }])
    expect(read).toHaveLength(1)
    expect(read[0].stages).toEqual([expect.objectContaining({ name: 'One', hours: 1 })])
    expect(read[0].cycleHours).toBe(1)
  })

  it('takes the only line when a culture names none', () => {
    expect(lineFor({ parasite_line: null }, [line])?.id).toBe('f')
    expect(lineFor({ parasite_line: null }, [line, { ...line, id: 'g' }])).toBeNull()
    expect(lineFor({ parasite_line: 'g' }, [line, { ...line, id: 'g', name: 'Other' }])?.name).toBe('Other')
  })
})
