// Annotations on a PDF (V2.31.0). They are kept beside the file, never in it,
// so the PDF stays as the journal made it and a wrong note can be fixed later.
//
// Every position is a fraction of the page's width and height, so a mark sits
// where it belongs at any zoom.

export const MARK_TYPES = [
  { id: 'highlight', label: 'Highlight', hint: 'Drag over words to highlight them' },
  { id: 'text', label: 'Text', hint: 'Click where the text should go' },
  { id: 'callout', label: 'Callout', hint: 'Press on what it is about and drag to where the box should be' },
  { id: 'comment', label: 'Comment', hint: 'Click where the comment should float' },
  { id: 'box', label: 'Box', hint: 'Drag a box around a figure or a paragraph' },
  { id: 'draw', label: 'Draw', hint: 'Draw freely' },
] as const
export type PaperMarkType = (typeof MARK_TYPES)[number]['id']
export const markTypeLabel = (t: PaperMarkType) => MARK_TYPES.find((m) => m.id === t)!.label

export interface Rect {
  x: number
  y: number
  w: number
  h: number
}
export interface Point {
  x: number
  y: number
}

export interface PaperMark {
  id: string
  type: PaperMarkType
  /** 1 is the first page. */
  page: number
  /** Where it is: the box itself, or what encloses the lines of a highlight or a drawing. */
  x: number
  y: number
  w: number
  h: number
  /** The lines of a highlight. */
  rects?: Rect[]
  /** Where a callout points. */
  tip?: Point
  /** A drawing. */
  path?: Point[]
  /** The label it carries (Settings → Papers), and the colour it had then, for when the label is gone. */
  label: string | null
  colour: string
  /** The words that were highlighted. */
  quote?: string
  /** What you wrote. */
  text: string
  /** A comment folded down to its pin. */
  folded?: boolean
  at: string
}

const num = (v: unknown, or = 0) => (Number.isFinite(Number(v)) ? Number(v) : or)
const frac = (v: unknown) => Math.min(1, Math.max(0, num(v)))
const round = (n: number) => Math.round(n * 100000) / 100000

const toRect = (r: Partial<Rect>): Rect => ({ x: frac(r?.x), y: frac(r?.y), w: frac(r?.w), h: frac(r?.h) })
const toPoint = (p: Partial<Point>): Point => ({ x: frac(p?.x), y: frac(p?.y) })

export function toMark(d: Record<string, unknown>): PaperMark | null {
  const type = MARK_TYPES.find((t) => t.id === d.type)?.id
  if (!type || typeof d.id !== 'string') return null
  return {
    id: d.id,
    type,
    page: Math.max(1, Math.round(num(d.page, 1))),
    ...toRect(d as Partial<Rect>),
    ...(Array.isArray(d.rects) ? { rects: (d.rects as Partial<Rect>[]).map(toRect) } : {}),
    ...(d.tip ? { tip: toPoint(d.tip as Partial<Point>) } : {}),
    ...(Array.isArray(d.path) ? { path: (d.path as Partial<Point>[]).map(toPoint) } : {}),
    label: typeof d.label === 'string' ? d.label : null,
    colour: /^#[0-9a-f]{6}$/i.test(String(d.colour)) ? String(d.colour) : '#ffe27a',
    ...(d.quote ? { quote: String(d.quote) } : {}),
    text: d.text == null ? '' : String(d.text),
    ...(d.folded ? { folded: true } : {}),
    at: d.at ? String(d.at) : new Date(0).toISOString(),
  }
}

/** All the annotations on one paper: one record, with the paper's own id. */
export const toMarks = (d: Record<string, unknown> | null | undefined): PaperMark[] =>
  Array.isArray(d?.marks) ? (d.marks as Record<string, unknown>[]).map(toMark).filter((m): m is PaperMark => !!m) : []

export const marksRow = (paperId: string, marks: PaperMark[]): Record<string, unknown> & { id: string } => ({ id: paperId, marks, deleted_at: null })

/** What encloses all of these. */
export function around(rects: Rect[]): Rect {
  const x = Math.min(...rects.map((r) => r.x))
  const y = Math.min(...rects.map((r) => r.y))
  return { x: round(x), y: round(y), w: round(Math.max(...rects.map((r) => r.x + r.w)) - x), h: round(Math.max(...rects.map((r) => r.y + r.h)) - y) }
}

/**
 * The pieces a selection comes back in, as one bar per line: a PDF puts every
 * change of font, and often every word, in a piece of its own, and drawn one
 * over the other they show as darker stripes.
 */
export function mergeLines(rects: Rect[]): Rect[] {
  const lines: Rect[] = []
  for (const r of rects.filter((r) => r.w > 0.0005 && r.h > 0.0005)) {
    const line = lines.find((l) => {
      const overlap = Math.min(l.y + l.h, r.y + r.h) - Math.max(l.y, r.y)
      const gap = Math.max(l.x, r.x) - Math.min(l.x + l.w, r.x + r.w)
      return overlap > Math.min(l.h, r.h) * 0.5 && gap < 0.03
    })
    if (line) Object.assign(line, around([line, r]))
    else lines.push({ ...r })
  }
  return lines.map((l) => around([l]))
}

/** The highlight under a point, the newest first, or null. */
export function highlightAt(marks: PaperMark[], page: number, p: Point): PaperMark | null {
  return marks.slice().reverse().find((m) => m.type === 'highlight' && m.page === page && m.rects?.some((r) => p.x >= r.x && p.x <= r.x + r.w && p.y >= r.y && p.y <= r.y + r.h)) ?? null
}

/** Moves a mark, keeping it on the page. A callout's pointer stays on what it points at. */
export function moveMark(m: PaperMark, dx: number, dy: number): PaperMark {
  const x = Math.min(Math.max(0, m.x + dx), Math.max(0, 1 - m.w))
  const y = Math.min(Math.max(0, m.y + dy), Math.max(0, 1 - m.h))
  const [mx, my] = [x - m.x, y - m.y]
  return { ...m, x: round(x), y: round(y), ...(m.path ? { path: m.path.map((p) => ({ x: round(p.x + mx), y: round(p.y + my) })) } : {}) }
}

/** In the order you meet them while reading. */
export const readingOrder = (marks: PaperMark[]) => marks.slice().sort((a, b) => a.page - b.page || a.y - b.y || a.x - b.x)

export function countText(marks: PaperMark[]): string {
  return marks.length === 0 ? 'No annotations' : marks.length === 1 ? '1 annotation' : `${marks.length} annotations`
}

/** A drawing with the points that add nothing left out. */
export function thin(path: Point[], step = 0.0025): Point[] {
  const out: Point[] = []
  for (const p of path) {
    const last = out.at(-1)
    if (!last || Math.hypot(p.x - last.x, p.y - last.y) >= step) out.push({ x: round(p.x), y: round(p.y) })
  }
  const end = path.at(-1)
  if (end && out.length === 1) out.push({ x: round(end.x), y: round(end.y) })
  return out
}

/** A colour dark enough for a line on white paper: the label's own, with a good part of black. */
export function strong(colour: string, black = 0.42): string {
  const n = parseInt(colour.slice(1), 16)
  return `#${[n >> 16, (n >> 8) & 255, n & 255].map((c) => Math.round(c * (1 - black)).toString(16).padStart(2, '0')).join('')}`
}

/** The label's colour thinned with white, for the ground under words. */
export function pale(colour: string, white = 0.5): string {
  const n = parseInt(colour.slice(1), 16)
  return `#${[n >> 16, (n >> 8) & 255, n & 255].map((c) => Math.round(c + (255 - c) * white).toString(16).padStart(2, '0')).join('')}`
}

/** A new mark of a type at a place, with the usual size of its box. */
export function newMark(type: PaperMarkType, page: number, at: Rect, label: { id: string; colour: string } | null, extra: Partial<PaperMark> = {}): PaperMark {
  const m: PaperMark = {
    id: crypto.randomUUID(),
    type,
    page,
    x: round(at.x),
    y: round(at.y),
    w: round(at.w),
    h: round(at.h),
    label: label?.id ?? null,
    colour: label?.colour ?? '#ffe27a',
    text: '',
    at: new Date().toISOString(),
    ...extra,
  }
  return moveMark(m, 0, 0)
}

/** Kept only for what was written in it, so without words there is nothing to keep. */
export const isEmptyMark = (m: PaperMark) => ['text', 'callout', 'comment'].includes(m.type) && !m.text.trim()

/** Where a callout's line leaves its box: the middle of the side nearest to what it points at. */
export function calloutStart(m: PaperMark): Point {
  const tip = m.tip ?? { x: m.x, y: m.y }
  const c = { x: m.x + m.w / 2, y: m.y + m.h / 2 }
  const dx = (tip.x - c.x) / (m.w || 1)
  const dy = (tip.y - c.y) / (m.h || 1)
  return Math.abs(dx) >= Math.abs(dy) ? { x: dx > 0 ? m.x + m.w : m.x, y: c.y } : { x: c.x, y: dy > 0 ? m.y + m.h : m.y }
}
