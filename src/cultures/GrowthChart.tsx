import type { GrowthPoint } from '../domain/cultures'

// The growth curve, drawn as inline SVG: no chart library, and it reads the
// same in light and dark because every colour is a CSS variable.
//
// Two lines: what the smear said (solid) and the same counts with the
// splits multiplied back in (dashed), which is the one that shows whether
// the culture is actually growing. The scale is logarithmic, because growth
// is multiplicative and a straight line then means a steady rate.

const W = 640
const H = 220
const PAD = { l: 44, r: 12, t: 12, b: 26 }

const log10 = (x: number) => Math.log10(Math.max(x, 1e-4))

export function GrowthChart({ points, target }: { points: GrowthPoint[]; target?: number | null }) {
  const times = points.map((p) => Date.parse(p.at))
  const t0 = Math.min(...times)
  const t1 = Math.max(...times)
  const values = [...points.map((p) => p.parasitaemia), ...points.map((p) => p.cumulative), ...(target ? [target] : [])].filter((v) => v > 0)
  const lo = Math.floor(log10(Math.min(...values)))
  const hi = Math.ceil(log10(Math.max(...values)))
  const span = Math.max(hi - lo, 1)

  const x = (at: string) => PAD.l + (t1 === t0 ? 0 : ((Date.parse(at) - t0) / (t1 - t0)) * (W - PAD.l - PAD.r))
  const y = (v: number) => H - PAD.b - ((log10(v) - lo) / span) * (H - PAD.t - PAD.b)
  const path = (pick: (p: GrowthPoint) => number) => points.map((p, i) => `${i ? 'L' : 'M'}${x(p.at).toFixed(1)} ${y(pick(p)).toFixed(1)}`).join(' ')
  const ticks = Array.from({ length: span + 1 }, (_, i) => 10 ** (lo + i))
  const dayLabel = (at: string) => new Date(at).toLocaleDateString('en-GB', { day: '2-digit', month: 'short' })

  return (
    <figure className="growth">
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`Growth curve: ${points.length} counts from ${dayLabel(points[0].at)} to ${dayLabel(points[points.length - 1].at)}`}>
        {ticks.map((t) => (
          <g key={t}>
            <line x1={PAD.l} x2={W - PAD.r} y1={y(t)} y2={y(t)} className="growth-grid" />
            <text x={PAD.l - 6} y={y(t) + 4} className="growth-label" textAnchor="end">
              {t >= 1 ? t : t.toFixed(t >= 0.1 ? 1 : 2)}%
            </text>
          </g>
        ))}
        {target ? <line x1={PAD.l} x2={W - PAD.r} y1={y(target)} y2={y(target)} className="growth-target" /> : null}
        <path d={path((p) => p.cumulative)} className="growth-line cumulative" />
        <path d={path((p) => p.parasitaemia)} className="growth-line measured" />
        {points.map((p) => (
          <circle key={p.at} cx={x(p.at)} cy={y(p.parasitaemia)} r="3.5" className="growth-dot" />
        ))}
        <text x={PAD.l} y={H - 8} className="growth-label">
          {dayLabel(points[0].at)}
        </text>
        <text x={W - PAD.r} y={H - 8} className="growth-label" textAnchor="end">
          {dayLabel(points[points.length - 1].at)}
        </text>
      </svg>
      <figcaption>
        <span className="growth-key measured">Counted</span>
        <span className="growth-key cumulative">Undiluted (splits multiplied back in)</span>
        {target ? <span className="growth-key target">Target</span> : null}
      </figcaption>
    </figure>
  )
}
