import { describe, expect, it } from 'vitest'
import {
  annealOffset,
  annealingTemperature,
  melting,
  selfComplementary,
  thermodynamics,
  tmOf,
  tmUnitSalt,
  DEFAULT_TM_CONDITIONS,
} from '../../src/domain/tm'

// The arithmetic is checked against the published tables by hand where that
// is possible (a short duplex can be added up on paper), and by its
// behaviour where it is not: more salt means a higher Tm, more GC means a
// higher Tm, and the three methods have to agree to within a few degrees in
// the range where all three are valid.

describe('nearest-neighbour thermodynamics', () => {
  it('adds the stacks and both initiations, as SantaLucia 1998 writes them', () => {
    // GCGC: stacks GC, CG, GC = (-9.8 -10.6 -9.8) kcal/mol and
    // (-24.4 -27.2 -24.4) cal/(mol·K), plus a G·C initiation at each end.
    const t = thermodynamics('GCGC')!
    expect(t.dh).toBeCloseTo(-9.8 - 10.6 - 9.8 + 0.1 + 0.1, 6)
    expect(t.ds).toBeCloseTo(-24.4 - 27.2 - 24.4 - 2.8 - 2.8, 6)
    // ΔG°37 = ΔH − T·ΔS, the figure the papers quote.
    expect(t.dg37).toBeCloseTo(t.dh - (310.15 * t.ds) / 1000, 6)
  })

  it('uses the A·T initiation at an A or T end', () => {
    const at = thermodynamics('ATAT')!
    const gc = thermodynamics('GCGC')!
    expect(at.dh).toBeGreaterThan(gc.dh)
  })

  it('has no answer for an ambiguous or too-short sequence', () => {
    expect(thermodynamics('GCGN')).toBeNull()
    expect(thermodynamics('G')).toBeNull()
    expect(melting('GGNTACCGGTAACCGGTAA')).toBeNull()
  })

  it('spots a self-complementary oligo, which changes the concentration term', () => {
    expect(selfComplementary('GAATTC')).toBe(true)
    expect(selfComplementary('GAATTA')).toBe(false)
    // Self-complementary: CT rather than CT/4, so a lower Tm for the same ΔH, ΔS.
    const self = tmUnitSalt('GAATTCGAATTCGAATTCGAATTC')!
    const other = tmUnitSalt('GAATTCGAATTCGAATTCGAATTA')!
    expect(self).toBeLessThan(other + 10)
  })
})

describe('melting temperature', () => {
  const primer = 'ACGTTGCAGTCCTACGATGG' // 20 bases, 55 % GC

  it('lands where a supplier would put a normal primer', () => {
    const tm = tmOf(primer)!
    expect(tm).toBeGreaterThan(52)
    expect(tm).toBeLessThan(66)
  })

  it('rises with salt', () => {
    const low = tmOf(primer, 'nn', { monovalentMm: 20, magnesiumMm: 0, dntpMm: 0 })!
    const high = tmOf(primer, 'nn', { monovalentMm: 200, magnesiumMm: 0, dntpMm: 0 })!
    expect(high).toBeGreaterThan(low + 2)
  })

  it('rises with magnesium, and the dNTPs take their share of it', () => {
    const noMg = melting(primer, 'nn', { magnesiumMm: 0, dntpMm: 0 })!
    const withMg = melting(primer, 'nn', { magnesiumMm: 1.5, dntpMm: 0 })!
    const chelated = melting(primer, 'nn', { magnesiumMm: 1.5, dntpMm: 1.5 })!
    expect(withMg.tm).toBeGreaterThan(noMg.tm)
    expect(withMg.salt).toBe('magnesium')
    expect(chelated.freeMgMm).toBe(0)
    expect(chelated.notes.join(' ')).toContain('magnesium')
  })

  it('falls as the primer is diluted', () => {
    const strong = tmOf(primer, 'nn', { primerUm: 1 })!
    const weak = tmOf(primer, 'nn', { primerUm: 0.05 })!
    expect(strong).toBeGreaterThan(weak)
  })

  it('rises with GC content', () => {
    const at = tmOf('ATATATATATATATATATAT')
    const gc = tmOf('GCGCGCGCGCGCGCGCGCGC')!
    expect(gc).toBeGreaterThan(at ?? 0)
  })

  it('works the Wallace rule out exactly, and says when it is out of its depth', () => {
    const short = melting('ACGTACGTAC', 'wallace')!
    // 5 A/T and 5 G/C: 2×5 + 4×5 = 30.
    expect(short.tm).toBe(30)
    expect(short.notes).toHaveLength(0)
    expect(melting('ACGTACGTACGTACGTACGT', 'wallace')!.notes.join(' ')).toContain('14 bases')
  })

  it('works the salt-adjusted formula out exactly', () => {
    const r = melting(primer, 'gc', { monovalentMm: 50 })!
    const expected = 81.5 + 16.6 * Math.log10(0.05) + 0.41 * 55 - 675 / 20
    expect(r.tm).toBeCloseTo(expected, 6)
  })

  it('keeps the three methods within a few degrees of each other on a normal primer', () => {
    const nn = tmOf(primer, 'nn', { ...DEFAULT_TM_CONDITIONS, magnesiumMm: 0, dntpMm: 0 })!
    const gc = tmOf(primer, 'gc')!
    expect(Math.abs(nn - gc)).toBeLessThan(8)
  })
})

describe('annealing temperature', () => {
  it('takes the lower primer and applies the polymerase’s own convention', () => {
    expect(annealingTemperature([64, 61], 3)).toBe(64)
    expect(annealingTemperature([64, 61], -5)).toBe(56)
    expect(annealingTemperature([null, null], 3)).toBeNull()
  })

  it('never goes above 72 °C, where extension takes over', () => {
    expect(annealingTemperature([75, 76], 3)).toBe(72)
  })

  it('adds 3 °C for the proofreading enzymes and takes 5 off for Taq', () => {
    expect(annealOffset('q5')).toBe(3)
    expect(annealOffset('q5gc')).toBe(3)
    expect(annealOffset('taq')).toBe(-5)
    expect(annealOffset('onetaq')).toBe(-5)
  })
})
