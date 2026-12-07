// Restriction enzymes: the common bench set, and where they cut a sequence.
//
// An enzyme is its recognition site plus two cut positions, counted from the
// start of the site: `top` on the strand written out, `bottom` on the other
// one. The difference between them is the overhang, so a site is blunt when
// they are equal, 5' when the top cuts first, and 3' when it cuts last.
// Enzymes that cut outside their site (BsaI and friends) simply have cut
// positions past the end of it.
//
// The sites themselves are written in IUPAC code, so N, R, Y and W match
// what they are meant to match. Nothing here simulates a digest: it finds
// positions and the fragment lengths between them, which is what a map needs.

export interface Enzyme {
  name: string
  /** Recognition site, 5'→3', IUPAC letters. */
  site: string
  /** Where the top strand is cut, counted from the first base of the site. */
  top: number
  /** Where the bottom strand is cut, same counting. */
  bottom: number
  /** Buffer-free note worth seeing on the map: what it leaves behind. */
  group?: 'blunt' | "5'" | "3'"
}

const E = (name: string, site: string, top: number, bottom: number): Enzyme => ({
  name,
  site,
  top,
  bottom,
  group: top === bottom ? 'blunt' : top < bottom ? "5'" : "3'",
})

/**
 * The enzymes offered on a map. Chosen as the ones that actually sit in a
 * molecular biology lab's freezer: NEB's common set, the eight-base rare
 * cutters, and the three Golden Gate type IIS enzymes.
 */
export const ENZYMES: Enzyme[] = [
  E('AatII', 'GACGTC', 5, 1),
  E('AflII', 'CTTAAG', 1, 5),
  E('AgeI', 'ACCGGT', 1, 5),
  E('ApaI', 'GGGCCC', 5, 1),
  E('AscI', 'GGCGCGCC', 2, 6),
  E('AseI', 'ATTAAT', 2, 4),
  E('AvrII', 'CCTAGG', 1, 5),
  E('BamHI', 'GGATCC', 1, 5),
  E('BbsI', 'GAAGAC', 8, 12),
  E('BclI', 'TGATCA', 1, 5),
  E('BglII', 'AGATCT', 1, 5),
  E('BsaI', 'GGTCTC', 7, 11),
  E('BsmBI', 'CGTCTC', 7, 11),
  E('BsrGI', 'TGTACA', 1, 5),
  E('BstXI', 'CCANNNNNNTGG', 8, 4),
  E('ClaI', 'ATCGAT', 2, 4),
  E('DpnI', 'GATC', 2, 2),
  E('DraI', 'TTTAAA', 3, 3),
  E('EagI', 'CGGCCG', 1, 5),
  E('EcoRI', 'GAATTC', 1, 5),
  E('EcoRV', 'GATATC', 3, 3),
  E('HindIII', 'AAGCTT', 1, 5),
  E('HpaI', 'GTTAAC', 3, 3),
  E('KpnI', 'GGTACC', 5, 1),
  E('MluI', 'ACGCGT', 1, 5),
  E('NcoI', 'CCATGG', 1, 5),
  E('NdeI', 'CATATG', 2, 4),
  E('NheI', 'GCTAGC', 1, 5),
  E('NotI', 'GCGGCCGC', 2, 6),
  E('NruI', 'TCGCGA', 3, 3),
  E('PacI', 'TTAATTAA', 5, 3),
  E('PciI', 'ACATGT', 1, 5),
  E('PmeI', 'GTTTAAAC', 4, 4),
  E('PstI', 'CTGCAG', 5, 1),
  E('PvuII', 'CAGCTG', 3, 3),
  E('SacI', 'GAGCTC', 5, 1),
  E('SalI', 'GTCGAC', 1, 5),
  E('SbfI', 'CCTGCAGG', 6, 2),
  E('ScaI', 'AGTACT', 3, 3),
  E('SfiI', 'GGCCNNNNNGGCC', 8, 5),
  E('SmaI', 'CCCGGG', 3, 3),
  E('SnaBI', 'TACGTA', 3, 3),
  E('SpeI', 'ACTAGT', 1, 5),
  E('SphI', 'GCATGC', 5, 1),
  E('SspI', 'AATATT', 3, 3),
  E('StuI', 'AGGCCT', 3, 3),
  E('XbaI', 'TCTAGA', 1, 5),
  E('XhoI', 'CTCGAG', 1, 5),
  E('XmaI', 'CCCGGG', 1, 5),
]

export const enzymeByName = (name: string, enzymes: Enzyme[] = ENZYMES): Enzyme | undefined =>
  enzymes.find((e) => e.name.toLowerCase() === name.toLowerCase())

/** Which plain bases each IUPAC letter stands for. */
const CODE: Record<string, string> = {
  A: 'A',
  C: 'C',
  G: 'G',
  T: 'T',
  U: 'T',
  R: 'AG',
  Y: 'CT',
  S: 'CG',
  W: 'AT',
  K: 'GT',
  M: 'AC',
  B: 'CGT',
  D: 'AGT',
  H: 'ACT',
  V: 'ACG',
  N: 'ACGT',
}

/** True when a sequence base is one of the bases a site letter allows. */
export function matches(siteLetter: string, base: string): boolean {
  const allowed = CODE[siteLetter.toUpperCase()]
  const b = base.toUpperCase() === 'U' ? 'T' : base.toUpperCase()
  return !!allowed && allowed.includes(b)
}

export const COMPLEMENT: Record<string, string> = {
  A: 'T',
  T: 'A',
  U: 'A',
  G: 'C',
  C: 'G',
  R: 'Y',
  Y: 'R',
  S: 'S',
  W: 'W',
  K: 'M',
  M: 'K',
  B: 'V',
  V: 'B',
  D: 'H',
  H: 'D',
  N: 'N',
}

/** The other strand, read 5'→3'. Anything unrecognised becomes N. */
export function reverseComplement(seq: string): string {
  let out = ''
  for (let i = seq.length - 1; i >= 0; i--) out += COMPLEMENT[seq[i].toUpperCase()] ?? 'N'
  return out
}

/** Only the bases, upper case, with U read as T. Whitespace, numbers and FASTA headers go. */
export function cleanSequence(text: string): string {
  return text
    .replace(/^>.*$/gm, '')
    .toUpperCase()
    .replace(/U/g, 'T')
    .replace(/[^ACGTRYSWKMBDHVN]/g, '')
}

export const gcPercent = (seq: string): number => {
  const bases = seq.toUpperCase().replace(/[^ACGT]/g, '')
  if (!bases.length) return 0
  return (bases.split('').filter((b) => b === 'G' || b === 'C').length / bases.length) * 100
}

/** Where one enzyme cuts: the top-strand cut, 1-based, and the site it belongs to. */
export interface Cut {
  enzyme: string
  /** The base after which the top strand is cut, 1-based, 1…length. */
  at: number
  /** Where the recognition site starts, 1-based. */
  siteAt: number
  strand: 1 | -1
  overhang: number
}

/**
 * Every place an enzyme cuts. A palindromic site is reported once; an
 * asymmetric one is searched on both strands. On a circular plasmid the
 * search runs over the origin, so a site split across position 1 is found.
 */
export function cutSites(sequence: string, enzyme: Enzyme, circular = true): Cut[] {
  const seq = cleanSequence(sequence)
  const n = seq.length
  if (!n) return []
  const site = enzyme.site.toUpperCase()
  const palindromic = reverseComplement(site) === site
  const strands: { site: string; strand: 1 | -1 }[] = palindromic ? [{ site, strand: 1 }] : [
    { site, strand: 1 },
    { site: reverseComplement(site), strand: -1 },
  ]
  const found: Cut[] = []
  const last = circular ? n - 1 : n - site.length
  for (let start = 0; start <= last; start++) {
    for (const s of strands) {
      let hit = true
      for (let k = 0; k < s.site.length; k++) {
        const i = start + k
        if (!circular && i >= n) {
          hit = false
          break
        }
        if (!matches(s.site[k], seq[i % n])) {
          hit = false
          break
        }
      }
      if (!hit) continue
      // On the reverse strand the cut is measured from the other end of the
      // site, which is why the offsets are mirrored here.
      const offsetTop = s.strand === 1 ? enzyme.top : s.site.length - enzyme.bottom
      const at = ((start + offsetTop - 1 + n * 2) % n) + 1
      found.push({
        enzyme: enzyme.name,
        at,
        siteAt: (start % n) + 1,
        strand: s.strand,
        overhang: enzyme.bottom - enzyme.top,
      })
    }
  }
  return found.sort((a, b) => a.at - b.at || a.enzyme.localeCompare(b.enzyme))
}

/** Every cut by any of the named enzymes, in order along the sequence. */
export function cutsFor(sequence: string, names: string[], circular = true, enzymes: Enzyme[] = ENZYMES): Cut[] {
  const out: Cut[] = []
  for (const name of names) {
    const e = enzymeByName(name, enzymes)
    if (e) out.push(...cutSites(sequence, e, circular))
  }
  return out.sort((a, b) => a.at - b.at || a.enzyme.localeCompare(b.enzyme))
}

export interface Fragment {
  /** 1-based first base of the fragment. */
  from: number
  /** 1-based last base. On a circular plasmid a fragment may wrap (to < from). */
  to: number
  bp: number
  /** The cut at each end, or null for the end of a linear sequence. */
  cutAt: string | null
  cutTo: string | null
}

/**
 * The fragments a set of cuts leaves. Lengths are what you would read off a
 * gel, so this is the part worth seeing: a cut list is noise, "4.1 kb +
 * 1.2 kb" is the answer.
 */
export function fragments(sequence: string, cuts: Cut[], circular = true): Fragment[] {
  const n = cleanSequence(sequence).length
  if (!n) return []
  const at = [...new Set(cuts.map((c) => c.at))].sort((a, b) => a - b)
  const nameAt = (p: number) => cuts.filter((c) => c.at === p).map((c) => c.enzyme).join('/')
  if (!at.length) return [{ from: 1, to: n, bp: n, cutAt: null, cutTo: null }]
  if (!circular) {
    const edges = [0, ...at, n]
    const out: Fragment[] = []
    for (let i = 0; i < edges.length - 1; i++) {
      const from = edges[i] + 1
      const to = edges[i + 1]
      if (to < from) continue
      out.push({ from, to, bp: to - from + 1, cutAt: i === 0 ? null : nameAt(edges[i]), cutTo: i === edges.length - 2 ? null : nameAt(edges[i + 1]) })
    }
    return out
  }
  if (at.length === 1) return [{ from: (at[0] % n) + 1, to: at[0], bp: n, cutAt: nameAt(at[0]), cutTo: nameAt(at[0]) }]
  return at.map((p, i) => {
    const next = at[(i + 1) % at.length]
    const bp = ((next - p + n) % n) || n
    return { from: (p % n) + 1, to: next, bp, cutAt: nameAt(p), cutTo: nameAt(next) }
  })
}

/** A short, readable length: 1.2 kb, or 480 bp. */
export const bpLabel = (bp: number): string => (bp >= 1000 ? `${(bp / 1000).toFixed(bp >= 10000 ? 1 : 2)} kb` : `${bp} bp`)

/** Enzymes that cut a sequence exactly once: the ones worth cloning into. */
export function singleCutters(sequence: string, circular = true, enzymes: Enzyme[] = ENZYMES): { enzyme: string; at: number }[] {
  const out: { enzyme: string; at: number }[] = []
  for (const e of enzymes) {
    const cuts = cutSites(sequence, e, circular)
    if (cuts.length === 1) out.push({ enzyme: e.name, at: cuts[0].at })
  }
  return out.sort((a, b) => a.at - b.at)
}
