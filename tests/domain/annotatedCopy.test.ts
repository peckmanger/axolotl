// @vitest-environment node
import { PDFArray, PDFDict, PDFDocument, PDFHexString, PDFName, degrees } from 'pdf-lib'
import { newMark, type PaperMark } from '../../src/domain/paperMarks'
import { annotatedCopy, placer, wrap, writable } from '../../src/papers/annotatedCopy'

const KEY = { id: 'key', colour: '#ffe27a' }

async function pdf(turn = 0) {
  const doc = await PDFDocument.create()
  doc.addPage([600, 800]).setRotation(degrees(turn))
  return doc.save()
}
async function annotations(bytes: Uint8Array): Promise<PDFDict[]> {
  const page = (await PDFDocument.load(bytes)).getPages()[0]
  const list = page.node.Annots() as PDFArray
  return list.asArray().map((_, i) => list.lookup(i, PDFDict))
}
const name = (d: PDFDict, k: string) => String(d.lookup(PDFName.of(k)))
const rect = (d: PDFDict) => Object.fromEntries(Object.entries((d.lookup(PDFName.of('Rect')) as PDFArray).asRectangle()).map(([k, v]) => [k, Math.round(v)]))

describe('the copy of a PDF with annotations (V2.31.0)', () => {
  it('writes each kind of mark as an annotation other viewers know', async () => {
    const box = { x: 0.1, y: 0.1, w: 0.2, h: 0.05 }
    const marks: PaperMark[] = [
      newMark('highlight', 1, box, KEY, { rects: [box], quote: 'q' }),
      newMark('callout', 1, box, KEY, { text: 'α-tubulin', tip: { x: 0.5, y: 0.5 } }),
      newMark('comment', 1, box, KEY, { text: 'Two\nlines' }),
      newMark('box', 1, box, KEY),
      newMark('draw', 1, box, KEY, { path: [{ x: 0.1, y: 0.1 }, { x: 0.3, y: 0.15 }] }),
      newMark('text', 9, box, KEY, { text: 'on a page that is not there' }),
    ]
    const found = await annotations(await annotatedCopy(await pdf(), marks, () => 'Key point'))
    expect(found.map((a) => name(a, 'Subtype'))).toEqual(['/Highlight', '/FreeText', '/FreeText', '/Square', '/Ink'])
    expect(rect(found[0])).toEqual({ x: 60, y: 680, width: 120, height: 40 })
    // The words themselves keep their Greek, whatever the drawing can show.
    expect((found[1].lookup(PDFName.of('Contents')) as PDFHexString).decodeText()).toBe('α-tubulin')
    for (const a of found) expect(a.lookup(PDFName.of('AP'))).toBeDefined()
  })

  it('puts a mark in the same place on a page that is stored on its side', async () => {
    const [a] = await annotations(await annotatedCopy(await pdf(90), [newMark('box', 1, { x: 0, y: 0, w: 0.5, h: 0.1 }, KEY)], () => undefined))
    // Seen, the page is 800 wide and 600 high; its top left corner is the stored page's bottom left.
    expect(rect(a)).toEqual({ x: -1, y: -1, width: 62, height: 402 })
    expect(placer({ x: 0, y: 0, width: 600, height: 800 }, 270)({ x: 0, y: 0 })).toEqual([600, 800])
  })

  it('writes what the built-in font has no letters for in letters it has', () => {
    const has = (c: number) => c < 0x100
    expect(writable('β ≥ 5 µM → é 漢', has)).toBe('beta >= 5 µM -> é ?')
    expect(wrap('aaa bbb cccccccc', 5, (s) => s.length)).toEqual(['aaa', 'bbb', 'ccccc', 'ccc'])
  })
})
