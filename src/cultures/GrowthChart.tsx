import { useEffect, useRef, useState } from 'react'
import type { TrackPoint } from '../domain/cultures'

// The growth curve, drawn as inline SVG: no chart library, and it reads the
// same in light and dark because every colour is a CSS variable.
//
// The solid line joins the counts. A split is a grey bar where the line drops
// from where the culture had grown to down to the count the split aimed for;
// from there the dashed line is the estimate, at the rate measured between
// counts, through now and on towards the maximum. The scale is logarithmic,
// because growth is multiplicative and a straight line then means a steady
// rate.
//
// The drawing is sized from the figure's own width, so text and dots keep
// their size on a phone instead of shrinking with the picture.

const PAD = { l: 44, r: 12, t: 12, b: 26 }

const log10 = (x: number) => Math.log10(Math.max(x, 1e-4))

function useWidth<T extends HTMLElement>(fallback: number) {
  const ref = useRef<T>(null)
  const [width, setWidth] = useState(fallback)
  useEffect(() => {
    const el = ref.current
    if (!el) return
    const measure = () => el.clientWidth > 0 && setWidth(Math.round(el.clientWidth))
    measure()
    if (typeof ResizeObserver === 'undefined') return
    const ro = new ResizeObserver(measure)
    ro.observe(el)
    return () => ro.disconnect()
  }, [])
  return { ref, width }
}

export function GrowthChart({
  track,
  target,
  max,
  maxLabel = 'Maximum',
  now = new Date(),
}: {
  track: TrackPoint[]
  target?: number | null
  max?: number | null
  /** What the top line means: a culture's maximum, a mouse's endpoint. */
  maxLabel?: string
  now?: Date
}) {
  const { ref, width } = useWidth<HTMLElement>(640)
  const W = Math.max(width, 240)
  const H = W < 600 ? 240 : 220

  const times = track.map((p) => Date.parse(p.at))
  const t0 = Math.min(...times)
  const t1 = Math.max(...times)
  const values = [...track.map((p) => p.value), ...(target ? [target] : []), ...(max ? [max] : [])].filter((v) => v > 0)
  const lo = Math.floor(log10(Math.min(...values)))
  const hi = Math.ceil(log10(Math.max(...values)))
  const span = Math.max(hi - lo, 1)

  const x = (at: string | number) => PAD.l + (t1 === t0 ? 0 : (((typeof at === 'number' ? at : Date.parse(at)) - t0) / (t1 - t0)) * (W - PAD.l - PAD.r))
  const y = (v: number) => H - PAD.b - ((log10(v) - lo) / span) * (H - PAD.t - PAD.b)
  const pt = (p: TrackPoint) => `${x(p.at).toFixed(1)} ${y(p.value).toFixed(1)}`

  // Count to count is measured; anything touching an estimate is dashed.
  const measured: string[] = []
  const estimated: string[] = []
  track.forEach((p, i) => {
    if (!i) return
    const a = track[i - 1]
    ;(a.kind === 'count' && p.kind === 'count' ? measured : estimated).push(`M${pt(a)} L${pt(p)}`)
  })
  const splits = track.filter((p) => p.kind === 'split-to')
  const ticks = Array.from({ length: span + 1 }, (_, i) => 10 ** (lo + i))
  const dayLabel = (at: string | number) => new Date(at).toLocaleDateString('en-GB', { day: '2-digit', month: 'short' })
  const nowX = now.getTime() >= t0 && now.getTime() <= t1 ? x(now.getTime()) : null
  const counts = track.filter((p) => p.kind === 'count')
  const inner = H - PAD.t - PAD.b

  return (
    <figure className="growth" ref={ref}>
      <svg
        viewBox={`0 0 ${W} ${H}`}
        width={W}
        height={H}
        role="img"
        aria-label={`Growth curve: ${counts.length} counts and ${splits.length} splits from ${dayLabel(t0)} to ${dayLabel(t1)}`}
      >
        {ticks.map((t) => (
          <g key={t}>
            <line x1={PAD.l} x2={W - PAD.r} y1={y(t)} y2={y(t)} className="growth-grid" />
            <text x={PAD.l - 6} y={y(t) + 4} className="growth-label" textAnchor="end">
              {t >= 1 ? t : t.toFixed(t >= 0.1 ? 1 : t >= 0.01 ? 2 : 3)}%
            </text>
          </g>
        ))}
        {splits.map((p) => (
          <rect key={`bar-${p.at}`} x={x(p.at) - 4} y={PAD.t} width={8} height={inner} className={`growth-split${p.weekend ? ' weekend' : ''}`}>
            <title>{`${p.weekend ? 'Weekend split' : 'Split'} ${new Date(p.at).toLocaleString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}, down to ${p.value < 0.1 ? p.value.toFixed(3) : p.value.toFixed(2)} %`}</title>
          </rect>
        ))}
        {nowX !== null && <line x1={nowX} x2={nowX} y1={PAD.t} y2={H - PAD.b} className="growth-now" />}
        {target ? <line x1={PAD.l} x2={W - PAD.r} y1={y(target)} y2={y(target)} className="growth-target" /> : null}
        {max ? <line x1={PAD.l} x2={W - PAD.r} y1={y(max)} y2={y(max)} className="growth-max" /> : null}
        <path d={estimated.join(' ')} className="growth-line estimated" />
        <path d={measured.join(' ')} className="growth-line measured" />
        {track.map((p) =>
          p.kind === 'count' ? (
            <circle key={`c-${p.at}`} cx={x(p.at)} cy={y(p.value)} r="3.5" className="growth-dot" />
          ) : p.kind === 'split-to' || p.kind === 'now' ? (
            <circle key={`${p.kind}-${p.at}`} cx={x(p.at)} cy={y(p.value)} r="3.5" className="growth-dot estimated" />
          ) : null,
        )}
        <text x={PAD.l} y={H - 8} className="growth-label">
          {dayLabel(t0)}
        </text>
        {nowX !== null && nowX > PAD.l + 50 && nowX < W - PAD.r - 50 && (
          <text x={nowX} y={H - 8} className="growth-label" textAnchor="middle">
            now
          </text>
        )}
        <text x={W - PAD.r} y={H - 8} className="growth-label" textAnchor="end">
          {dayLabel(t1)}
        </text>
      </svg>
      <figcaption>
        <span className="growth-key measured">Counted</span>
        <span className="growth-key estimated">Estimated</span>
        {splits.length > 0 && <span className="growth-key split">Split</span>}
        {target ? <span className="growth-key target">Target</span> : null}
        {max ? <span className="growth-key max">{maxLabel}</span> : null}
      </figcaption>
    </figure>
  )
}
