import { allEnzymes, enzymeNotation, parseEnzymeLine, parseEnzymeList, saveEnzymes, storedEnzymes } from '../../src/domain/enzymeStore'
import { cutSites, ENZYMES, enzymeByName } from '../../src/domain/enzymes'

// The enzyme repository: the three notations a pasted list may use, what the
// numbers they give mean when the sequence is actually cut, and that one of
// your own replaces the built-in enzyme of the same name.

beforeEach(() => {
  localStorage.clear()
})

describe('reading a line', () => {
  it('takes the cut marked in the site', () => {
    // G^AATT_C: the top strand after base 1, the bottom after base 5.
    expect(parseEnzymeLine('EcoRI G^AATT_C')).toMatchObject({ name: 'EcoRI', site: 'GAATTC', top: 1, bottom: 5, group: "5'" })
    expect(parseEnzymeLine('PstI CTGCA^G')).toMatchObject({ site: 'CTGCAG', top: 5, bottom: 1, group: "3'" })
    expect(parseEnzymeLine('EcoRV GAT^ATC')).toMatchObject({ top: 3, bottom: 3, group: 'blunt' })
  })

  it('takes NEB notation for an enzyme that cuts outside its site', () => {
    expect(parseEnzymeLine('BsaI GGTCTC(1/5)')).toMatchObject({ name: 'BsaI', site: 'GGTCTC', top: 7, bottom: 11 })
    expect(parseEnzymeLine('BspQI GCTCTTC(1/4)')).toMatchObject({ site: 'GCTCTTC', top: 8, bottom: 11 })
  })

  it('takes a spreadsheet row, and refuses what it cannot read', () => {
    expect(parseEnzymeLine('SapI,GCTCTTC,8,11')).toMatchObject({ name: 'SapI', top: 8, bottom: 11 })
    expect(parseEnzymeLine('# a comment')).toBeNull()
    expect(parseEnzymeLine('NotAnEnzyme GGQQCC')).toBeNull()
    // A bare site says nothing about where it cuts, so it is not guessed at.
    expect(parseEnzymeLine('EcoRI GAATTC')).toBeNull()
    expect(parseEnzymeLine('')).toBeNull()
  })

  it('agrees with the built-in table on an enzyme both describe', () => {
    const mine = parseEnzymeLine('EcoRI G^AATT_C')!
    const built = enzymeByName('EcoRI')!
    expect({ site: mine.site, top: mine.top, bottom: mine.bottom }).toEqual({ site: built.site, top: built.top, bottom: built.bottom })
  })

  it('cuts a sequence where the imported numbers say it does', () => {
    const sapI = parseEnzymeLine('SapI GCTCTTC(1/4)')!
    //                      1234567890123456
    const cuts = cutSites('TTGCTCTTCAAAAATT', sapI, false)
    // The site starts at base 3 and the top strand is cut one base past it.
    expect(cuts.map((c) => c.at)).toEqual([10])
    expect(cuts[0].overhang).toBe(3)
  })
})

describe('a pasted list', () => {
  it('reads what it can and reports the rest', () => {
    const { enzymes, skipped } = parseEnzymeList(`# my freezer\nSapI,GCTCTTC,8,11\nBsaI GGTCTC(1/5)\nnonsense here\n\nAatII GACGT^C`)
    expect(enzymes.map((e) => e.name)).toEqual(['SapI', 'BsaI', 'AatII'])
    expect(skipped).toEqual(['nonsense here'])
  })

  it('keeps the first of two lines naming the same enzyme', () => {
    const { enzymes } = parseEnzymeList('SapI,GCTCTTC,8,11\nSapI GCTCTTC(1/4)')
    expect(enzymes).toHaveLength(1)
    expect(enzymes[0].top).toBe(8)
  })
})

describe('the repository', () => {
  it('starts as the built-in set', () => {
    expect(allEnzymes()).toHaveLength(ENZYMES.length)
  })

  it('adds your own, hides a built-in one, and lets yours replace it', () => {
    saveEnzymes({ custom: [parseEnzymeLine('SapI GCTCTTC(1/4)')!], hidden: ['DpnI'] })
    const list = allEnzymes()
    expect(list.map((e) => e.name)).toContain('SapI')
    expect(list.map((e) => e.name)).not.toContain('DpnI')
    expect(list).toHaveLength(ENZYMES.length)

    // An enzyme of yours with a built-in name is the one that is offered.
    saveEnzymes({ custom: [{ name: 'EcoRI', site: 'GAATTC', top: 2, bottom: 4 }], hidden: [] })
    const second = allEnzymes()
    expect(second.filter((e) => e.name === 'EcoRI')).toHaveLength(1)
    expect(second.find((e) => e.name === 'EcoRI')!.top).toBe(2)
  })

  it('refuses a stored enzyme that makes no sense, and survives rubbish in storage', () => {
    saveEnzymes({ custom: [{ name: 'Bad', site: 'XYZ', top: 1, bottom: 2 }], hidden: [] })
    expect(storedEnzymes().custom).toEqual([])
    localStorage.setItem('axolotl:enzymes', 'not json')
    expect(allEnzymes()).toHaveLength(ENZYMES.length)
  })

  it('writes an enzyme back out the way it was written in', () => {
    expect(enzymeNotation(enzymeByName('EcoRI')!)).toBe('G^AATT_C')
    // A blunt cutter needs only one mark.
    expect(enzymeNotation(enzymeByName('EcoRV')!)).toBe('GAT^ATC')
    expect(enzymeNotation(enzymeByName('BsaI')!)).toBe('GGTCTC(1/5)')
  })
})
