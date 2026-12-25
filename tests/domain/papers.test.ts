import { cite, inText, spansHtml, spansText } from '../../src/domain/citationStyles'
import { fromLatex, guessFromText, plainText, readCitations, splitReferences, toBibtex, toRis } from '../../src/domain/citations'
import { fileFinder, NotALibraryError, readLibrary } from '../../src/domain/libraryImport'
import { asQuote, citedAnywhere, citedLine, findIn, pageWords } from '../../src/domain/paperFind'
import { around, calloutStart, highlightAt, isEmptyMark, marksRow, mergeLines, moveMark, newMark, strong, thin, toMarks } from '../../src/domain/paperMarks'
import {
  ALL_PAPERS,
  cleanDoi,
  filterPapers,
  findDuplicate,
  folderTree,
  mergeMissing,
  newPaper,
  PAPER_SETTINGS_DEFAULTS,
  paperRow,
  parseKeywords,
  pdfFileName,
  sortPapers,
  titleKey,
  toPaper,
  toPaperSettings,
  UNFILED,
  type PaperMeta,
} from '../../src/domain/papers'
import type { Project } from '../../src/domain/projects'

// Papers (V2.31.0): citations in, citations out, the library's folders and
// filters, annotations, and a whole library from Zotero or EndNote.

const ARIEY: Partial<PaperMeta> = {
  title: 'A molecular marker of artemisinin-resistant Plasmodium falciparum malaria',
  authors: [
    { family: 'Ariey', given: 'Frédéric' },
    { family: 'Witkowski', given: 'Benoit' },
    { family: 'Amaratunga', given: 'Chanaki' },
  ],
  year: '2014',
  journal: 'Nature',
  volume: '505',
  issue: '7481',
  pages: '50–55',
  doi: '10.1038/nature12876',
}
const meta = (text: string): PaperMeta => {
  const [first] = readCitations(text)
  if (!('meta' in first)) throw new Error('no entry')
  return first.meta
}

describe('reading citations', () => {
  it('reads RIS, the format most journals offer', () => {
    const m = meta('TY  - JOUR\nAU  - Ariey, Frédéric\nAU  - Witkowski, Benoit\nTI  - A molecular marker\nJO  - Nature\nPY  - 2014/01/02\nVL  - 505\nIS  - 7481\nSP  - 50\nEP  - 55\nDO  - 10.1038/nature12876\nKW  - Kelch13\nER  - \n')
    expect(m).toMatchObject({ title: 'A molecular marker', year: '2014', journal: 'Nature', volume: '505', issue: '7481', pages: '50–55', doi: '10.1038/nature12876', keywords: ['Kelch13'] })
    expect(m.authors.map((a) => a.family)).toEqual(['Ariey', 'Witkowski'])
  })

  it('reads BibTeX with its accents and protected capitals', () => {
    const m = meta('@article{r20, title = {Use of {ML10} in {Plasmodium}}, author = {Ressurrei{\\c{c}}{\\~a}o, Margarida and van Ooij, Christiaan}, journal = "PLoS ONE", year = 2020, pages = {e0235798}, doi = {10.1371/journal.pone.0235798}}')
    expect(m.title).toBe('Use of ML10 in Plasmodium')
    expect(m.authors).toEqual([
      { family: 'Ressurreição', given: 'Margarida' },
      { family: 'van Ooij', given: 'Christiaan' },
    ])
    expect(fromLatex('M{\\"u}ller')).toBe('Müller')
  })

  it('reads PubMed and EndNote files', () => {
    expect(meta('PMID- 24352242\nTI  - A molecular marker of\n      artemisinin resistance.\nFAU - Ariey, Frederic\nDP  - 2014 Jan 2\nTA  - Nature\nJT  - Nature\nVI  - 505\nPG  - 50-5\nLID - 10.1038/nature12876 [doi]\n')).toMatchObject({ pmid: '24352242', title: 'A molecular marker of artemisinin resistance', pages: '50–55', doi: '10.1038/nature12876' })
    expect(meta('%0 Journal Article\n%A Lambros, C.\n%A Vanderberg, J. P.\n%T Synchronization in culture\n%J J Parasitol\n%D 1979\n%V 65\n%N 3\n%P 418-420\n')).toMatchObject({ title: 'Synchronization in culture', year: '1979', volume: '65' })
  })

  it('takes a link only when it is a web address', () => {
    const bib = (url: string) => meta(`@article{x, title = {T}, year = 2020, url = {${url}}}`).url
    expect(bib('javascript:alert(1)')).toBeNull()
    expect(bib('https://example.org/a\\_b')).toBe('https://example.org/a_b')
    // The same for a record already in the folder.
    expect(toPaper({ ...paperRow(newPaper()), url: 'javascript:alert(1)' }).url).toBeNull()
  })

  it('takes DOIs, PubMed numbers and pasted references as things to look up', () => {
    const list = readCitations('10.1038/nature12876\nPMID: 24352242\nTrager W, Jensen JB. Human malaria parasites in continuous culture. Science. 1976;193(4254):673-5.')
    expect(list.map((x) => ('query' in x ? (x.query.doi ?? x.query.pmid ?? 'text') : 'entry'))).toEqual(['10.1038/nature12876', '24352242', 'text'])
    expect(splitReferences('1. Ariey F. A molecular marker. Nature 2014;505:50.\n2. Gibson DG. Enzymatic assembly. Nat Methods 2009;6:343.')).toHaveLength(2)
    expect(guessFromText('Trager W, Jensen JB. Human malaria parasites in continuous culture. Science. 1976;193(4254):673-5.')).toMatchObject({ year: '1976' })
  })

  it('leaves no tag behind, not even one made by taking another out', () => {
    expect(plainText('<jats:p>In <i>P. falciparum</i> &amp; others</jats:p>')).toBe('In P. falciparum & others')
    expect(plainText('a <scr<b>ipt>x</scr</b>ipt>')).not.toContain('<')
    expect(titleKey('In <i>vitro</i>')).toBe('invitro')
  })

  it('cleans a DOI out of what surrounds it', () => {
    expect(cleanDoi('https://doi.org/10.1038/nature12876.')).toBe('10.1038/nature12876')
    expect(cleanDoi('doi:10.1016/S0092-8674(00)81683-9')).toBe('10.1016/s0092-8674(00)81683-9')
    expect(cleanDoi('no doi here')).toBeNull()
  })
})

describe('writing citations', () => {
  const p = newPaper(ARIEY)
  it('writes the four styles', () => {
    expect(spansText(cite(p, 'apa'))).toBe('Ariey, F., Witkowski, B., & Amaratunga, C. (2014). A molecular marker of artemisinin-resistant Plasmodium falciparum malaria. Nature, 505(7481), 50–55. https://doi.org/10.1038/nature12876')
    expect(spansText(cite(p, 'vancouver'))).toContain('Ariey F, Witkowski B, Amaratunga C. A molecular marker')
    expect(spansText(cite(p, 'nature'))).toContain('505, 50–55 (2014)')
    expect(spansText(cite(p, 'cell'))).toContain('(2014)')
    expect(inText(p)).toBe('(Ariey et al., 2014)')
  })

  it('marks up without letting a title write HTML', () => {
    expect(spansHtml(cite({ ...p, title: 'A <script> & more' }, 'apa'))).toContain('A &lt;script&gt; &amp; more')
  })

  it('keeps a backslash and other characters LaTeX gives a meaning to', () => {
    const title = 'Growth of 50 % of K_13 \\ C580Y & others'
    expect(toBibtex([{ ...p, title }])).toContain('50 \\% of K\\_13 \\textbackslash{} C580Y \\& others')
    expect(meta(toBibtex([{ ...p, title }])).title).toBe(title)
  })

  it('comes back the same from its own BibTeX and RIS', () => {
    for (const text of [toBibtex([p]), toRis([p])]) expect(meta(text)).toMatchObject({ title: p.title, year: '2014', volume: '505', issue: '7481', pages: '50–55', doi: p.doi, authors: p.authors })
  })
})

describe('the library', () => {
  const project = (id: string, parent: string | null, name: string) => ({ id, parent_id: parent, code: id, name, colour: '#ff5000', status: 'active', due_date: null, notes: null }) as Project
  const tree = folderTree([project('1', null, 'Kelch13'), project('2', '1', 'C580Y')], [{ id: 'f', name: 'Reading', parent_id: '1' }])
  const a = newPaper(ARIEY, { id: 'a', folders: ['2'], keywords: ['Kelch13'], relevance: 'high', added_at: '2026-01-02' })
  const b = newPaper({ title: 'Gibson assembly', authors: [{ family: 'Gibson', given: 'D' }], year: '2009' }, { id: 'b', added_at: '2026-01-01' })
  const ids = (l: { id: string }[]) => l.map((p) => p.id)

  it('keeps a paper of a sub-project in its project too', () => {
    expect(tree.map((n) => [n.name, n.depth])).toEqual([['Kelch13', 0], ['C580Y', 1], ['Reading', 1]])
    expect(ids(filterPapers([a, b], [{ folder: '1' }], tree))).toEqual(['a'])
    expect(ids(filterPapers([a, b], [{ folder: UNFILED }], tree))).toEqual(['b'])
    expect(ids(filterPapers([a, b], [{ folder: ALL_PAPERS, relevance: 'high' }], tree))).toEqual(['a'])
  })

  it('searches the words of the PDFs as well', () => {
    expect(filterPapers([a, b], [{ q: 'isothermal' }], tree)).toEqual([])
    expect(ids(filterPapers([a, b], [{ q: 'isothermal' }], tree, new Map([['b', 'a one-step isothermal reaction']])))).toEqual(['b'])
    expect(ids(filterPapers([a, b], [{ q: 'ariey 2014' }], tree))).toEqual(['a'])
  })

  it('sorts, and knows a paper it already has', () => {
    expect(ids(sortPapers([b, a], { column: 'author', down: false }))).toEqual(['a', 'b'])
    expect(ids(sortPapers([b, a], { column: 'added', down: true }))).toEqual(['a', 'b'])
    expect(findDuplicate({ ...newPaper(), doi: '10.1038/nature12876' }, [b, a])?.id).toBe('a')
    expect(findDuplicate({ ...newPaper(), title: 'Something else' }, [a, b])).toBeNull()
    expect(mergeMissing(b, { ...b, year: '1999', journal: 'Nature Methods' })).toMatchObject({ year: '2009', journal: 'Nature Methods' })
  })

  it('survives being saved, and names its PDF so that any disk takes it', () => {
    expect(toPaper(paperRow(a))).toEqual(a)
    expect(pdfFileName({ ...a, authors: [{ family: 'Ressurreição', given: '' }], title: 'A/B: "test"?' }, 'x1')).toMatch(/^[A-Za-z0-9._-]+x1\.pdf$/)
    expect(parseKeywords('a; b, A\nc')).toEqual(['a', 'b', 'c'])
  })

  it('shows a title without the tags a catalogue spelled out', () => {
    expect(toPaper({ ...paperRow(a), title: 'A CD4<sup>+\n</sup> response, n < 5 and p > 1' }).title).toBe('A CD4+ response, n < 5 and p > 1')
    expect(toPaper({ ...paperRow(a), title: 'A <su<sub>p>B</su</sub>p>' }).title).toBe('A B')
  })

  it('makes saved settings whole again', () => {
    expect(toPaperSettings(null)).toBe(PAPER_SETTINGS_DEFAULTS)
    const s = toPaperSettings({ columns: [{ id: 'title', shown: false }, { id: 'gone', shown: true }], labels: [{ id: 'x', name: 'X', colour: 'red' }], lookup: false, style: 'nope' })
    expect(s.columns).toHaveLength(PAPER_SETTINGS_DEFAULTS.columns.length)
    // The PDF's icon always stands in front; the rest keep the order they were given.
    expect(s.columns.slice(0, 2)).toEqual([{ id: 'file', shown: true }, { id: 'title', shown: true }])
    expect(s.labels).toEqual(PAPER_SETTINGS_DEFAULTS.labels)
    expect([s.lookup, s.style]).toEqual([false, 'apa'])
  })
})

describe('annotations', () => {
  it('makes one bar per line out of the pieces of a selection', () => {
    const lines = mergeLines([{ x: 0.1, y: 0.1, w: 0.2, h: 0.02 }, { x: 0.3, y: 0.101, w: 0.2, h: 0.018 }, { x: 0.1, y: 0.13, w: 0.1, h: 0.02 }, { x: 0.5, y: 0.5, w: 0, h: 0.02 }])
    expect(lines).toHaveLength(2)
    expect(lines[0]).toMatchObject({ x: 0.1, w: 0.4 })
  })

  it('stays on the page when moved, with the callout still pointing where it did', () => {
    const m = newMark('callout', 1, { x: 0.8, y: 0.9, w: 0.2, h: 0.05 }, { id: 'key', colour: '#ffe27a' }, { tip: { x: 0.2, y: 0.2 } })
    const moved = moveMark(m, 0.5, 0.5)
    expect([moved.x, moved.y]).toEqual([0.8, 0.95])
    expect(moved.tip).toEqual({ x: 0.2, y: 0.2 })
    expect(calloutStart(moved)).toEqual({ x: 0.9, y: 0.95 })
    expect(isEmptyMark(m)).toBe(true)
  })

  it('reads back what it saved, and nothing that is not a mark', () => {
    const rects = [{ x: 0.1, y: 0.1, w: 0.3, h: 0.02 }]
    const m = newMark('highlight', 2, around(rects), { id: 'key', colour: '#ffe27a' }, { rects, quote: 'words' })
    expect(toMarks(marksRow('p', [m]))).toEqual([m])
    expect(toMarks({ marks: [{ type: 'nonsense', id: 'x' }, { type: 'text' }] })).toEqual([])
    expect(highlightAt([m], 2, { x: 0.2, y: 0.11 })?.id).toBe(m.id)
    expect(highlightAt([m], 1, { x: 0.2, y: 0.11 })).toBeNull()
    expect(strong('#ffffff', 0.5)).toBe('#808080')
    expect(thin([{ x: 0, y: 0 }, { x: 0.0001, y: 0 }, { x: 0.1, y: 0 }])).toHaveLength(2)
  })
})

describe('finding words in a PDF', () => {
  const page = pageWords([
    { str: 'Précise synchro-', hasEOL: true },
    { str: 'nization of ', hasEOL: false },
    { str: 'cultures', hasEOL: true },
    { str: 'with ML10', hasEOL: false },
  ])
  it('finds them across pieces, lines and hyphens, without minding accents', () => {
    expect(findIn(page, 'synchronization')).toEqual([[{ item: 0, from: 8, to: 15 }, { item: 1, from: 0, to: 8 }]])
    expect(findIn(page, 'PRECISE')).toHaveLength(1)
    expect(findIn(page, 'cultures with')).toHaveLength(1)
    expect(findIn(page, 'zebra')).toEqual([])
  })
  it('quotes a selection as one would write it', () => {
    expect(asQuote('a precise synchro-\nnization of\ncultures')).toBe('a precise synchronization of cultures')
  })
})

describe('where a link in a PDF leads (V2.36.0)', () => {
  const at = (str: string, y: number, x = 0.1) => ({ str, x, y })
  const list = [at('3. Lengeler C.', 0.3), at('4. ', 0.42), at('14. Moon RW', 0.5), at('Fry AE, Griffiths A', 0.62), at('Fryer B', 0.6), at('4 parasites', 0.41)]

  it('finds the reference a number or a name means, near where the publisher aimed', () => {
    expect(citedLine('4', list, 0.25)?.y).toBe(0.42)
    expect(citedLine('[14–17]', list, 0.5)?.str).toBe('14. Moon RW')
    expect(citedLine('Fry et al., 2008', list, 0.61)?.str).toBe('Fry AE, Griffiths A')
    // Too far off to be what was meant, or a figure, which is aimed at from above.
    expect(citedLine('4', list, 0.9)).toBeNull()
    expect(citedLine('Fig. 4', list, 0.42)).toBeNull()
    expect(citedLine('', list, 0.42)).toBeNull()
  })

  it('looks for the target itself when the PDF has none', () => {
    const pages = [[at('as shown (', 0.1), at('Fig. 1A', 0.1, 0.5), at('Fig. 1A and B). Mice', 0.15), at('Fig. 1 shows', 0.2)], [at('FIG 12 Growth', 0.2), at('FIG 1 Survival', 0.7), at('4. First, wash', 0.8)], list]
    expect(citedAnywhere('Fig. 1A', pages)).toMatchObject({ page: 2, caption: true, line: { y: 0.7 } })
    expect(citedAnywhere('4', pages)).toMatchObject({ page: 3, caption: false })
    expect(citedAnywhere('Fig. 9', pages)).toBeNull()
    expect(citedAnywhere('see below', pages)).toBeNull()
  })
})

describe('a library from Zotero or EndNote', () => {
  // Written after what the two programs export; no real library has been through it yet.
  const rdf = `<?xml version="1.0"?>
<rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#" xmlns:z="http://www.zotero.org/namespaces/export#" xmlns:dcterms="http://purl.org/dc/terms/" xmlns:bib="http://purl.org/net/biblio#" xmlns:foaf="http://xmlns.com/foaf/0.1/" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:prism="http://prismstandard.org/namespaces/1.2/basic/" xmlns:link="http://purl.org/rss/1.0/modules/link/">
<bib:Article rdf:about="#item_1"><z:itemType>journalArticle</z:itemType>
<dcterms:isPartOf rdf:resource="urn:issn:0028-0836"/>
<bib:authors><rdf:Seq><rdf:li><foaf:Person><foaf:surname>Ariey</foaf:surname><foaf:givenName>Frédéric</foaf:givenName></foaf:Person></rdf:li></rdf:Seq></bib:authors>
<dcterms:isReferencedBy rdf:resource="#item_9"/><link:link rdf:resource="#item_2"/>
<dc:subject>Kelch13</dc:subject><dc:title>A molecular marker</dc:title><dc:date>2014-01</dc:date><bib:pages>50-55</bib:pages></bib:Article>
<bib:Journal rdf:about="urn:issn:0028-0836"><prism:volume>505</prism:volume><dc:title>Nature</dc:title><dc:identifier>DOI 10.1038/nature12876</dc:identifier><prism:number>7481</prism:number></bib:Journal>
<bib:Memo rdf:about="#item_9"><rdf:value>&lt;p&gt;Read &lt;b&gt;this&lt;/b&gt;&lt;/p&gt;</rdf:value></bib:Memo>
<z:Attachment rdf:about="#item_2"><z:itemType>attachment</z:itemType><rdf:resource rdf:resource="files/2/Ariey 2014.pdf"/><link:type>application/pdf</link:type></z:Attachment>
<z:Collection rdf:about="#collection_1"><dc:title>Resistance</dc:title><dcterms:hasPart rdf:resource="#collection_2"/></z:Collection>
<z:Collection rdf:about="#collection_2"><dc:title>Markers</dc:title><dcterms:hasPart rdf:resource="#item_1"/></z:Collection>
</rdf:RDF>`
  const enl = `<xml><records><record><rec-number>7</rec-number><ref-type name="Journal Article">17</ref-type><contributors><authors><author><style face="normal">Gibson, Daniel G</style></author></authors></contributors><titles><title><style>Enzymatic assembly</style></title><secondary-title>Nature Methods</secondary-title></titles><pages>343-345</pages><volume>6</volume><number>5</number><dates><year>2009</year></dates><electronic-resource-num>10.1038/nmeth.1318</electronic-resource-num><urls><pdf-urls><url>internal-pdf://0123/Gibson-2009.pdf</url></pdf-urls></urls></record></records></xml>`

  it('brings entry, journal, note, PDF and nested folders from Zotero', () => {
    const lib = readLibrary(rdf)
    expect(lib.source).toBe('zotero')
    expect(lib.papers).toHaveLength(1)
    expect(lib.papers[0]).toMatchObject({ notes: 'Read this', pdf: 'files/2/Ariey 2014.pdf', folders: ['#collection_2'] })
    expect(lib.papers[0].meta).toMatchObject({ title: 'A molecular marker', year: '2014', journal: 'Nature', volume: '505', issue: '7481', doi: '10.1038/nature12876', keywords: ['Kelch13'], authors: [{ family: 'Ariey', given: 'Frédéric' }] })
    expect(lib.folders).toEqual([{ key: '#collection_1', name: 'Resistance', parent: null }, { key: '#collection_2', name: 'Markers', parent: '#collection_1' }])
  })

  it('brings the entry and its PDF from EndNote', () => {
    const lib = readLibrary(enl)
    expect(lib.papers[0]).toMatchObject({ pdf: 'internal-pdf://0123/Gibson-2009.pdf', meta: { title: 'Enzymatic assembly', journal: 'Nature Methods', doi: '10.1038/nmeth.1318' } })
    const find = fileFinder([{ path: 'My.Data/PDF/0123/Gibson-2009.pdf' }, { path: 'Export/files/2/Ariey 2014.pdf' }])
    expect(find('internal-pdf://0123/Gibson-2009.pdf')?.path).toContain('0123')
    expect(find('files/2/Ariey%202014.pdf')?.path).toContain('Ariey')
    expect(find('files/3/Ariey 2014.pdf')).toBeNull()
  })

  it('says so when the file is something else', () => {
    expect(() => readLibrary('<html><body/></html>')).toThrow(NotALibraryError)
    expect(() => readLibrary('<xml><records>')).toThrow(NotALibraryError)
  })
})
