import { memo, useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type PointerEvent as ReactPointerEvent } from 'react'
import type { FindHit } from '../domain/paperFind'
import { around, calloutStart, highlightAt, moveMark, newMark, pale, strong, thin, type PaperMark, type PaperMarkType, type Point, type Rect } from '../domain/paperMarks'
import type { PaperLabel } from '../domain/papers'
import { pageLinks, pdfjs, type PDFDocumentProxy, type PdfLink } from './pdf'
import { ReaderIcon } from './ReaderIcon'

// One page of the PDF: its picture, the words over it so they can be
// selected, and the annotations. Everything is placed in fractions of the
// page, so zooming only changes the size of the page itself.

export interface PageProps {
  doc: PDFDocumentProxy
  n: number
  /** CSS pixels, and pixels per point of the PDF. */
  width: number
  height: number
  scale: number
  marks: PaperMark[]
  tool: PaperMarkType | null
  label: PaperLabel | null
  selected: string | null
  editing: string | null
  canWrite: boolean
  hits: FindHit[] | null
  /** Which of the hits on this page is the current one. */
  hitNow: number
  /** Links in the PDF can be clicked. */
  linked: boolean
  onLink: (l: PdfLink, words: string) => void
  onSelect: (id: string | null, edit?: boolean) => void
  onAdd: (m: PaperMark) => void
  onChange: (m: PaperMark, quiet?: boolean) => void
  onText: (id: string, text: string) => void
}

/** The biggest picture of a page that is drawn; beyond it a deep zoom is stretched rather than run out of memory. */
const MAX_PIXELS = 16_000_000
const EMPTY: PaperMark[] = []
const NO_LINKS: PdfLink[] = []

export const PageView = memo(function PageView(props: PageProps) {
  const { doc, n, width, height, scale, marks = EMPTY, tool, selected, canWrite, hits, hitNow, linked, onLink, onSelect } = props
  const page = useRef<HTMLDivElement>(null)
  const picture = useRef<HTMLCanvasElement | null>(null)
  const layer = useRef<HTMLDivElement>(null)
  const pieces = useRef<HTMLElement[]>([])
  const [worded, setWorded] = useState(false)

  // The picture. The one on show is stretched until the sharper one is done.
  useEffect(() => {
    let live = true
    let task: { cancel: () => void; promise: Promise<unknown> } | null = null
    const draw = async () => {
      const p = await doc.getPage(n)
      if (!live) return
      const dense = scale * (window.devicePixelRatio || 1)
      const full = p.getViewport({ scale: dense })
      const viewport = full.width * full.height > MAX_PIXELS ? p.getViewport({ scale: dense * Math.sqrt(MAX_PIXELS / (full.width * full.height)) }) : full
      const canvas = document.createElement('canvas')
      canvas.width = Math.floor(viewport.width)
      canvas.height = Math.floor(viewport.height)
      task = p.render({ canvas, viewport })
      await task.promise
      if (!live) return
      if (picture.current) picture.current.replaceWith(canvas)
      else page.current?.prepend(canvas)
      picture.current = canvas
    }
    const t = setTimeout(() => void draw().catch(() => undefined), picture.current ? 120 : 0)
    return () => {
      live = false
      clearTimeout(t)
      task?.cancel()
    }
  }, [doc, n, scale])

  // The words, once: their size follows the page's through CSS.
  useEffect(() => {
    let live = true
    const box = layer.current!
    void (async () => {
      const [{ TextLayer }, p] = await Promise.all([pdfjs(), doc.getPage(n)])
      const textContentSource = await p.getTextContent()
      if (!live) return
      const text = new TextLayer({ textContentSource, container: box, viewport: p.getViewport({ scale: 1 }) })
      await text.render()
      if (!live) return
      pieces.current = text.textDivs
      const end = document.createElement('div')
      end.className = 'endOfContent'
      box.append(end)
      setWorded(true)
    })().catch(() => undefined)
    return () => {
      live = false
      box.replaceChildren()
      pieces.current = []
      setWorded(false)
    }
  }, [doc, n])

  const [links, setLinks] = useState<PdfLink[]>([])
  useEffect(() => {
    let live = true
    void pageLinks(doc, n)
      .then((l) => live && setLinks(l))
      .catch(() => undefined)
    return () => {
      live = false
    }
  }, [doc, n])
  // The words stay on top, so a citation can still be selected and
  // highlighted; a plain click on it is what follows the link.
  const active = linked && !tool ? links : NO_LINKS
  const linkAt = (e: { clientX: number; clientY: number }) => {
    if (!active.length) return undefined
    const p = at(e)
    return active.find((l) => p.x >= l.x && p.x <= l.x + l.w && p.y >= l.y && p.y <= l.y + l.h)
  }
  /** The words a link stands on, letter by letter: a line of the PDF is often one piece. */
  const wordsOf = (l: PdfLink) => {
    const box = page.current!.getBoundingClientRect()
    const r = document.createRange()
    let out = ''
    for (const el of pieces.current) {
      const e = el.getBoundingClientRect()
      const mid = (e.top + e.height / 2 - box.top) / box.height
      const node = el.firstChild
      if (!node?.nodeValue || mid < l.y || mid > l.y + l.h || e.right < box.left + l.x * box.width || e.left > box.left + (l.x + l.w) * box.width) continue
      for (let i = 0; i < node.nodeValue.length; i++) {
        r.setStart(node, i)
        r.setEnd(node, i + 1)
        const c = r.getBoundingClientRect()
        const x = (c.left + c.width / 2 - box.left) / box.width
        if (x >= l.x && x <= l.x + l.w) out += node.nodeValue[i]
      }
    }
    return out
  }
  const [over, setOver] = useState<PdfLink | null>(null)

  // What was searched for, as bars over the words.
  const [found, setFound] = useState<{ rects: Rect[]; hit: number }[]>([])
  useLayoutEffect(() => {
    if (!hits?.length || !worded || !page.current) return setFound([])
    const box = page.current.getBoundingClientRect()
    setFound(
      hits.map((hit, i) => ({
        hit: i,
        rects: hit.flatMap(({ item, from, to }) => {
          const node = pieces.current[item]?.firstChild
          if (!node) return []
          const r = document.createRange()
          const end = node.nodeValue?.length ?? 0
          r.setStart(node, Math.min(from, end))
          r.setEnd(node, Math.min(to, end))
          return [...r.getClientRects()].map((c) => ({ x: (c.left - box.left) / box.width, y: (c.top - box.top) / box.height, w: c.width / box.width, h: c.height / box.height }))
        }),
      })),
    )
  }, [hits, worded])

  const at = (e: { clientX: number; clientY: number }): Point => {
    const r = page.current!.getBoundingClientRect()
    return { x: Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)), y: Math.min(1, Math.max(0, (e.clientY - r.top) / r.height)) }
  }

  return (
    <div
      ref={page}
      className={`rpage${over && active.includes(over) ? ' onlink' : ''}`}
      title={over && active.includes(over) ? ('url' in over.to ? over.to.url : 'Opens at its place, in a new tab') : undefined}
      onPointerMove={(e) => setOver((e.target as Element).closest('.rmark, .grab') ? null : (linkAt(e) ?? null))}
      onPointerLeave={() => setOver(null)}
      data-page={n}
      style={{ width, height, '--total-scale-factor': scale } as CSSProperties}
      aria-label={`Page ${n}`}
      role="group"
      onClick={(e) => {
        if (window.getSelection()?.isCollapsed === false || (e.target as Element).closest('.rmarks')) return
        const link = linkAt(e)
        if (link) return onLink(link, wordsOf(link))
        onSelect(highlightAt(marks, n, at(e))?.id ?? null)
      }}
    >
      <svg className="hl" viewBox="0 0 1 1" preserveAspectRatio="none" aria-hidden="true">
        {marks
          .filter((m) => m.type === 'highlight')
          .flatMap((m) => m.rects?.map((r, i) => <rect key={`${m.id}${i}`} className={m.id === selected ? 'on' : undefined} x={r.x} y={r.y} width={r.w} height={r.h} fill={m.colour} />))}
      </svg>
      <div className="textLayer" ref={layer} />
      {active.map((l, i) => (
        // For the eye and the keyboard; the mouse goes through it to the words.
        <button
          key={i}
          className="rlink"
          style={{ left: `${l.x * 100}%`, top: `${l.y * 100}%`, width: `${l.w * 100}%`, height: `${l.h * 100}%` }}
          aria-label={'url' in l.to ? `Web link: ${l.to.url}` : 'Link to a place in this paper'}
          onClick={(e) => {
            e.stopPropagation()
            onLink(l, wordsOf(l))
          }}
        />
      ))}
      {found.length > 0 && (
        <svg className="hits" viewBox="0 0 1 1" preserveAspectRatio="none" aria-hidden="true" style={{ zIndex: 2 }}>
          {found.flatMap((f) => f.rects.map((r, i) => <rect key={`${f.hit}-${i}`} className={f.hit === hitNow ? 'now' : undefined} x={r.x} y={r.y} width={r.w} height={r.h} />))}
        </svg>
      )}
      {canWrite && tool && tool !== 'highlight' && <Capture key={tool} {...props} tool={tool} at={at} />}
      <div className="rmarks">
        {marks.map((m) => (m.type === 'highlight' ? null : <MarkView key={m.id} m={m} at={at} {...props} />))}
      </div>
    </div>
  )
})

// ------------------------------------------------------------------ putting a mark down

function Capture({ n, width, height, tool, label, at, onAdd }: PageProps & { tool: PaperMarkType; at: (e: { clientX: number; clientY: number }) => Point }) {
  const [path, setPath] = useState<Point[] | null>(null)
  const start = path?.[0]
  const end = path?.at(-1)
  const square = start && end ? around([{ ...start, w: 0, h: 0 }, { ...end, w: 0, h: 0 }]) : null
  // A new box takes a bit over a quarter of the page.
  const w = 0.28
  const h = 0.035

  const done = () => {
    setPath(null)
    if (!path || !start || !end || !square) return
    const far = Math.hypot((end.x - start.x) * width, (end.y - start.y) * height) > 8
    switch (tool) {
      case 'text':
      case 'comment':
        return onAdd(newMark(tool, n, { ...start, w, h }, label))
      case 'callout': {
        // Pressed on what it is about, and dragged to where the box goes. A
        // plain click puts the box beside it, on the side with more room.
        const to = far ? end : { x: start.x > 0.5 ? start.x - w - 0.06 : start.x + 0.06, y: start.y - 0.07 }
        return onAdd(newMark('callout', n, { x: far && end.x < start.x ? to.x - w : to.x, y: Math.max(0, to.y - (far ? h / 2 : 0)), w, h }, label, { tip: start }))
      }
      case 'box':
        return far && onAdd(newMark('box', n, square, label))
      case 'draw': {
        const line = thin(path)
        return far && onAdd(newMark('draw', n, around(line.map((p) => ({ ...p, w: 0, h: 0 }))), label, { path: line }))
      }
    }
  }
  const colour = strong(label?.colour ?? '#ffe27a')
  return (
    <div
      className={`rcapture${tool === 'draw' || tool === 'box' ? ' top' : ''}`}
      data-testid={`capture-${n}`}
      onClick={(e) => e.stopPropagation()}
      onPointerDown={(e) => {
        if (e.button !== 0) return
        e.preventDefault()
        ;(document.activeElement as HTMLElement | null)?.blur?.()
        e.currentTarget.setPointerCapture?.(e.pointerId)
        setPath([at(e)])
      }}
      onPointerMove={(e) => {
        if (!path) return
        // The browser reports a fast stroke in bundles; all of its points count.
        const more = tool === 'draw' ? (e.nativeEvent.getCoalescedEvents?.() ?? []) : []
        setPath(tool === 'draw' ? [...path, ...(more.length ? more : [e]).map(at)] : [path[0], at(e)])
      }}
      onPointerUp={done}
      onPointerCancel={() => setPath(null)}
    >
      {path && path.length > 1 && square && (
        <svg viewBox="0 0 1 1" preserveAspectRatio="none" style={{ position: 'absolute', inset: 0, width: '100%', height: '100%' }}>
          {tool === 'draw' && <polyline points={path.map((p) => `${p.x},${p.y}`).join(' ')} fill="none" stroke={colour} strokeWidth="2.5" vectorEffect="non-scaling-stroke" />}
          {tool === 'box' && <rect x={square.x} y={square.y} width={square.w} height={square.h} fill="none" stroke={colour} strokeWidth="2.5" vectorEffect="non-scaling-stroke" />}
          {tool === 'callout' && <line x1={path[0].x} y1={path[0].y} x2={end!.x} y2={end!.y} stroke="#0b0b0b" strokeWidth="1.5" vectorEffect="non-scaling-stroke" />}
        </svg>
      )}
    </div>
  )
}

// ------------------------------------------------------------------ a mark on the page

/** The size the words of an annotation are written at, in points of the PDF. */
export const MARK_POINTS = 9.5

function MarkView({
  m: saved,
  at,
  scale,
  width,
  height,
  selected,
  editing,
  canWrite,
  onSelect,
  onChange,
  onText,
}: PageProps & { m: PaperMark; at: (e: { clientX: number; clientY: number }) => Point }) {
  // While it is dragged the change is only here; letting go makes it one step to undo.
  const [held, setHeld] = useState<PaperMark | null>(null)
  const m = held ?? saved
  const isOn = selected === m.id
  const isEdited = editing === m.id
  const box = useRef<HTMLDivElement>(null)
  const from = useRef<{ p: Point; m: PaperMark; how: 'move' | 'size' | 'tip' } | null>(null)

  const grab = (how: 'move' | 'size' | 'tip') => (e: ReactPointerEvent) => {
    if (e.button !== 0 || (e.target as Element).closest('textarea, button:not(.rmark)')) return
    e.preventDefault()
    e.stopPropagation()
    if (!isOn) onSelect(m.id)
    if (!canWrite) return
    from.current = { p: at(e), m: saved, how }
    e.currentTarget.setPointerCapture?.(e.pointerId)
  }
  const drag = (e: ReactPointerEvent) => {
    const f = from.current
    if (!f) return
    const p = at(e)
    const [dx, dy] = [p.x - f.p.x, p.y - f.p.y]
    if (!held && Math.hypot(dx * width, dy * height) < 3) return
    if (f.how === 'move') setHeld(moveMark(f.m, dx, dy))
    else if (f.how === 'tip') setHeld({ ...f.m, tip: p })
    else setHeld({ ...f.m, w: Math.min(1 - f.m.x, Math.max(0.05, f.m.w + dx)), h: f.m.type === 'box' ? Math.min(1 - f.m.y, Math.max(0.01, f.m.h + dy)) : f.m.h })
  }
  const drop = () => {
    from.current = null
    if (held) onChange(held)
    setHeld(null)
  }
  const hold = { onPointerMove: drag, onPointerUp: drop, onPointerCancel: () => ((from.current = null), setHeld(null)) }

  // The height follows the words, and is kept so that the copy with
  // annotations and the callout's line know where the box ends.
  const worded = m.type === 'text' || m.type === 'callout' || (m.type === 'comment' && !m.folded)
  useLayoutEffect(() => {
    if (!worded || held || !box.current?.offsetHeight) return
    const h = Math.round((box.current.offsetHeight / height) * 1000) / 1000
    if (Math.abs(h - saved.h) > 0.002 && canWrite) onChange({ ...saved, h }, true)
  })

  const line = strong(m.colour)
  if (m.type === 'draw' || m.type === 'box') {
    const shape = m.type === 'draw' ? { d: `M${(m.path ?? []).map((p) => `${p.x} ${p.y}`).join('L')}` } : { d: `M${m.x} ${m.y}h${m.w}v${m.h}h${-m.w}z` }
    return (
      <>
        <svg viewBox="0 0 1 1" preserveAspectRatio="none">
          {isOn && <path {...shape} fill="none" stroke="#ff5000" strokeWidth="6" opacity="0.5" vectorEffect="non-scaling-stroke" />}
          <path {...shape} fill="none" stroke={line} strokeWidth="2.5" strokeLinejoin="round" strokeLinecap="round" vectorEffect="non-scaling-stroke" />
          <path {...shape} className="grab" data-mark={m.id} vectorEffect="non-scaling-stroke" onPointerDown={grab('move')} {...hold} />
        </svg>
        {isOn && canWrite && m.type === 'box' && <span className="rhandle" style={{ left: `calc(${(m.x + m.w) * 100}% - 5px)`, top: `calc(${(m.y + m.h) * 100}% - 5px)`, right: 'auto', bottom: 'auto' }} onPointerDown={grab('size')} {...hold} />}
      </>
    )
  }

  const place = { left: `${m.x * 100}%`, top: `${m.y * 100}%` }
  if (m.type === 'comment' && m.folded)
    return (
      <button className={`rmark pin${isOn ? ' sel' : ''}`} style={{ ...place, background: m.colour }} data-mark={m.id} title={m.text} aria-label={`Comment: ${m.text}`} onPointerDown={grab('move')} {...hold} onDoubleClick={() => onChange({ ...saved, folded: undefined })}>
        <ReaderIcon name="comment" />
      </button>
    )

  const start = m.type === 'callout' && m.tip ? calloutStart(m) : null
  return (
    <>
      {start && m.tip && <Pointer from={start} to={m.tip} width={width} height={height} />}
      <div
        ref={box}
        className={`rmark ${m.type}${isOn ? ' sel' : ''}`}
        data-mark={m.id}
        style={{ ...place, width: `${m.w * 100}%`, fontSize: MARK_POINTS * scale, ...(m.type === 'comment' ? {} : { background: pale(m.colour, m.type === 'text' ? 0.55 : 0.35) }) }}
        onPointerDown={grab('move')}
        {...hold}
        onDoubleClick={() => canWrite && onSelect(m.id, true)}
      >
        {m.type === 'comment' && (
          <div className="rmark-head" style={{ background: m.colour }}>
            Comment
            {canWrite && m.text.trim() && (
              <button aria-label="Fold this comment to a pin" title="Fold to a pin" onClick={() => onChange({ ...saved, folded: true })}>
                −
              </button>
            )}
          </div>
        )}
        {isEdited && canWrite ? <Words m={m} onText={onText} onDone={() => onSelect(m.id)} /> : <div className="rmark-words">{m.text}</div>}
        {isOn && canWrite && <span className="rhandle" onPointerDown={grab('size')} {...hold} />}
      </div>
      {isOn && canWrite && m.tip && <span className="rhandle tip" style={{ left: `${m.tip.x * 100}%`, top: `${m.tip.y * 100}%` }} onPointerDown={grab('tip')} {...hold} />}
    </>
  )
}

/** The callout's line and arrowhead. Drawn in pixels, so the head keeps its shape. */
function Pointer({ from, to, width, height }: { from: Point; to: Point; width: number; height: number }) {
  const [x1, y1, x2, y2] = [from.x * width, from.y * height, to.x * width, to.y * height]
  const a = Math.atan2(y2 - y1, x2 - x1)
  const barb = (turn: number) => `${x2 - 9 * Math.cos(a + turn)},${y2 - 9 * Math.sin(a + turn)}`
  return (
    <svg viewBox={`0 0 ${width} ${height}`} aria-hidden="true">
      <path d={`M${x1},${y1}L${x2},${y2}M${barb(0.45)}L${x2},${y2}L${barb(-0.45)}`} fill="none" stroke="#0b0b0b" strokeWidth="1.75" />
    </svg>
  )
}

function Words({ m, onText, onDone }: { m: PaperMark; onText: (id: string, text: string) => void; onDone: () => void }) {
  const field = useRef<HTMLTextAreaElement>(null)
  useEffect(() => {
    const el = field.current
    el?.focus({ preventScroll: true })
    el?.setSelectionRange(el.value.length, el.value.length)
  }, [])
  // Grows with the words where the browser does not do so by itself.
  useLayoutEffect(() => {
    const el = field.current
    if (!el || CSS?.supports?.('field-sizing', 'content')) return
    el.style.height = 'auto'
    el.style.height = `${el.scrollHeight}px`
  })
  return (
    <textarea
      ref={field}
      className="keepcase"
      aria-label={`Text of this ${m.type === 'text' ? 'text field' : m.type}`}
      placeholder="Write here"
      value={m.text}
      rows={1}
      onChange={(e) => onText(m.id, e.target.value)}
      onKeyDown={(e) => {
        if (e.key !== 'Escape' && !(e.key === 'Enter' && (e.metaKey || e.ctrlKey))) return
        e.stopPropagation()
        onDone()
      }}
    />
  )
}
