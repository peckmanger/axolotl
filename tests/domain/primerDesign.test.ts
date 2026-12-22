import { describe, expect, it } from 'vitest'
import { cleanSequence, reverseComplement } from '../../src/domain/enzymes'
import { bindingSites, candidates, clampBases, designPrimers, longestRun, pair3Prime, self3Prime, DESIGN_DEFAULTS } from '../../src/domain/primerDesign'
import { tmOf } from '../../src/domain/tm'

/** A template with the four bases in a mixture a designer can actually work with. */
function template(n: number, seed = 42): string {
  let x = seed
  let out = ''
  for (let i = 0; i < n; i++) {
    x = (x * 1103515245 + 12345) % 2147483648
    out += 'ACGT'[Math.floor(x / 65536) % 4]
  }
  return out
}

describe('the screens a candidate has to pass', () => {
  it('counts the longest run of one base', () => {
    expect(longestRun('AACCGGTT')).toBe(2)
    expect(longestRun('AGGGGGC')).toBe(5)
    expect(longestRun('A')).toBe(1)
  })

  it('counts G and C in the last five bases', () => {
    expect(clampBases('AAAAAAAAAG')).toBe(1)
    expect(clampBases('AAAAAGCGCG')).toBe(5)
    expect(clampBases('AAAAAAAAAA')).toBe(0)
  })

  it("sees a 3' end that folds back on the primer", () => {
    // The last six bases are the complement of the first six.
    expect(self3Prime('GAATTCTTTTTTTTGAATTC')).toBeGreaterThanOrEqual(6)
    expect(self3Prime('ACGTACGTAAGGTTCCATCG')).toBeLessThan(6)
  })

  it("sees two primers whose 3' ends pair with each other", () => {
    expect(pair3Prime('AAAAAAAAAAGGGGCCCC', 'TTTTTTTTTTGGGGCCCC')).toBeGreaterThanOrEqual(4)
    expect(pair3Prime('AAAAAAAAAAAAAAAAAA', 'CCCCCCCCCCCCCCCCCC')).toBe(0)
  })
})

describe('finding where a primer binds, mismatches and all', () => {
  const seq = template(2000, 11)

  it('finds the exact site, once', () => {
    const primer = seq.slice(500, 522)
    const sites = bindingSites(primer, seq, true, 0)
    expect(sites).toEqual([{ at: 501, strand: 1, mismatches: 0 }])
  })

  it('finds the site on the other strand', () => {
    const primer = reverseComplement(seq.slice(800, 822))
    const sites = bindingSites(primer, seq, true, 0)
    expect(sites).toEqual([{ at: 801, strand: -1, mismatches: 0 }])
  })

  it('allows mismatches away from the 3’ end, but not at it', () => {
    const primer = seq.slice(500, 522)
    const swap = (s: string, i: number) => s.slice(0, i) + (s[i] === 'A' ? 'C' : 'A') + s.slice(i + 1)
    // A mismatch in the 5' half: still binds, and is counted.
    const atFive = bindingSites(swap(primer, 1), seq, true, 1)
    expect(atFive).toHaveLength(1)
    expect(atFive[0].mismatches).toBe(1)
    // A mismatch two bases from the 3' end: no extension, so no site.
    expect(bindingSites(swap(primer, primer.length - 2), seq, true, 2)).toHaveLength(0)
  })

  it('stops counting past the mismatch allowance', () => {
    const primer = seq.slice(500, 522)
    const other = (b: string) => (b === 'A' ? 'C' : 'A')
    const two = primer.slice(0, 1) + other(primer[1]) + other(primer[2]) + primer.slice(3)
    expect(bindingSites(two, seq, true, 1).length).toBe(0)
    expect(bindingSites(two, seq, true, 2).length).toBeGreaterThan(0)
  })

  it('finds a site that runs over the origin of a circular template, and not on a linear one', () => {
    const over = seq.slice(seq.length - 10) + seq.slice(0, 12)
    expect(bindingSites(over, seq, true, 0)).toHaveLength(1)
    expect(bindingSites(over, seq, false, 0)).toHaveLength(0)
  })
})

describe('candidates', () => {
  const seq = template(1200, 5)

  it('only returns oligos that pass every hard rule', () => {
    const { ok } = candidates(seq, 100, 300, 1)
    expect(ok.length).toBeGreaterThan(0)
    for (const c of ok) {
      expect(c.length).toBeGreaterThanOrEqual(DESIGN_DEFAULTS.minLength)
      expect(c.length).toBeLessThanOrEqual(DESIGN_DEFAULTS.maxLength)
      expect(c.tm).toBeGreaterThanOrEqual(DESIGN_DEFAULTS.minTm)
      expect(c.tm).toBeLessThanOrEqual(DESIGN_DEFAULTS.maxTm)
      expect(c.gc).toBeGreaterThanOrEqual(DESIGN_DEFAULTS.minGc)
      expect(c.polyX).toBeLessThanOrEqual(DESIGN_DEFAULTS.maxPolyX)
      expect(c.clamp).toBeGreaterThanOrEqual(DESIGN_DEFAULTS.gcClamp)
      // And it really is a piece of the template, in the right orientation.
      expect(seq.includes(c.sequence)).toBe(true)
      expect(tmOf(c.sequence)).toBeCloseTo(c.tm, 6)
    }
  })

  it('writes a reverse primer as the other strand, read 5’→3’', () => {
    const { ok } = candidates(seq, 400, 600, -1)
    expect(ok.length).toBeGreaterThan(0)
    for (const c of ok.slice(0, 20)) expect(seq.includes(reverseComplement(c.sequence))).toBe(true)
  })

  it('ranks the one closest to the ideal first', () => {
    const { ok } = candidates(seq, 100, 400, 1)
    expect(ok[0].penalty).toBeLessThanOrEqual(ok[ok.length - 1].penalty)
  })

  it('counts what it threw out, so the designer can explain itself', () => {
    const { ok, rejected } = candidates('A'.repeat(300), 1, 100, 1)
    expect(ok).toHaveLength(0)
    expect(rejected.tm + rejected.gc + rejected.polyX + rejected.clamp).toBeGreaterThan(0)
  })
})

describe('designing a pair', () => {
  const seq = template(3000, 77)

  it('gives pairs that flank the target and fit the product range', () => {
    const r = designPrimers({ template: seq, circular: true, targetFrom: 1200, targetTo: 1700 })
    expect(r.pairs.length).toBeGreaterThan(0)
    for (const p of r.pairs) {
      const fEnd = p.forward.at + p.forward.length - 1
      expect(fEnd).toBeLessThanOrEqual(1200)
      expect(p.reverse.at).toBeGreaterThanOrEqual(1700)
      expect(p.productBp).toBeGreaterThanOrEqual(DESIGN_DEFAULTS.productMin)
      expect(p.productBp).toBeLessThanOrEqual(DESIGN_DEFAULTS.productMax)
      expect(p.tmDiff).toBeLessThanOrEqual(DESIGN_DEFAULTS.maxPairTmDiff)
      // The product really does cover the target.
      expect(p.productBp).toBeGreaterThanOrEqual(1700 - 1200)
    }
  })

  it('returns the best pair first', () => {
    const r = designPrimers({ template: seq, circular: true, targetFrom: 1200, targetTo: 1700, take: 4 })
    const penalties = r.pairs.map((p) => p.penalty)
    expect(penalties).toEqual([...penalties].sort((a, b) => a - b))
    expect(r.pairs.length).toBeLessThanOrEqual(4)
  })

  it('flags a primer that would also prime somewhere else', () => {
    // A template with the forward primer's site repeated 1 kb later.
    const base = template(2000, 3)
    const repeat = base.slice(300, 330)
    const withRepeat = base.slice(0, 1500) + repeat + base.slice(1500)
    const r = designPrimers({ template: withRepeat, circular: false, targetFrom: 600, targetTo: 1000, take: 8 })
    const flagged = r.pairs.filter((p) => p.forward.misprimes + p.reverse.misprimes > 0)
    for (const p of flagged) expect(p.warnings.join(' ')).toContain('other binding site')
    // Whatever it returns first must not be a flagged pair while clean ones exist.
    if (r.pairs.some((p) => p.forward.misprimes + p.reverse.misprimes === 0))
      expect(r.pairs[0].forward.misprimes + r.pairs[0].reverse.misprimes).toBe(0)
  })

  it('says why, rather than coming back empty-handed in silence', () => {
    const r = designPrimers({ template: 'ACGT'.repeat(50), circular: false, targetFrom: 50, targetTo: 100 })
    expect(r.pairs).toHaveLength(0)
    expect(r.note).toBeTruthy()
  })

  it('honours changed rules', () => {
    const r = designPrimers({ template: seq, circular: true, targetFrom: 1200, targetTo: 1700, rules: { optTm: 68, minTm: 66, maxTm: 70 } })
    for (const p of r.pairs) {
      expect(p.forward.tm).toBeGreaterThanOrEqual(66)
      expect(p.forward.tm).toBeLessThanOrEqual(70)
    }
  })

  it('cleans the template it is given', () => {
    const r = designPrimers({ template: cleanSequence('  acgt\n' + seq), circular: true, targetFrom: 1200, targetTo: 1700 })
    expect(r.pairs.length).toBeGreaterThan(0)
  })
})
