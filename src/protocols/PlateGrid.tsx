import { useEffect, useRef, useState } from 'react'
import { PLATE_SHAPE, rowLetter, wellName, wellRange, type PlateModule } from '../domain/modules'

/**
 * A plate drawn as a grid. With `onPaint`, dragging across wells paints the
 * rectangle with the selected condition (or clears it, if `paint` is null).
 */
export function PlateGrid({ plate, paint, onPaint }: { plate: PlateModule; paint?: string | null; onPaint?: (wells: string[], condition: string | null) => void }) {
  const { rows, cols } = PLATE_SHAPE[plate.format]
  const colour = new Map(plate.conditions.map((c) => [c.id, c.colour]))
  const name = new Map(plate.conditions.map((c) => [c.id, c.name]))
  const [anchor, setAnchor] = useState<string | null>(null)
  const [hover, setHover] = useState<string | null>(null)
  const anchorRef = useRef<string | null>(null)
  anchorRef.current = anchor
  const hoverRef = useRef<string | null>(null)
  hoverRef.current = hover

  useEffect(() => {
    if (!anchor) return
    const up = () => {
      const a = anchorRef.current
      if (a && onPaint) onPaint(wellRange(a, hoverRef.current ?? a), paint ?? null)
      setAnchor(null)
    }
    window.addEventListener('pointerup', up)
    return () => window.removeEventListener('pointerup', up)
  }, [anchor, onPaint, paint])
  const pending = new Set(anchor ? wellRange(anchor, hover ?? anchor) : [])
  const size = plate.format === 384 ? 'xs' : plate.format === 96 ? 's' : plate.format === 24 ? 'm' : 'l'

  return (
    <div className={`plate plate-${size}`} style={{ gridTemplateColumns: `auto repeat(${cols}, 1fr)` }} role="grid" aria-label={`${plate.format}-well plate`} onPointerLeave={() => setHover(null)}>
      <span />
      {Array.from({ length: cols }, (_, c) => (
        <span key={c} className="plate-h">
          {c + 1}
        </span>
      ))}
      {Array.from({ length: rows }, (_, r) => (
        <div key={r} role="row" style={{ display: 'contents' }}>
          <span className="plate-h">{rowLetter(r)}</span>
          {Array.from({ length: cols }, (_, c) => {
            const w = wellName(r, c)
            const cond = plate.wells[w]
            return (
              <button
                key={w}
                type="button"
                role="gridcell"
                className={`well${pending.has(w) ? ' pending' : ''}`}
                style={cond ? { background: colour.get(cond) } : undefined}
                title={`${w}${cond ? ` · ${name.get(cond) ?? ''}` : ''}`}
                aria-label={`${w}${cond ? ` ${name.get(cond) ?? ''}` : ' empty'}`}
                disabled={!onPaint}
                onPointerDown={(e) => {
                  if (!onPaint) return
                  ;(e.target as HTMLElement).releasePointerCapture?.(e.pointerId)
                  setAnchor(w)
                  setHover(w)
                }}
                onPointerEnter={() => anchor && setHover(w)}
                onKeyDown={(e) => {
                  if (onPaint && (e.key === 'Enter' || e.key === ' ')) {
                    e.preventDefault()
                    onPaint([w], paint ?? null)
                  }
                }}
              />
            )
          })}
        </div>
      ))}
    </div>
  )
}
