import { plainText, textOf, unescapeXml } from '../../src/domain/markup'

// SnapGene writes a feature's name as a whole HTML document, so names arrive
// wrapped in markup. It is taken out by scanning, not by one pass of a regex,
// which is what leaves `<script` behind on nested tags.

describe('taking markup out of text from a file', () => {
  it('turns entities back into their characters', () => {
    expect(unescapeXml('a &amp; b &lt;c&gt; &quot;d&quot; &apos;e&apos;')).toBe(`a & b <c> "d" 'e'`)
    expect(unescapeXml('&#x41;&#66;')).toBe('AB')
    expect(unescapeXml('&notanentity; stays')).toBe('&notanentity; stays')
  })

  it('leaves nothing of a nested tag behind', () => {
    expect(textOf('<<b>script>alert(1)<</b>script>')).toBe('alert(1)')
    expect(textOf('<html><body>T7 promoter</body></html>')).toBe('T7 promoter')
    expect(textOf('plain')).toBe('plain')
  })

  it('reads a SnapGene name as the words inside it', () => {
    expect(plainText('<html><body>promoter for bacteriophage T7 RNA polymerase</body></html>')).toBe('promoter for bacteriophage T7 RNA polymerase')
    expect(plainText('&lt;html&gt;&lt;body&gt;mCherry&lt;/body&gt;&lt;/html&gt;', true)).toBe('mCherry')
  })

  it('squeezes the whitespace a document leaves behind', () => {
    expect(plainText('<html>\n  <body>\n    lac operator\n  </body>\n</html>')).toBe('lac operator')
  })
})
