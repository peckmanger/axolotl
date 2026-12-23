import { asQuote } from '../domain/paperFind'
import { mergeLines, type Rect } from '../domain/paperMarks'

// From the browser's selection to highlights. The words of a page are
// see-through text laid over its picture; what is selected there is turned
// into bars on the page, one set per page.

export interface PageSelection {
  page: number
  rects: Rect[]
  quote: string
}

const pageOf = (n: Node) => (n instanceof Element ? n : n.parentElement)?.closest<HTMLElement>('[data-page]') ?? null

export function readSelection(root: HTMLElement): PageSelection[] {
  const sel = window.getSelection()
  if (!sel || sel.isCollapsed || !sel.rangeCount) return []
  const range = sel.getRangeAt(0)
  if (!root.contains(range.commonAncestorContainer)) return []
  const out: PageSelection[] = []
  for (const layer of root.querySelectorAll<HTMLElement>('.textLayer')) {
    if (!range.intersectsNode(layer)) continue
    const page = pageOf(layer)
    if (!page) continue
    const box = page.getBoundingClientRect()
    const rects: Rect[] = []
    let words = ''
    const walk = document.createTreeWalker(layer, NodeFilter.SHOW_ALL)
    for (let n = walk.nextNode(); n; n = walk.nextNode()) {
      if (!range.intersectsNode(n)) continue
      if (n.nodeName === 'BR') words += '\n'
      if (n.nodeType !== Node.TEXT_NODE || !n.nodeValue) continue
      const from = n === range.startContainer ? range.startOffset : 0
      const to = n === range.endContainer ? range.endOffset : n.nodeValue.length
      if (to <= from) continue
      words += n.nodeValue.slice(from, to)
      if (!n.nodeValue.slice(from, to).trim()) continue
      const part = document.createRange()
      part.setStart(n, from)
      part.setEnd(n, to)
      for (const r of part.getClientRects()) rects.push({ x: (r.left - box.left) / box.width, y: (r.top - box.top) / box.height, w: r.width / box.width, h: r.height / box.height })
    }
    const quote = asQuote(words)
    const lines = mergeLines(rects)
    if (quote && lines.length) out.push({ page: Number(page.dataset.page), rects: lines, quote })
  }
  return out
}

/**
 * Keeps a selection from jumping to the end of the page when the pointer
 * passes over the white between two lines, where there is no text to be on.
 * A block that cannot be selected is put right after the words being dragged
 * over, the way pdf.js's own viewer does it.
 */
export function steadySelection(root: HTMLElement): () => void {
  let down = false
  let before: Range | null = null
  const layers = () => root.querySelectorAll<HTMLElement>('.textLayer')
  const rest = () => {
    before = null
    for (const l of layers()) {
      const end = l.querySelector<HTMLElement>('.endOfContent')
      if (end) {
        l.append(end)
        end.style.width = ''
        end.style.height = ''
      }
      l.classList.remove('selecting')
    }
  }
  const press = (e: PointerEvent) => {
    down = true
    ;(e.target as Element).closest?.('.textLayer')?.classList.add('selecting')
  }
  const release = () => {
    down = false
    rest()
  }
  const change = () => {
    const sel = window.getSelection()
    if (!down || !sel?.rangeCount) return
    const range = sel.getRangeAt(0)
    if (!root.contains(range.commonAncestorContainer)) return
    for (const l of layers()) l.classList.toggle('selecting', range.intersectsNode(l))
    const fromStart = before && (range.compareBoundaryPoints(Range.END_TO_END, before) === 0 || range.compareBoundaryPoints(Range.START_TO_END, before) === 0)
    let anchor: Node | null = fromStart ? range.startContainer : range.endContainer
    if (anchor.nodeType === Node.TEXT_NODE) anchor = anchor.parentNode
    const layer = (anchor as Element | null)?.closest?.<HTMLElement>('.textLayer')
    const end = layer?.querySelector<HTMLElement>('.endOfContent')
    if (layer && end && anchor && anchor !== layer && anchor !== end) {
      end.style.width = `${layer.offsetWidth}px`
      end.style.height = `${layer.offsetHeight}px`
      anchor.parentElement?.insertBefore(end, fromStart ? anchor : anchor.nextSibling)
    }
    before = range.cloneRange()
  }
  root.addEventListener('pointerdown', press)
  window.addEventListener('pointerup', release)
  window.addEventListener('blur', release)
  document.addEventListener('selectionchange', change)
  return () => {
    root.removeEventListener('pointerdown', press)
    window.removeEventListener('pointerup', release)
    window.removeEventListener('blur', release)
    document.removeEventListener('selectionchange', change)
  }
}
