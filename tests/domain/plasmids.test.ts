import { bpLabel, cleanSequence, cutSites, cutsFor, enzymeByName, fragments, reverseComplement, singleCutters } from '../../src/domain/enzymes'
import { parseGenBank, parseLocation, parseSequenceFile } from '../../src/domain/genbank'
import {
  amplicon,
  annealing,
  bindings,
  featureBp,
  meltingTemperature,
  newFeature,
  placed,
  plasmidLength,
  primerTm,
  siteBase,
  sortedFeatures,
  spans,
  toPlasmid,
  toPrimer,
  type Feature,
  type Plasmid,
} from '../../src/domain/plasmids'

// Step 8: the plasmid and primer repository. What is worth testing here is
// the arithmetic nobody can check by eye — where an enzyme cuts, how long the
// fragments are, what a primer melts at, and where a residue number lands —
// because everything else on the page is a form.

const plasmid = (over: Partial<Plasmid> = {}): Plasmid => ({ ...toPlasmid({ id: crypto.randomUUID(), name: 'pTest' }), ...over })

describe('sequences', () => {
  it('keeps only bases, reads U as T, and drops FASTA headers', () => {
    expect(cleanSequence('>pUC19 cloning vector\nacg tu\n123 xx\n')).toBe('ACGTT')
  })

  it('complements the other strand, 5 to 3', () => {
    expect(reverseComplement('GAATTC')).toBe('GAATTC')
    expect(reverseComplement('ATGCCG')).toBe('CGGCAT')
    expect(reverseComplement('ANRY')).toBe('RYNT')
  })

  it('writes a length the way a gel is read', () => {
    expect(bpLabel(480)).toBe('480 bp')
    expect(bpLabel(1200)).toBe('1.20 kb')
    expect(bpLabel(12000)).toBe('12.0 kb')
  })
})

describe('restriction sites', () => {
  const eco = enzymeByName('EcoRI')!

  it('cuts where the enzyme says it cuts', () => {
    //                       1234567890
    const cuts = cutSites('TTGAATTCTT', eco, false)
    expect(cuts).toHaveLength(1)
    // G^AATTC with the G at base 3, so the top strand is cut after base 3.
    expect(cuts[0].at).toBe(3)
    expect(cuts[0].siteAt).toBe(3)
    expect(cuts[0].overhang).toBe(4)
  })

  it('finds a site that runs over the origin of a circular plasmid, and only then', () => {
    // TTCxxxxxGAA: the site GAATTC is split across position 1.
    const seq = 'TTCAAAAAAAGAA'
    expect(cutSites(seq, eco, true)).toHaveLength(1)
    expect(cutSites(seq, eco, false)).toHaveLength(0)
  })

  it('reads an asymmetric site on both strands, and cuts the right way round', () => {
    const bsa = enzymeByName('BsaI')!
    // GGTCTC N^NNN: the cut is one base past the site.
    const forward = cutSites('AAGGTCTCATGCAAA', bsa, false)
    expect(forward.map((c) => [c.strand, c.at])).toEqual([[1, 9]])
    // The same site on the other strand: GAGACC, cut on our top strand five
    // bases before it.
    const reverse = cutSites('AAAAAAAGAGACCAA', bsa, false)
    expect(reverse.map((c) => [c.strand, c.at])).toEqual([[-1, 2]])
  })

  it('ambiguous letters in a site match what they stand for', () => {
    const bst = enzymeByName('BstXI')!
    expect(cutSites('CCACTGACGTGG', bst, false)).toHaveLength(1)
    expect(cutSites('CCACTGACGTGC', bst, false)).toHaveLength(0)
  })

  it('a blunt cutter leaves no overhang', () => {
    expect(enzymeByName('SmaI')!.group).toBe('blunt')
    expect(enzymeByName('PstI')!.group).toBe("3'")
    expect(enzymeByName('EcoRI')!.group).toBe("5'")
  })
})

describe('fragments', () => {
  const seq = 'G'.repeat(1000)

  it('a circular plasmid with one cut gives one fragment of the whole thing', () => {
    const cuts = [{ enzyme: 'X', at: 300, siteAt: 300, strand: 1 as const, overhang: 0 }]
    expect(fragments(seq, cuts, true)).toEqual([{ from: 301, to: 300, bp: 1000, cutAt: 'X', cutTo: 'X' }])
  })

  it('two cuts give two pieces that add up to the plasmid', () => {
    const cuts = [
      { enzyme: 'A', at: 100, siteAt: 100, strand: 1 as const, overhang: 0 },
      { enzyme: 'B', at: 400, siteAt: 400, strand: 1 as const, overhang: 0 },
    ]
    const pieces = fragments(seq, cuts, true)
    expect(pieces.map((f) => f.bp)).toEqual([300, 700])
    expect(pieces.reduce((n, f) => n + f.bp, 0)).toBe(1000)
  })

  it('a linear sequence keeps its two ends', () => {
    const cuts = [{ enzyme: 'A', at: 100, siteAt: 100, strand: 1 as const, overhang: 0 }]
    expect(fragments(seq, cuts, false).map((f) => [f.bp, f.cutAt, f.cutTo])).toEqual([
      [100, null, 'A'],
      [900, 'A', null],
    ])
  })

  it('no cuts at all leaves the plasmid whole', () => {
    expect(fragments(seq, [], true)).toEqual([{ from: 1, to: 1000, bp: 1000, cutAt: null, cutTo: null }])
  })

  it('lists the enzymes that cut exactly once', () => {
    const seq = `AAAA${'GAATTC'}AAAAAAAA${'GGATCC'}AAAA${'GAATTC'}AAAA`
    const once = singleCutters(seq, false).map((s) => s.enzyme)
    expect(once).toContain('BamHI')
    expect(once).not.toContain('EcoRI')
    expect(cutsFor(seq, ['EcoRI'], false)).toHaveLength(2)
  })
})

describe('melting temperature', () => {
  it('is in the range a supplier quotes', () => {
    // A 20-mer at 50 % GC: every oligo calculator puts this in the high 50s.
    const tm = meltingTemperature('ACGTACGTAGCTAGCTAGCT')!
    expect(tm).toBeGreaterThan(50)
    expect(tm).toBeLessThan(62)
  })

  it('rises with GC content and with length', () => {
    const at = meltingTemperature('ATATATATATATATATATAT')!
    const gc = meltingTemperature('GCGCGCGCGCGCGCGCGCGC')!
    expect(gc).toBeGreaterThan(at + 20)
    expect(meltingTemperature('ACGTACGTAGCTAGCTAGCTAGCTAGCT')!).toBeGreaterThan(meltingTemperature('ACGTACGTAGCTAGCTAGCT')!)
  })

  it('has no answer for something too short or not plain bases', () => {
    expect(meltingTemperature('ACGTAC')).toBeNull()
    expect(meltingTemperature('ACGTACGTAGCTAGCTAGNN')).toBeNull()
  })

  it('a typed-in figure wins over the calculation, and a pair anneals under the lower one', () => {
    expect(primerTm({ sequence: 'ACGTACGTAGCTAGCTAGCT', tm: 64 })).toBe(64)
    expect(primerTm({ sequence: 'ACGTACGTAGCTAGCTAGCT', tm: null })).toBeCloseTo(meltingTemperature('ACGTACGTAGCTAGCTAGCT')!, 6)
    expect(annealing(60, 64)).toBe(57)
    expect(annealing(null, null)).toBeNull()
  })
})

describe('primers against a plasmid', () => {
  const insert = 'ATGGCTAGCAAAGGAGAAGAACTTTTCACTGGAGTTGTCCCAATTCTTGTTGAATTAGATGGT'
  const p = plasmid({ sequence: `${'TTTTTTTTTT'}${insert}${'CCCCCCCCCC'}`, circular: true })

  it('finds a forward primer and a reverse primer, with the strand', () => {
    const fwd = insert.slice(0, 20)
    const rev = reverseComplement(insert.slice(-20))
    expect(bindings(fwd, p)).toEqual([{ at: 11, strand: 1 }])
    expect(bindings(rev, p)).toEqual([{ at: 11 + insert.length - 20, strand: -1 }])
  })

  it('works out the amplicon the pair would give', () => {
    const got = amplicon(insert.slice(0, 20), reverseComplement(insert.slice(-20)), p)
    expect(got).toEqual({ from: 11, to: 10 + insert.length, bp: insert.length })
  })

  it('finds a primer that spans the origin of a circular plasmid', () => {
    const circular = plasmid({ sequence: 'ACGTACGTAGCTAGCTAGCTTTTTTTTTTT', circular: true })
    // The last 10 bases plus the first 10: only a circular molecule has this.
    const over = 'TTTTTTTTTTACGTACGTAG'
    expect(bindings(over, circular)).toEqual([{ at: 21, strand: 1 }])
    expect(bindings(over, { ...circular, circular: false })).toEqual([])
  })

  it('ignores something too short to be a primer', () => {
    expect(bindings('ATGGC', p)).toEqual([])
  })
})

describe('features', () => {
  const length = 1000

  it('a feature that crosses the origin is drawn as two spans and counted once', () => {
    const f: Feature = { ...newFeature('misc', 950, 50), id: 'f1' }
    expect(spans(f, length)).toEqual([
      { from: 950, to: 1000 },
      { from: 1, to: 50 },
    ])
    expect(featureBp(f, length)).toBe(101)
  })

  it('a modification site given as a residue lands on that codon', () => {
    const cds: Feature = { ...newFeature('cds', 101, 400), id: 'cds' }
    const site: Feature = { ...newFeature('phosphorylation', 1, 1), id: 's1', cds_id: 'cds', aa: 3 }
    // Residue 3 starts six bases into the coding sequence.
    expect(siteBase(site, [cds, site], length)).toBe(107)
    expect(placed(site, [cds, site], length)).toMatchObject({ start: 107, end: 109 })
  })

  it('on a reverse coding sequence the residues run the other way', () => {
    const cds: Feature = { ...newFeature('cds', 101, 400), id: 'cds', strand: -1 }
    const site: Feature = { ...newFeature('glycosylation', 1, 1), id: 's1', cds_id: 'cds', aa: 2 }
    expect(siteBase(site, [cds, site], length)).toBe(397)
    expect(placed(site, [cds, site], length)).toMatchObject({ start: 395, end: 397, strand: -1 })
  })

  it('a record keeps its length from the sequence, and bad values do not get through', () => {
    const p = toPlasmid({ id: 'x', name: 'pX', sequence: 'acgt acgt', features: [{ name: 'ori', kind: 'nonsense', start: '5', end: '9', colour: 'javascript:1' }] })
    expect(p.sequence).toBe('ACGTACGT')
    expect(plasmidLength(p)).toBe(8)
    expect(p.features[0]).toMatchObject({ kind: 'misc', start: 5, end: 9, colour: '#9ca3af' })
  })

  it('lists features in the order they sit on the plasmid, longest first at a tie', () => {
    const p = plasmid({
      sequence: 'A'.repeat(1000),
      features: [
        { ...newFeature('misc', 500, 600), id: 'b', name: 'B' },
        { ...newFeature('cds', 100, 200), id: 'a', name: 'A' },
        { ...newFeature('promoter', 100, 400), id: 'c', name: 'C' },
      ],
    })
    expect(sortedFeatures(p).map((f) => f.name)).toEqual(['C', 'A', 'B'])
  })

  it('a primer sequence is cleaned on the way in and a direction is always one of two', () => {
    expect(toPrimer({ id: 'p', name: 'oVK1', sequence: 'acg-tacg', direction: 'sideways' })).toMatchObject({ sequence: 'ACGTACG', direction: 'fwd' })
  })
})

describe('GenBank and FASTA', () => {
  const gb = `LOCUS       pTest                   120 bp ds-DNA     circular SYN 02-DEC-2026
DEFINITION  A test plasmid.
FEATURES             Location/Qualifiers
     promoter        1..40
                     /label=T7 promoter
     CDS             41..100
                     /label=mCherry
                     /note="red"
     rep_origin      complement(101..120)
                     /label=ori
ORIGIN
        1 gaattcacgt acgtacgtac gtacgtacgt acgtacgtac gtacgtacgt acgtacgtac
       61 gtacgtacgt acgtacgtac gtacgtacgt acgtacgtac gtacgtacgt acgtggatcc
//
`

  it('reads the name, the shape, the sequence and the features', () => {
    const parsed = parseGenBank(gb)!
    expect(parsed.name).toBe('A test plasmid.')
    expect(parsed.circular).toBe(true)
    expect(parsed.sequence).toHaveLength(120)
    expect(parsed.features.map((f) => [f.name, f.kind, f.start, f.end, f.strand])).toEqual([
      ['T7 promoter', 'promoter', 1, 40, 1],
      ['mCherry', 'cds', 41, 100, 1],
      ['ori', 'origin', 101, 120, -1],
    ])
  })

  it('the sequence it reads is the one the cut sites are worked out from', () => {
    const parsed = parseGenBank(gb)!
    expect(cutsFor(parsed.sequence, ['EcoRI', 'BamHI'], true).map((c) => [c.enzyme, c.at])).toEqual([
      ['EcoRI', 1],
      ['BamHI', 115],
    ])
  })

  it('reads a FASTA entry as a linear sequence with no features', () => {
    const parsed = parseSequenceFile('>oVK insert\nACGTACGT\nACGT\n')!
    expect(parsed).toMatchObject({ name: 'oVK insert', sequence: 'ACGTACGTACGT', circular: false, features: [] })
  })

  it('is nothing of the sort when the file is something else', () => {
    expect(parseSequenceFile('%PDF-1.7 binary rubbish')).toBeNull()
  })

  it('takes the ends of a joined location, so a feature over the origin survives', () => {
    expect(parseLocation('join(2400..2600,1..30)')).toEqual({ start: 2400, end: 30, strand: 1 })
    expect(parseLocation('complement(join(1..30,2400..2600))')).toEqual({ start: 1, end: 2600, strand: -1 })
    expect(parseLocation('no numbers here')).toBeNull()
  })

  it('a resistance gene and a tag are told apart from any other coding sequence', () => {
    const parsed = parseGenBank(`LOCUS       x                        60 bp    DNA     circular SYN
FEATURES             Location/Qualifiers
     CDS             1..30
                     /label=AmpR
                     /note="ampicillin resistance"
     CDS             31..60
                     /label=6xHis-tag
ORIGIN
        1 acgtacgtac gtacgtacgt acgtacgtac gtacgtacgt acgtacgtac gtacgtacgt
//`)
    expect(parsed.features.map((f) => f.kind)).toEqual(['resistance', 'tag'])
  })
})
