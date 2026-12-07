import { useMemo } from 'react'
import { bpLabel, type Cut } from '../domain/enzymes'
import { featureBp, isSiteKind, plasmidLength, spans, type Feature, type Plasmid } from '../domain/plasmids'

// The map. A circular plasmid is drawn as a ring with the features on it and
// the cut sites ticked outside; a linear one as a straight track with the
// same parts. Everything is plain SVG so it prints and exports, and every
// feature is a button, so the map is also how you select one to edit.
//
// Position 1 is at the top and the sequence runs clockwise, which is how
// every other map in the field is drawn.

const SIZE = 440
// Room either side for the feature names, which hang outside the ring.
const PAD = 80
const CX = SIZE / 2
const CY = SIZE / 2
const RING = 132
const RING_WIDTH = 16
const TICK_IN = RING + RING_WIDTH / 2 + 4
const TICK_OUT = TICK_IN + 10

const polar = (r: number, turn: number) => {
  const a = turn * 2 * Math.PI - Math.PI / 2
  return { x: CX + r * Math.cos(a), y: CY + r * Math.sin(a) }
}

/** An arc of the ring, as a filled band between two radii. */
function band(from: number, to: number, rIn: number, rOut: number): string {
  const sweep = to - from
  const big = sweep > 0.5 ? 1 : 0
  const a = polar(rOut, from)
  const b = polar(rOut, to)
  const c = polar(rIn, to)
  const d = polar(rIn, from)
  if (sweep <= 0) return ''
  return `M ${a.x} ${a.y} A ${rOut} ${rOut} 0 ${big} 1 ${b.x} ${b.y} L ${c.x} ${c.y} A ${rIn} ${rIn} 0 ${big} 0 ${d.x} ${d.y} Z`
}

export interface MapProps {
  plasmid: Plasmid
  features: Feature[]
  cuts?: Cut[]
  selected?: string | null
  onSelect?: (featureId: string) => void
}

export function PlasmidMap({ plasmid, features, cuts = [], selected, onSelect }: MapProps) {
  const length = plasmidLength(plasmid)
  const label = plasmid.name || 'Plasmid'

  const drawn = useMemo(() => {
    if (!length) return []
    return features.flatMap((f) =>
      spans(f, length).map((s, i) => ({
        key: `${f.id}-${i}`,
        f,
        from: (s.from - 1) / length,
        to: s.to / length,
        site: isSiteKind(f.kind) || featureBp(f, length) / length < 0.004,
      })),
    )
  }, [features, length])

  if (!length)
    return (
      <p className="hint">
        Give the plasmid a length, paste a sequence or drop in a GenBank file, and the map draws itself.
      </p>
    )

  // Past a certain number the names are a grey smear, so the ticks stay and
  // the names go: the list under the map is where you read them off.
  const nameCuts = cuts.length <= 24

  if (!plasmid.circular) return <LinearMap length={length} drawn={drawn} cuts={cuts} selected={selected} onSelect={onSelect} label={label} />

  return (
    <svg className="pmap" viewBox={`${-PAD} 0 ${SIZE + PAD * 2} ${SIZE}`} role="img" aria-label={`Map of ${label}, ${length} bases`}>
      <circle cx={CX} cy={CY} r={RING} fill="none" stroke="var(--line)" strokeWidth={RING_WIDTH} />
      {/* every 1000 bases, so a glance gives the scale */}
      {Array.from({ length: Math.min(40, Math.floor(length / 1000)) + 1 }, (_, i) => i * 1000).map((bp) => {
        const p = polar(RING - RING_WIDTH / 2 - 3, bp / length)
        const q = polar(RING - RING_WIDTH / 2 - 9, bp / length)
        return <line key={bp} x1={p.x} y1={p.y} x2={q.x} y2={q.y} stroke="var(--line)" strokeWidth={1} />
      })}
      {drawn.map((d) =>
        d.site ? (
          <g key={d.key} className={`pmap-site${selected === d.f.id ? ' on' : ''}`} onClick={() => onSelect?.(d.f.id)}>
            <line {...lineBetween(d.from, RING - RING_WIDTH / 2 - 14, RING + RING_WIDTH / 2 + 2)} stroke={d.f.colour} strokeWidth={2.5} />
            <circle cx={polar(RING - RING_WIDTH / 2 - 17, d.from).x} cy={polar(RING - RING_WIDTH / 2 - 17, d.from).y} r={4} fill={d.f.colour} />
            <title>{`${d.f.name} · ${d.f.start}`}</title>
          </g>
        ) : (
          <g key={d.key} className={`pmap-feature${selected === d.f.id ? ' on' : ''}`} onClick={() => onSelect?.(d.f.id)}>
            <path d={band(d.from, d.to, RING - RING_WIDTH / 2, RING + RING_WIDTH / 2)} fill={d.f.colour} />
            <title>{`${d.f.name} · ${d.f.start}–${d.f.end}${d.f.strand === -1 ? ' (reverse)' : ''}`}</title>
          </g>
        ),
      )}
      {labelsFor(drawn, length).map((l) => (
        <g key={l.key} className="pmap-label">
          <line x1={l.from.x} y1={l.from.y} x2={l.to.x} y2={l.to.y} stroke="var(--line)" strokeWidth={1} />
          <text x={l.text.x} y={l.text.y} textAnchor={l.anchor} dominantBaseline="middle">
            {l.name}
          </text>
        </g>
      ))}
      {cuts.map((c, i) => {
        const turn = (c.at - 0.5) / length
        const at = polar(TICK_OUT + 4, turn)
        return (
          <g key={`${c.enzyme}-${c.at}-${i}`} className="pmap-cut">
            <line {...lineBetween(turn, TICK_IN, TICK_OUT)} stroke="var(--ink)" strokeWidth={1.2} />
            {nameCuts && (
              <text x={at.x} y={at.y} textAnchor={turn < 0.5 ? 'start' : 'end'} dominantBaseline="middle" transform={`rotate(${turn * 360 - (turn < 0.5 ? 90 : 270)}, ${at.x}, ${at.y})`}>
                {c.enzyme} {c.at}
              </text>
            )}
            <title>{`${c.enzyme} cuts at ${c.at}`}</title>
          </g>
        )
      })}
      <text className="pmap-name" x={CX} y={CY - 8} textAnchor="middle">
        {label}
      </text>
      <text className="pmap-size" x={CX} y={CY + 14} textAnchor="middle">
        {length} bp · {bpLabel(length)}
      </text>
    </svg>
  )
}

const lineBetween = (turn: number, rIn: number, rOut: number) => {
  const a = polar(rIn, turn)
  const b = polar(rOut, turn)
  return { x1: a.x, y1: a.y, x2: b.x, y2: b.y }
}

type Drawn = { key: string; f: Feature; from: number; to: number; site: boolean }

/**
 * Feature names, placed outside the ring at the middle of each feature and
 * nudged apart so two neighbours do not sit on top of each other. Only the
 * largest dozen get a name; the rest are in the list beside the map.
 */
function labelsFor(drawn: Drawn[], length: number) {
  const chosen = [...drawn]
    .sort((a, b) => (b.to - b.from) - (a.to - a.from))
    .slice(0, 12)
    .map((d) => ({ d, turn: (d.from + d.to) / 2 }))
    .sort((a, b) => a.turn - b.turn)
  const used: number[] = []
  return chosen.map(({ d, turn }) => {
    let y = polar(RING + 46, turn).y
    while (used.some((u) => Math.abs(u - y) < 14)) y += 14
    used.push(y)
    const right = turn < 0.5
    const anchor: 'start' | 'end' = right ? 'start' : 'end'
    const edge = polar(RING + RING_WIDTH / 2 + 2, turn)
    const hinge = polar(RING + 40, turn)
    const x = right ? Math.max(hinge.x, CX + 60) : Math.min(hinge.x, CX - 60)
    return {
      key: d.key,
      name: `${d.f.name}${d.site ? '' : ` · ${bpLabel(Math.max(1, Math.round((d.to - d.from) * length)))}`}`,
      from: edge,
      to: { x, y },
      text: { x: x + (right ? 6 : -6), y },
      anchor,
    }
  })
}

const L_PAD = 40
const L_W = SIZE - L_PAD * 2
const L_Y = 150

function LinearMap({ length, drawn, cuts, selected, onSelect, label }: { length: number; drawn: Drawn[]; cuts: Cut[]; selected?: string | null; onSelect?: (id: string) => void; label: string }) {
  const x = (turn: number) => L_PAD + turn * L_W
  return (
    <svg className="pmap" viewBox={`0 0 ${SIZE} 260`} role="img" aria-label={`Map of ${label}, ${length} bases, linear`}>
      <rect x={L_PAD} y={L_Y - 8} width={L_W} height={16} fill="none" stroke="var(--line)" strokeWidth={2} />
      {drawn.map((d) => (
        <g key={d.key} className={`pmap-feature${selected === d.f.id ? ' on' : ''}`} onClick={() => onSelect?.(d.f.id)}>
          <rect x={x(d.from)} y={L_Y - 8} width={Math.max(2, (d.to - d.from) * L_W)} height={16} fill={d.f.colour} />
          <title>{`${d.f.name} · ${d.f.start}–${d.f.end}`}</title>
        </g>
      ))}
      {drawn.slice(0, 12).map((d, i) => (
        <text key={`t${d.key}`} className="pmap-label" x={x((d.from + d.to) / 2)} y={L_Y + 30 + (i % 3) * 14} textAnchor="middle">
          {d.f.name}
        </text>
      ))}
      {cuts.map((c, i) => (
        <g key={`${c.enzyme}-${c.at}-${i}`} className="pmap-cut">
          <line x1={x((c.at - 0.5) / length)} y1={L_Y - 14} x2={x((c.at - 0.5) / length)} y2={L_Y - 26} stroke="var(--ink)" strokeWidth={1.2} />
          {cuts.length <= 24 && (
            <text x={x((c.at - 0.5) / length)} y={L_Y - 32} textAnchor="middle">
              {c.enzyme}
            </text>
          )}
          <title>{`${c.enzyme} cuts at ${c.at}`}</title>
        </g>
      ))}
      <text className="pmap-size" x={SIZE / 2} y={L_Y + 86} textAnchor="middle">
        {label} · {length} bp, linear
      </text>
    </svg>
  )
}
