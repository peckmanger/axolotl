import { memo, useEffect, useRef, useState } from 'react'
import { strong, type PaperMark } from '../domain/paperMarks'
import type { PDFDocumentProxy } from './pdf'

// A small picture of a page, for the strip beside the reader and for the
// contact sheet. Each page is drawn once, when it first comes near the
// screen, and the picture is used in both places.

const DRAWN_AT = 170
const drawn = new WeakMap<PDFDocumentProxy, Map<number, Promise<HTMLCanvasElement>>>()

function picture(doc: PDFDocumentProxy, n: number): Promise<HTMLCanvasElement> {
  let pages = drawn.get(doc)
  if (!pages) drawn.set(doc, (pages = new Map()))
  let made = pages.get(n)
  if (!made) {
    made = (async () => {
      const page = await doc.getPage(n)
      const one = page.getViewport({ scale: 1 })
      const viewport = page.getViewport({ scale: (DRAWN_AT * Math.min(2, window.devicePixelRatio || 1)) / one.width })
      const canvas = document.createElement('canvas')
      canvas.width = Math.floor(viewport.width)
      canvas.height = Math.floor(viewport.height)
      await page.render({ canvas, viewport }).promise
      return canvas
    })()
    made.catch(() => pages.delete(n))
    pages.set(n, made)
  }
  return made
}

export const Thumb = memo(function Thumb({ doc, n, width, ratio, marks, on, onPick }: { doc: PDFDocumentProxy; n: number; width: number; ratio: number; marks: PaperMark[] | undefined; on: boolean; onPick: (n: number) => void }) {
  const button = useRef<HTMLButtonElement>(null)
  const canvas = useRef<HTMLCanvasElement>(null)
  const [near, setNear] = useState(false)
  useEffect(() => {
    if (typeof IntersectionObserver === 'undefined') return
    const io = new IntersectionObserver(([e]) => e.isIntersecting && setNear(true), { rootMargin: '400px' })
    io.observe(button.current!)
    return () => io.disconnect()
  }, [])
  useEffect(() => {
    if (!near) return
    let live = true
    void picture(doc, n).then(
      (c) => {
        const to = canvas.current
        if (!live || !to) return
        to.width = c.width
        to.height = c.height
        to.getContext('2d')?.drawImage(c, 0, 0)
      },
      () => undefined,
    )
    return () => {
      live = false
    }
  }, [near, doc, n])
  useEffect(() => {
    if (on) button.current?.scrollIntoView?.({ block: 'nearest' })
  }, [on])
  return (
    <button ref={button} className={`thumb${on ? ' on' : ''}`} aria-label={`Page ${n}${marks?.length ? `, ${marks.length} annotated` : ''}`} aria-current={on ? 'page' : undefined} onClick={() => onPick(n)}>
      <span className="thumb-page" style={{ width, height: Math.round(width * ratio) }}>
        <canvas ref={canvas} />
        {marks && (
          <svg viewBox="0 0 1 1" preserveAspectRatio="none" aria-hidden="true">
            {/* A line of text is a hair at this size, so its colour is given some height. */}
            {marks.flatMap((m) =>
              m.type === 'box' || m.type === 'draw'
                ? [<path key={m.id} d={m.type === 'box' ? `M${m.x} ${m.y}h${m.w}v${m.h}h${-m.w}z` : `M${(m.path ?? []).map((p) => `${p.x} ${p.y}`).join('L')}`} fill="none" stroke={strong(m.colour, 0.2)} strokeWidth="1.5" vectorEffect="non-scaling-stroke" />]
                : (m.rects ?? [m]).map((r, i) => <rect key={`${m.id}${i}`} x={r.x} y={r.y} width={Math.max(r.w, 0.03)} height={Math.max(r.h, 0.014)} fill={m.colour} />),
            )}
          </svg>
        )}
      </span>
      {n}
    </button>
  )
})
