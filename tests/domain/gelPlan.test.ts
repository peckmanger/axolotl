import { describe, expect, it } from 'vitest'
import { BUILTIN_LADDERS } from '../../src/domain/ladders'
import { AGAROSE_RANGES, GEL_DEFAULTS, bandRf, calibrateK, expectedLabel, gelSpeed, planLanes, runEstimate, suggestLadder, suggestPercent, unresolvable } from '../../src/domain/gelPlan'

describe('choosing the percentage', () => {
  it('takes the percentage whose range sits around the fragments', () => {
    // 800 bp to 8 kb: several percentages cover it; 1 % is the one centred on it.
    expect(suggestPercent([8000, 800]).percent).toBe(1)
    // Big fragments only: the loosest gel.
    expect(suggestPercent([20000, 6000]).percent).toBe(0.5)
    // Small ones: a tight gel, but not the 3 % that is meant for under 100 bp.
    expect(suggestPercent([300, 120]).percent).toBe(2)
    // A pair of fragments from a 5 kb plasmid: the ordinary 1 % gel.
    expect(suggestPercent([3000, 2000]).percent).toBe(1)
    // Under 100 bp needs the tightest gel there is.
    expect(suggestPercent([80, 40]).percent).toBe(3)
  })

  it('says when no single percentage covers the spread', () => {
    const r = suggestPercent([25000, 80])
    expect(r.covers).toBe(false)
    expect(r.missed.length).toBeGreaterThan(0)
  })

  it('every range in the table runs low to high', () => {
    for (const r of AGAROSE_RANGES) expect(r.from).toBeLessThan(r.to)
  })

  it('has an answer with nothing to go on', () => {
    expect(suggestPercent([]).percent).toBe(1)
  })
})

describe('choosing the ladder', () => {
  it('picks one whose bands bracket the fragments', () => {
    const l = suggestLadder([9000, 4000], BUILTIN_LADDERS)!
    expect(Math.max(...l.bands)).toBeGreaterThanOrEqual(9000)
    expect(l.kind).toBe('dna')
  })

  it('picks a fine ladder for small fragments', () => {
    const l = suggestLadder([250, 120], BUILTIN_LADDERS)!
    expect(Math.min(...l.bands)).toBeLessThanOrEqual(120)
  })

  it('keeps to protein standards for a blot', () => {
    expect(suggestLadder([55, 25], BUILTIN_LADDERS, 'protein')!.kind).toBe('protein')
  })
})

describe('run time', () => {
  it('follows speed = k · (V/cm) / percent', () => {
    expect(gelSpeed(1, GEL_DEFAULTS)).toBeCloseTo(7, 6) // 1.4 × 5 ÷ 1
    expect(gelSpeed(2, GEL_DEFAULTS)).toBeCloseTo(3.5, 6)
  })

  it('turns that into minutes and a voltage for the dial', () => {
    const e = runEstimate(1)
    expect(e.minutes).toBe(51) // 6 cm at 7 cm/h
    expect(e.volts).toBe(100) // 5 V/cm over a 20 cm tank
    expect(e.note).toContain('6 cm takes 51 min')
  })

  it('takes twice as long at half the field', () => {
    const slow = runEstimate(1, { ...GEL_DEFAULTS, voltsPerCm: 2.5 })
    expect(slow.minutes).toBe(103) // 51.4 min doubled, rounded
  })

  it('calibrates k from one real gel', () => {
    // 6 cm in an hour at 5 V/cm in a 1 % gel means k = 1.2.
    expect(calibrateK(6, 60, 1, 5)).toBe(1.2)
    expect(calibrateK(0, 60, 1, 5)).toBeNull()
    // And the calibrated k reproduces the gel it came from.
    const k = calibrateK(5, 45, 1.5, 5)!
    expect(runEstimate(1.5, { ...GEL_DEFAULTS, k, runCm: 5 }).minutes).toBeCloseTo(45, 0)
  })
})

describe('the picture', () => {
  const ladder = BUILTIN_LADDERS[0]

  it('puts a big fragment near the well and a small one near the bottom', () => {
    const big = bandRf(Math.max(...ladder.bands), ladder.id)
    const small = bandRf(Math.min(...ladder.bands), ladder.id)
    expect(big).toBeLessThan(small)
    expect(big).toBeGreaterThanOrEqual(0)
    expect(small).toBeLessThanOrEqual(1)
  })

  it('places bands evenly in the logarithm of size, which is how a gel is read', () => {
    // Equal ratios should be equal distances: 8000/4000 and 4000/2000.
    const a = bandRf(8000, ladder.id)
    const b = bandRf(4000, ladder.id)
    const c = bandRf(2000, ladder.id)
    expect(b - a).toBeCloseTo(c - b, 6)
  })

  it('warns about two bands that will run together', () => {
    expect(unresolvable([5000, 5050], ladder.id)).toHaveLength(1)
    expect(unresolvable([5000, 1000], ladder.id)).toHaveLength(0)
  })
})

describe('the lane plan', () => {
  it('starts with the ladder, keeps the samples in order and puts controls last', () => {
    const lanes = planLanes({
      what: 'the digest in step 3',
      samples: [
        { name: 'Double digest', sizes: [4000, 1200] },
        { name: 'EcoRI alone', sizes: [5200], control: true },
        { name: 'Uncut', sizes: [5200], control: true },
      ],
    })
    expect(lanes.map((l) => l.sample)).toEqual(['Ladder', 'Double digest', 'EcoRI alone', 'Uncut'])
    expect(lanes[0].ladder).toBe(true)
    expect(lanes[2].control).toBe(true)
  })

  it('repeats the ladder on a wide gel, where the far edge is hard to read', () => {
    const many = Array.from({ length: 9 }, (_, i) => ({ name: `Colony ${i + 1}`, sizes: [1500] }))
    const lanes = planLanes({ what: 'colony PCR', samples: many })
    expect(lanes).toHaveLength(11)
    expect(lanes[lanes.length - 1].ladder).toBe(true)
  })

  it('writes the expected sizes largest first', () => {
    expect(expectedLabel([1200, 4100])).toBe('4.10 kb + 1.20 kb')
    expect(expectedLabel([])).toBe('')
  })
})
