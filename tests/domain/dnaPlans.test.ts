import { describe, expect, it } from 'vitest'
import { ENZYMES, cleanSequence, cutsFor, fragments, reverseComplement } from '../../src/domain/enzymes'
import { digestControls, digestPlan, gibsonPlan, ngFor, pcrPlan, pmolOf, overlapAdvice } from '../../src/domain/dnaPlans'
import { DIGEST_DEFAULTS } from '../../src/domain/calcRules'

// A sequence built on purpose: one EcoRI site, one HindIII site, and a known
// distance between them, so the fragment lengths can be worked out on paper
// and compared with what the code says.
//
// The filler is pseudo-random over A, C and G only. No stretch of it can
// spell GAATTC or AAGCTT, both of which need a T, so the only sites in the
// sequence are the two put there on purpose — and a primer taken out of it is
// unique, which a run of one base would not be.
function filler(n: number, seed: number): string {
  let x = seed
  let out = ''
  for (let i = 0; i < n; i++) {
    x = (x * 1103515245 + 12345) % 2147483648
    out += 'ACG'[Math.floor(x / 65536) % 3]
  }
  return out
}
const PLASMID = filler(500, 7) + 'GAATTC' + filler(1000, 99) + 'AAGCTT' + filler(1500, 1234)

describe('digest', () => {
  const rules = { ...DIGEST_DEFAULTS, dnaUg: 1, dnaNgPerUl: 200, reactionUl: 50, unitsPerUg: 10, unitsPerUl: 10, bufferX: 10 }

  it('finds both sites and cuts where the enzyme cuts, not where the site starts', () => {
    const cuts = cutsFor(PLASMID, ['EcoRI', 'HindIII'], true, ENZYMES)
    expect(cuts.map((c) => c.enzyme)).toEqual(['EcoRI', 'HindIII'])
    // EcoRI is G^AATTC: the site starts at 501, so the top strand breaks
    // after base 501.
    expect(cuts[0].siteAt).toBe(501)
    expect(cuts[0].at).toBe(501)
    // HindIII is A^AGCTT, 1000 bases of T after the EcoRI site.
    expect(cuts[1].siteAt).toBe(507 + 1000)
    expect(cuts[1].at).toBe(1507)
  })

  it('gives fragment lengths that add up to the plasmid', () => {
    const plan = digestPlan({ ...rules, sequence: PLASMID, circular: true, enzymes: ['EcoRI', 'HindIII'], enzymes_: ENZYMES })
    expect(plan.fragments).toHaveLength(2)
    expect(plan.sizes.reduce((a, b) => a + b, 0)).toBe(cleanSequence(PLASMID).length)
    // 501 → 1507 is 1006 bases; the rest closes the circle.
    expect(plan.sizes).toEqual([2006, 1006])
  })

  it('cuts a linear sequence into one more piece than a circular one', () => {
    const circular = digestPlan({ ...rules, sequence: PLASMID, circular: true, enzymes: ['EcoRI', 'HindIII'], enzymes_: ENZYMES })
    const linear = digestPlan({ ...rules, sequence: PLASMID, circular: false, enzymes: ['EcoRI', 'HindIII'], enzymes_: ENZYMES })
    expect(linear.fragments).toHaveLength(circular.fragments.length + 1)
    expect(linear.sizes.reduce((a, b) => a + b, 0)).toBe(cleanSequence(PLASMID).length)
  })

  it('works the reaction out: units, enzyme volume, buffer, DNA and water', () => {
    const plan = digestPlan({ ...rules, sequence: PLASMID, circular: true, enzymes: ['EcoRI'], enzymes_: ENZYMES })
    const vol = (name: string) => plan.mix.find((r) => r.component.startsWith(name))!.volumeUl
    expect(vol('10× buffer')).toBe(5) // 50 µL ÷ 10
    expect(vol('DNA')).toBe(5) // 1 µg at 200 ng/µL
    expect(vol('EcoRI')).toBe(1) // 10 units at 10 U/µL
    expect(vol('Nuclease-free water')).toBe(39) // the rest of the 50 µL
    expect(plan.mix.reduce((s, r) => s + r.volumeUl, 0)).toBe(50)
    expect(plan.enzymeShare).toBeCloseTo(0.02, 6)
  })

  it('stops the enzyme taking more than a tenth of the reaction', () => {
    const plan = digestPlan({ ...rules, reactionUl: 10, dnaUg: 2, sequence: PLASMID, circular: true, enzymes: ['EcoRI'], enzymes_: ENZYMES })
    expect(plan.enzymeShare).toBeGreaterThan(0.1)
    expect(plan.warnings.join(' ')).toContain('glycerol')
  })

  it('says so when the components do not fit the reaction', () => {
    const plan = digestPlan({ ...rules, reactionUl: 5, dnaNgPerUl: 20, sequence: PLASMID, circular: true, enzymes: ['EcoRI'], enzymes_: ENZYMES })
    expect(plan.warnings.join(' ')).toContain('more than the 5 µL reaction')
  })

  it('names an enzyme that does not cut, rather than quietly leaving it out', () => {
    const plan = digestPlan({ ...rules, sequence: PLASMID, circular: true, enzymes: ['EcoRI', 'NotI'], enzymes_: ENZYMES })
    expect(plan.silent).toEqual(['NotI'])
    expect(plan.warnings.join(' ')).toContain('NotI does not cut')
  })

  it('admits it does not hold the buffer tables for a double digest', () => {
    const plan = digestPlan({ ...rules, sequence: PLASMID, circular: true, enzymes: ['EcoRI', 'HindIII'], enzymes_: ENZYMES })
    expect(plan.warnings.join(' ')).toContain('double-digest finder')
  })

  it('suggests each enzyme alone and an uncut lane', () => {
    expect(digestControls(['EcoRI', 'HindIII']).map((c) => c.label)).toEqual(['EcoRI alone', 'HindIII alone', 'No-enzyme control (uncut)'])
    // One enzyme needs no single-enzyme control: it is the reaction itself.
    expect(digestControls(['EcoRI']).map((c) => c.label)).toEqual(['No-enzyme control (uncut)'])
  })

  it('counts a site that runs over the origin of a circular plasmid', () => {
    // GAATTC split across position 1: TTC at the start, GAA at the end.
    const wrapped = 'TTC' + filler(100, 3) + 'GAA'
    expect(cutsFor(wrapped, ['EcoRI'], true, ENZYMES)).toHaveLength(1)
    expect(cutsFor(wrapped, ['EcoRI'], false, ENZYMES)).toHaveLength(0)
  })
})

describe('PCR', () => {
  const polymerase = { polymeraseId: 'q5', secPerKb: 30, minExtendS: 10 }
  const forward = cleanSequence(PLASMID).slice(400, 422)
  const reverse = reverseComplement(cleanSequence(PLASMID).slice(900, 922))

  it('finds the product and its length', () => {
    const plan = pcrPlan({ ...polymerase, template: PLASMID, circular: true, forward, reverse })
    expect(plan.forwardSites).toBe(1)
    expect(plan.reverseSites).toBe(1)
    expect(plan.from).toBe(401)
    expect(plan.to).toBe(922)
    expect(plan.productBp).toBe(522)
    // Both primers bind once, so nothing is said about where they sit. (They
    // are cut out of a GC-rich filler, so the pair does earn the melting
    // temperature warning, which is the point of that warning.)
    expect(plan.warnings.join(' ')).not.toContain('bind')
  })

  it('sets the extension time from the product and the polymerase', () => {
    const plan = pcrPlan({ ...polymerase, template: PLASMID, circular: true, forward, reverse })
    // 522 bp at 30 s/kb = 16 s.
    expect(plan.extendS).toBe(16)
  })

  it('takes the annealing temperature from the lower primer, Q5-style', () => {
    const plan = pcrPlan({ ...polymerase, template: PLASMID, circular: true, forward, reverse })
    expect(plan.annealC).toBeCloseTo(Math.min(plan.tmForward!, plan.tmReverse!) + 3, 6)
  })

  it('refuses to invent a product when a primer binds twice or not at all', () => {
    const twice = pcrPlan({ ...polymerase, template: 'GGGGCCCCGGGGCCCC'.repeat(20), circular: true, forward: 'GGGGCCCCGGGGCCCC', reverse })
    expect(twice.productBp).toBeNull()
    expect(twice.warnings.join(' ')).toMatch(/binds \d+ times|does not bind/)
  })

  it('measures a product that runs over the origin', () => {
    const seq = cleanSequence(PLASMID)
    const near = seq.slice(seq.length - 30, seq.length - 8)
    const rev = reverseComplement(seq.slice(10, 32))
    const plan = pcrPlan({ ...polymerase, template: seq, circular: true, forward: near, reverse: rev })
    expect(plan.productBp).toBe(30 + 32) // 30 bases before the origin, 32 after
  })
})

describe('Gibson assembly', () => {
  it('converts between mass and moles the way a supplier does', () => {
    // 1 µg of a 5 kb plasmid is about 0.3 pmol.
    expect(pmolOf(1000, 5000)).toBeCloseTo(0.3077, 3)
    expect(ngFor(0.3077, 5000)).toBeCloseTo(1000, 0)
  })

  const vector = { key: 'v', label: 'Backbone', bp: 5000, ngPerUl: 50, role: 'vector' as const }
  const insert = { key: 'i', label: 'Fragment 1', bp: 1000, ngPerUl: 30, role: 'insert' as const }
  const base = { reactionUl: 20, vectorPmol: 0.05, insertRatio: 2, masterMixX: 2 }

  it('puts the inserts in at a molar excess, so a short insert needs less mass', () => {
    const plan = gibsonPlan({ ...base, pieces: [vector, insert] })
    const v = plan.rows.find((r) => r.key === 'v')!
    const i = plan.rows.find((r) => r.key === 'i')!
    expect(i.pmol).toBeCloseTo(v.pmol * 2, 6)
    expect(v.ng).toBeCloseTo(ngFor(0.05, 5000), 6)
    expect(i.ng).toBeLessThan(v.ng) // five times shorter, so less mass for twice the molecules
    expect(i.ul).toBeCloseTo(i.ng / 30, 6)
  })

  it('fills the rest of the reaction with master mix and water', () => {
    const plan = gibsonPlan({ ...base, pieces: [vector, insert] })
    expect(plan.masterMixUl).toBe(10)
    expect(plan.dnaUl + plan.masterMixUl + plan.waterUl).toBeCloseTo(20, 6)
  })

  it('runs 15 min for two or three pieces and an hour from four up', () => {
    expect(gibsonPlan({ ...base, pieces: [vector, insert] }).incubationMinutes).toBe(15)
    const four = gibsonPlan({ ...base, pieces: [vector, insert, { ...insert, key: 'i2' }, { ...insert, key: 'i3' }] })
    expect(four.incubationMinutes).toBe(60)
    expect(four.recommended).toEqual([0.2, 1.0])
  })

  it('says when the total is outside the published range', () => {
    const plan = gibsonPlan({ ...base, vectorPmol: 1, pieces: [vector, insert] })
    expect(plan.warnings.join(' ')).toContain('recommended range is 0.02–0.5 pmol')
  })

  it('says when the DNA will not fit beside the master mix', () => {
    const dilute = { ...insert, ngPerUl: 0.5 }
    const plan = gibsonPlan({ ...base, pieces: [{ ...vector, ngPerUl: 0.5 }, dilute] })
    expect(plan.warnings.join(' ')).toContain('no room')
  })

  it('always suggests the vector-only control', () => {
    expect(gibsonPlan({ ...base, pieces: [vector, insert] }).controls[0].label).toContain('Vector only')
  })

  it('asks for a backbone when none is marked', () => {
    const plan = gibsonPlan({ ...base, pieces: [insert] })
    expect(plan.warnings.join(' ')).toContain('No vector chosen')
  })

  it('has an opinion about overlap length', () => {
    expect(overlapAdvice(10)).toContain('short')
    expect(overlapAdvice(20)).toBeNull()
    expect(overlapAdvice(60)).toContain('longer than it needs')
  })
})

describe('fragments', () => {
  it('leaves a single cut on a circle as one linear piece of the full length', () => {
    const cuts = cutsFor(PLASMID, ['EcoRI'], true, ENZYMES)
    const frags = fragments(PLASMID, cuts, true)
    expect(frags).toHaveLength(1)
    expect(frags[0].bp).toBe(cleanSequence(PLASMID).length)
  })
})
