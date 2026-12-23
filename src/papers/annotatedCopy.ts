import { calloutStart, markTypeLabel, pale, strong, type PaperMark, type Point, type Rect } from '../domain/paperMarks'
import type { PDFDocument, PDFFont, PDFPage } from 'pdf-lib'

// A copy of the PDF with the annotations in it, as real PDF annotations:
// Preview, Acrobat and Zotero list them, and can change or remove them. The
// PDF in the folder is not touched.
//
// Each annotation brings its own drawing ("appearance"), since viewers differ
// in what they draw by themselves. The built-in PDF fonts have no Greek, so
// the drawing spells such letters out ("alpha"); the annotation's own text
// keeps them.

const SPELLED: Record<string, string> = {
  α: 'alpha', β: 'beta', γ: 'gamma', δ: 'delta', ε: 'epsilon', ζ: 'zeta', η: 'eta', θ: 'theta', ι: 'iota', κ: 'kappa', λ: 'lambda', μ: 'µ', ν: 'nu', ξ: 'xi', π: 'pi', ρ: 'rho', σ: 'sigma', ς: 'sigma', τ: 'tau', υ: 'upsilon', φ: 'phi', χ: 'chi', ψ: 'psi', ω: 'omega',
  Γ: 'Gamma', Δ: 'Delta', Θ: 'Theta', Λ: 'Lambda', Ξ: 'Xi', Π: 'Pi', Σ: 'Sigma', Φ: 'Phi', Ψ: 'Psi', Ω: 'Omega',
  '→': '->', '←': '<-', '↔': '<->', '≥': '>=', '≤': '<=', '≈': '~', '≠': '!=', '−': '-', '′': "'", '″': '"', '\u202f': ' ', '\u2009': ' ', '\t': ' ', '∞': 'infinity', '√': 'sqrt', '✓': 'v',
}

/** The words as the built-in font can write them. */
export function writable(text: string, has: (code: number) => boolean): string {
  return [...text]
    .map((c) => {
      if (c === '\n' || has(c.codePointAt(0)!)) return c
      if (SPELLED[c]) return SPELLED[c]
      const bare = c.normalize('NFKD').replace(/[\u0300-\u036f]/g, '')
      return bare && [...bare].every((b) => has(b.codePointAt(0)!)) ? bare : '?'
    })
    .join('')
}

export function wrap(text: string, width: number, measure: (s: string) => number): string[] {
  const out: string[] = []
  for (const para of text.split('\n')) {
    let line = ''
    for (const word of para.split(' ')) {
      const next = line ? `${line} ${word}` : word
      if (measure(next) <= width) {
        line = next
        continue
      }
      if (line) out.push(line)
      line = word
      // A word longer than the box, such as a link, is cut where it is full.
      while (measure(line) > width && line.length > 1) {
        let n = line.length - 1
        while (n > 1 && measure(line.slice(0, n)) > width) n--
        out.push(line.slice(0, n))
        line = line.slice(n)
      }
    }
    out.push(line)
  }
  return out
}

const SIZE = 9.5
const LEAD = 12.8
const PAD = 5
const rgb = (hex: string) => [1, 3, 5].map((i) => Math.round((parseInt(hex.slice(i, i + 2), 16) / 255) * 1000) / 1000)
const f = (n: number) => String(Math.round(n * 100) / 100)

/** Page fractions, as seen on screen, to the PDF's own coordinates: from the bottom left, before the page's turn. */
export function placer(box: { x: number; y: number; width: number; height: number }, turn: number) {
  const t = ((turn % 360) + 360) % 360
  return (p: Point): [number, number] => {
    const [u, v] = t === 90 ? [p.y, p.x] : t === 180 ? [1 - p.x, p.y] : t === 270 ? [1 - p.y, 1 - p.x] : [p.x, 1 - p.y]
    return [box.x + u * box.width, box.y + v * box.height]
  }
}

export async function annotatedCopy(pdf: ArrayBuffer | Uint8Array, marks: PaperMark[], nameOf: (m: PaperMark) => string | undefined): Promise<Uint8Array<ArrayBuffer>> {
  const { PDFDocument, StandardFonts } = await import('pdf-lib')
  let doc: PDFDocument
  try {
    doc = await PDFDocument.load(pdf, { updateMetadata: false })
  } catch (e) {
    if (/encrypt/i.test(String(e))) throw new Error('This PDF is protected against changes, so a copy with annotations cannot be made from it.')
    throw e
  }
  const font = await doc.embedFont(StandardFonts.Helvetica)
  const bold = await doc.embedFont(StandardFonts.HelveticaBold)
  const known = new Set(font.getCharacterSet())
  const pages = doc.getPages()
  for (const m of marks) {
    const page = pages[m.page - 1]
    if (page) await addMark(doc, page, m, nameOf(m), font, bold, known)
  }
  return (await doc.save()) as Uint8Array<ArrayBuffer>
}

async function addMark(doc: PDFDocument, page: PDFPage, m: PaperMark, label: string | undefined, font: PDFFont, bold: PDFFont, known: Set<number>) {
  const { PDFHexString, PDFName, PDFString } = await import('pdf-lib')
  const turn = page.getRotation().angle
  const box = page.getCropBox()
  const to = placer(box, turn)
  const sideways = ((turn % 180) + 180) % 180 === 90
  const [seenW, seenH] = sideways ? [box.height, box.width] : [box.width, box.height]
  const { context } = doc

  /** Rect and appearance from drawing commands in PDF coordinates. */
  const put = (subtype: string, corners: [number, number][], draw: string, more: Record<string, unknown>, contents: string, pad = 0) => {
    const xs = corners.map((c) => c[0])
    const ys = corners.map((c) => c[1])
    const rect = [Math.min(...xs) - pad, Math.min(...ys) - pad, Math.max(...xs) + pad, Math.max(...ys) + pad]
    const look = context.register(
      context.stream(draw, {
        Type: 'XObject',
        Subtype: 'Form',
        FormType: 1,
        BBox: rect,
        // A form with its own blending has to be a group of its own.
        Group: { S: 'Transparency', CS: 'DeviceRGB' },
        Resources: { Font: { F1: font.ref, F2: bold.ref }, ExtGState: { M: { BM: 'Multiply' } } },
      }),
    )
    const stamp = new Date(m.at)
    const annot = context.obj({
      Type: 'Annot',
      Subtype: subtype,
      Rect: rect,
      F: 4, // shown and printed
      C: rgb(m.colour),
      AP: { N: look },
      P: page.ref,
      ...(more as Record<string, never>),
    })
    annot.set(PDFName.of('NM'), PDFString.of(m.id))
    annot.set(PDFName.of('Contents'), PDFHexString.fromText(contents))
    annot.set(PDFName.of('Subj'), PDFHexString.fromText(label ?? markTypeLabel(m.type)))
    if (subtype === 'FreeText') annot.set(PDFName.of('DA'), PDFString.of(`/Helv ${SIZE} Tf 0 g`))
    annot.set(PDFName.of('M'), PDFString.fromDate(Number.isNaN(+stamp) ? new Date() : stamp))
    page.node.addAnnot(context.register(annot))
  }
  const corners = (r: Rect): [number, number][] => [to({ x: r.x, y: r.y }), to({ x: r.x + r.w, y: r.y }), to({ x: r.x, y: r.y + r.h }), to({ x: r.x + r.w, y: r.y + r.h })]
  const poly = (ps: [number, number][], how: string) => `${ps.map((p, i) => `${f(p[0])} ${f(p[1])} ${i ? 'l' : 'm'}`).join(' ')} ${how}\n`
  const outline = (r: Rect, how: string) => {
    const [a, b, c, d] = corners(r)
    return poly([a, b, d, c], how)
  }
  const colour = (hex: string, op: 'rg' | 'RG') => `${rgb(hex).join(' ')} ${op}\n`

  if (m.type === 'highlight') {
    const rects = m.rects?.length ? m.rects : [m]
    const all = rects.map(corners)
    put('Highlight', all.flat(), `/M gs\n${colour(m.colour, 'rg')}${rects.map((r) => outline(r, 'h f')).join('')}`, { QuadPoints: all.flat(2) }, m.text)
    return
  }
  if (m.type === 'draw') {
    const path = (m.path ?? []).map(to)
    if (path.length < 2) return
    put('Ink', path, `1 J 1 j 1.9 w\n${colour(strong(m.colour), 'RG')}${poly(path, 'S')}`, { InkList: [path.flat()], BS: { W: 1.9 } }, m.text, 2)
    return
  }
  if (m.type === 'box') {
    put('Square', corners(m), `1.9 w\n${colour(strong(m.colour), 'RG')}${outline(m, 'h S')}`, { BS: { W: 1.9 } }, m.text, 1)
    return
  }

  // The ones with words in them: a box that reads the right way up on screen,
  // however the page itself is turned.
  const has = (c: number) => known.has(c)
  const words = writable(m.text, has)
  const width = m.w * seenW
  const lines = wrap(words, Math.max(12, width - 2 * PAD), (s) => font.widthOfTextAtSize(s, SIZE))
  const head = m.type === 'comment' ? LEAD + 2 : 0
  const height = head + lines.length * LEAD + 2 * PAD - 2
  const at: PaperMark = { ...m, h: height / seenH }
  const [ox, oy] = to({ x: at.x, y: at.y })
  const [cos, sin] = [Math.round(Math.cos((turn * Math.PI) / 180)), Math.round(Math.sin((turn * Math.PI) / 180))]
  const say = (s: string, name: string, x: number, y: number) => {
    // x to the right and y down, in points as seen.
    const [px, py] = [ox + x * cos + y * sin, oy + x * sin - y * cos]
    return `BT /${name} ${SIZE} Tf 0 g ${cos} ${sin} ${-sin} ${cos} ${f(px)} ${f(py)} Tm ${(name === 'F2' ? bold : font).encodeText(s).toString()} Tj ET\n`
  }
  let draw = '1.1 w 0 G\n'
  const reach: [number, number][] = corners(at)
  let more: Record<string, unknown> = {}
  if (m.type === 'callout' && m.tip) {
    const from = to(calloutStart(at))
    const tip = to(m.tip)
    const a = Math.atan2(tip[1] - from[1], tip[0] - from[0])
    const barb = (d: number): [number, number] => [tip[0] - 7 * Math.cos(a + d), tip[1] - 7 * Math.sin(a + d)]
    draw += poly([from, tip], 'S') + poly([barb(0.45), tip, barb(-0.45)], 'S')
    reach.push(tip, barb(0.45), barb(-0.45))
    more = { CL: [...tip, ...from], IT: 'FreeTextCallout', LE: 'OpenArrow' }
  }
  draw += colour(m.type === 'comment' ? '#ffffff' : pale(m.colour, m.type === 'text' ? 0.55 : 0.35), 'rg') + outline(at, m.type === 'text' ? 'h f' : 'h B')
  if (head) {
    draw += colour(m.colour, 'rg') + outline({ ...at, h: head / seenH }, 'h B')
    draw += say(writable(label ?? 'Comment', has), 'F2', PAD, head - 4)
  }
  lines.forEach((l, i) => l && (draw += say(l, 'F1', PAD, head + PAD + SIZE - 1.5 + i * LEAD)))
  put('FreeText', reach, draw, { ...more }, m.text, 2)
}

