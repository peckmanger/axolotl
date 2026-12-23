import { dnaEntries, ensureDnaUsed, hoistDnaHead, newModule, stepGroups, type DigestModule, type Module, type SequenceModule } from '../../src/domain/modules'
import { blockVersion, newBlock } from '../../src/domain/experimentBuild'
import { GEL_DEFAULTS, uncutForms, uncutLabel } from '../../src/domain/gelPlan'
import { parseSizes } from '../../src/domain/ladders'

// V2.25.0: the DNA a protocol uses lives in one section at the top, an
// experiment can name the version of a protocol it runs, and the uncut
// control on a gel is drawn as what an uncut plasmid actually looks like.

const mod = (type: Parameters<typeof newModule>[0], id: string): Module => newModule(type, id)

describe('the DNA used in a protocol (V2.25.0)', () => {
  it('appears by itself as soon as the protocol works on DNA', () => {
    const text = mod('text', 'a')
    expect(ensureDnaUsed([text])).toEqual([text])
    const withDigest = ensureDnaUsed([text, mod('digest', 'd')])
    expect(withDigest[0].type).toBe('dna_used')
    // Only ever one of them.
    expect(ensureDnaUsed(withDigest).filter((m) => m.type === 'dna_used')).toHaveLength(1)
  })

  it('gathers the section and its entries at the head of the list', () => {
    const list = [mod('text', 'a'), mod('sequence', 's1'), mod('digest', 'd'), mod('dna_used', 'u'), mod('sequence', 's2')]
    expect(hoistDnaHead(list).map((m) => m.id)).toEqual(['u', 's1', 's2', 'a', 'd'])
    // A second section dragged in from the palette folds into the first.
    expect(hoistDnaHead([...list, mod('dna_used', 'u2')]).filter((m) => m.type === 'dna_used')).toHaveLength(1)
  })

  it('leaves a protocol with no DNA exactly as it is', () => {
    const list = [mod('text', 'a'), mod('timer', 't')]
    expect(hoistDnaHead(list)).toBe(list)
  })

  it('keeps the section and its entries out of the steps', () => {
    const list = hoistDnaHead(ensureDnaUsed([mod('text', 'a'), mod('sequence', 's1'), mod('digest', 'd')]))
    expect(stepGroups(list).map((g) => g.modules[0].id)).toEqual(['a', 'd'])
    // The group's start is still its place in the real list, so the builder's
    // move, duplicate and delete buttons go on working.
    expect(stepGroups(list).map((g) => g.start)).toEqual([2, 3])
    expect(dnaEntries(list).map((m) => m.id)).toEqual(['s1'])
  })

  it('a step keeps pointing at its entry through the move', () => {
    const seq = { ...(newModule('sequence', 's1') as SequenceModule), name: 'pK13' }
    const digest = { ...(newModule('digest', 'd') as DigestModule), templateModule: 's1' }
    const list = hoistDnaHead(ensureDnaUsed([digest, seq]))
    const kept = list.find((m): m is DigestModule => m.type === 'digest')!
    expect(kept.templateModule).toBe('s1')
  })
})

describe('an uncut plasmid on a gel (V2.25.0)', () => {
  it('runs as three bands: supercoiled, linear and open circle', () => {
    const forms = uncutForms(3000)
    expect(forms.map((f) => f.label)).toEqual(['supercoiled', 'linear', 'open circle'])
    // Supercoiled is compact and runs ahead; the nicked open circle drags.
    expect(forms.map((f) => f.apparent)).toEqual([2100, 3000, 4500])
    expect(uncutLabel(3000)).toBe('≈2.10 kb supercoiled + 3.00 kb linear + ≈4.50 kb open circle')
  })

  it('lets a large supercoiled plasmid lose its lead over linear DNA', () => {
    const ratio = (bp: number) => uncutForms(bp).find((f) => f.label === 'supercoiled')!.apparent / bp
    expect(ratio(10_000)).toBeCloseTo(0.84, 2)
    expect(ratio(10_000)).toBeGreaterThan(ratio(3000))
    expect(uncutForms(60_000)[0].label).toBe('linear')
  })

  it('draws every size written for a lane, not just the first', () => {
    const sizes = (t: string) => parseSizes(t, 'dna').map((s) => s.size)
    expect(sizes(uncutLabel(3000))).toEqual([2100, 3000, 4500])
    expect(sizes('1.2 kb + 4.1 kb (5.3 kb uncut)')).toEqual([1200, 4100])
    expect(sizes('500, 1,200 bp')).toEqual([500, 1200])
    expect(sizes('1,2 kb')).toEqual([1200])
    expect(sizes('2 and 3 kb')).toEqual([2000, 3000])
    expect(sizes('pUC19 2.7 kb')).toEqual([2700])
    expect(sizes('nothing')).toEqual([])
  })

  it('follows the factors in Settings', () => {
    const rules = { ...GEL_DEFAULTS, supercoiledFactor: 0.5, openCircleFactor: 2, uncutSizeShift: 0 }
    expect(uncutForms(4000, rules).map((f) => f.apparent)).toEqual([2000, 4000, 8000])
  })

  it('says nothing about a plasmid with no length', () => {
    expect(uncutForms(0)).toEqual([])
    expect(uncutLabel(0)).toBe('')
  })
})

describe('which version of a protocol an experiment runs (V2.25.0)', () => {
  const v = (id: string, version_no: number, locked: boolean) => ({ id, version_no, locked })
  const versions = [v('v1', 1, true), v('v2', 2, true), v('v3', 3, false)]

  it('uses the newest locked version when the block names none', () => {
    expect(blockVersion(newBlock('protocol'), versions, versions[1], versions[2]).id).toBe('v2')
  })

  it('keeps the version the experiment was planned around', () => {
    expect(blockVersion(newBlock('protocol', { versionId: 'v1' }), versions, versions[1], versions[2]).id).toBe('v1')
  })

  it('falls back when that version has gone or was never locked', () => {
    expect(blockVersion(newBlock('protocol', { versionId: 'v3' }), versions, versions[1], versions[2]).id).toBe('v2')
    expect(blockVersion(newBlock('protocol', { versionId: 'gone' }), versions, versions[1], versions[2]).id).toBe('v2')
  })
})
