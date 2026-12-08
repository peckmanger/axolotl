import { attributes, elements, featuresFromXml, isSnapGene, packets, parseSnapGene, primersFromXml, tagText, textOf, unescapeXml } from '../../src/domain/snapgene'
import { readSequenceFile } from '../../src/domain/genbank'

// Reading a SnapGene .dna file. The format is binary, so the fixture is built
// here packet by packet: that is the whole format, and a file written by
// SnapGene differs only in how many packets it carries.

const bytes = (s: string) => Uint8Array.from(s, (c) => c.charCodeAt(0))

function packet(type: number, payload: Uint8Array): Uint8Array {
  const out = new Uint8Array(5 + payload.length)
  out[0] = type
  out[1] = (payload.length >>> 24) & 0xff
  out[2] = (payload.length >>> 16) & 0xff
  out[3] = (payload.length >>> 8) & 0xff
  out[4] = payload.length & 0xff
  out.set(payload, 5)
  return out
}

const join = (...parts: Uint8Array[]) => {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0))
  let at = 0
  for (const p of parts) {
    out.set(p, at)
    at += p.length
  }
  return out
}

const SEQUENCE = 'GAATTC' + 'ACGT'.repeat(20) + 'GTAAAACGACGGCCAGT'

const FEATURES = `<Features nextValidID="2">
<Feature recentID="0" name="AmpR" type="CDS" directionality="1">
<Segment range="10-30" color="#ccffcc" type="standard"/>
<Q name="gene"><V text="bla"/></Q>
</Feature>
<Feature recentID="1" name="T7 promoter &amp; friends" type="promoter" directionality="2">
<Segment range="40-55" color="#ffff00"/>
</Feature>
</Features>`

const PRIMERS = `<Primers><Primer recentID="0" name="M13 fwd" sequence="GTAAAACGACGGCCAGT" description="the usual one"/></Primers>`
const NOTES = `<Notes><Type>Synthetic</Type><CustomMapLabel>pFixture</CustomMapLabel></Notes>`

const cookie = () => packet(0x09, join(bytes('SnapGene'), Uint8Array.from([0, 0, 0, 14, 0, 14])))

function dnaFile({ circular = true }: { circular?: boolean } = {}) {
  return join(
    cookie(),
    packet(0x00, join(Uint8Array.from([circular ? 0x01 : 0x00]), bytes(SEQUENCE))),
    packet(0x0a, bytes(FEATURES)),
    packet(0x05, bytes(PRIMERS)),
    packet(0x06, bytes(NOTES)),
  )
}

describe('the small XML reader', () => {
  it('reads attributes, entities and both kinds of element', () => {
    expect(attributes(' name="a &amp; b" range="1-9" ')).toEqual({ name: 'a & b', range: '1-9' })
    expect(unescapeXml('5&#39; &lt;tail&gt;')).toBe("5' <tail>")
    const found = elements('<A x="1"/><A x="2">inner</A>', 'A')
    expect(found).toHaveLength(2)
    expect(found[1].inner).toBe('inner')
    expect(tagText('<Notes><CustomMapLabel>pX</CustomMapLabel></Notes>', 'CustomMapLabel')).toBe('pX')
  })

  it('takes markup out whole, leaving no half-stripped tag behind', () => {
    expect(textOf('a <b>bold</b> label')).toBe('a bold label')
    // One pass of a regex over this leaves "<script" in the result.
    expect(textOf('<<b>script>alert(1)')).toBe('alert(1)')
    expect(tagText('<Notes><CustomMapLabel>p<i>X</i></CustomMapLabel></Notes>', 'CustomMapLabel')).toBe('pX')
  })
})

describe('a .dna file', () => {
  it('is recognised by its cookie, and nothing else is', () => {
    expect(isSnapGene(dnaFile())).toBe(true)
    expect(isSnapGene(bytes('LOCUS       pGlow  120 bp'))).toBe(false)
    expect(parseSnapGene(bytes('not a file at all'))).toBeNull()
  })

  it('splits into packets and stops at a length that does not fit', () => {
    expect(packets(dnaFile()).map((p) => p.type)).toEqual([0x09, 0x00, 0x0a, 0x05, 0x06])
    expect(packets(join(cookie(), packet(0x00, bytes('ACGT')).subarray(0, 6)))).toHaveLength(1)
  })

  it('gives the sequence, the shape, the name, the features and the primers', () => {
    const parsed = parseSnapGene(dnaFile())!
    expect(parsed.name).toBe('pFixture')
    expect(parsed.sequence).toBe(SEQUENCE)
    expect(parsed.length).toBe(SEQUENCE.length)
    expect(parsed.circular).toBe(true)
    expect(parsed.features).toHaveLength(2)
    // "bla" in a coding feature is a resistance marker, and the colour from
    // the segment is kept rather than the kind's own colour.
    expect(parsed.features[0]).toMatchObject({ name: 'AmpR', kind: 'resistance', start: 10, end: 30, strand: 1, colour: '#ccffcc' })
    // directionality="2" is the reverse strand, and the entity is resolved.
    expect(parsed.features[1]).toMatchObject({ name: 'T7 promoter & friends', kind: 'promoter', start: 40, end: 55, strand: -1 })
    expect(parsed.primers).toEqual([{ name: 'M13 fwd', sequence: 'GTAAAACGACGGCCAGT', note: 'the usual one' }])
  })

  it('reads a linear file as linear', () => {
    expect(parseSnapGene(dnaFile({ circular: false }))!.circular).toBe(false)
  })

  it('skips a feature with no usable range, and a primer with no sequence', () => {
    expect(featuresFromXml('<Features><Feature name="x" type="CDS"><Q name="note"><V text="y"/></Q></Feature></Features>')).toEqual([])
    expect(primersFromXml('<Primers><Primer name="x"/></Primers>')).toEqual([])
  })

  it('takes the HTML out of a name SnapGene wrote as a document', () => {
    const xml =
      '<Features><Feature name="&lt;html&gt;&lt;body&gt;promoter for bacteriophage T7 RNA polymerase&lt;/body&gt;&lt;/html&gt;" type="promoter" directionality="1"><Segment range="1-20"/></Feature></Features>'
    expect(featuresFromXml(xml)[0].name).toBe('promoter for bacteriophage T7 RNA polymerase')
  })

  it('takes a feature in several segments as the span over all of them', () => {
    const f = featuresFromXml('<Features><Feature name="split" type="CDS" directionality="1"><Segment range="900-1000"/><Segment range="1-50"/></Feature></Features>')
    expect(f[0]).toMatchObject({ start: 900, end: 50 })
  })
})

describe('reading whatever was dropped in', () => {
  it('takes a .dna file', async () => {
    const parsed = await readSequenceFile(new Blob([dnaFile()]) as Blob & { name?: string })
    expect(parsed?.name).toBe('pFixture')
    expect(parsed?.primers).toHaveLength(1)
  })

  it('takes a GenBank file, and an ApE one, which is GenBank with extra qualifiers', async () => {
    const ape = `LOCUS       pApE                    24 bp ds-DNA     circular     02-DEC-2026
FEATURES             Location/Qualifiers
     misc_feature    1..12
                     /label=left half
                     /ApEinfo_fwdcolor=#ff0000
ORIGIN
        1 gaattcacgt acgtacgtac gtac
//
`
    const parsed = await readSequenceFile(new Blob([ape]) as Blob & { name?: string })
    expect(parsed?.sequence).toBe('GAATTCACGTACGTACGTACGTAC')
    expect(parsed?.features[0]).toMatchObject({ name: 'left half', colour: '#ff0000' })
  })

  it('gives nothing back for a file that is neither', async () => {
    expect(await readSequenceFile(new Blob([bytes('just some notes')]) as Blob & { name?: string })).toBeNull()
  })
})
