import { Component, Fragment, useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import { bpLabel, type Cut } from '../domain/enzymes'
import { featureBp, isSiteKind, plasmidLength, spans, type Feature, type Plasmid } from '../domain/plasmids'
import type { PrimerBar } from './SequenceView'

// The map, and it is the map you work in rather than a picture beside the
// page: it fills the width, it zooms with the wheel or a pinch on the
// trackpad, and dragging pans a linear plasmid or turns a circular one. Zoom
// in far enough and the bases themselves appear on the track, which is the
// one thing a map and a sequence view should agree about.
//
// Everything is plain SVG, so it still prints and exports. Position 1 is at
// the top of a circular map and the sequence runs clockwise, which is how
// every other map in the field is drawn.

const W = 1000
const H = 440
const R0 = 150
const RING_WIDTH = 22
const LINEAR_Y = 150
const LINEAR_H = 260
const PAD = 60
const RING_TOP = H / 2 - R0
/**
 * How tall the drawing needs to be. Zoomed out it is the whole circle; zoomed
 * in, the arc flattens and the empty middle of the plasmid would be all that
 * is left under it, so the box is cropped to the arc and the room its labels
 * need.
 */
function circularHeight(R: number) {
  const dip = W / 2 >= R ? 2 * R : R - Math.sqrt(R * R - (W / 2) * (W / 2))
  return Math.min(H, Math.max(220, RING_TOP + dip + 120))
}
/** A base needs about this many pixels before its letter is worth drawing. */
const BASE_PX = 7.5
/** Never draw more letters than this, however far in the zoom goes. */
const MAX_LETTERS = 600
const MIN_WINDOW = 30

export interface MapProps {
  plasmid: Plasmid
  features: Feature[]
  cuts?: Cut[]
  primers?: PrimerBar[]
  selected?: string | null
  onSelect?: (featureId: string) => void
  /** Told the base the map was last centred on, so a caller can follow it. */
  onCentre?: (base: number) => void
}

interface View {
  /** 1 shows the whole plasmid; 10 shows a tenth of it. */
  zoom: number
  /** The base in the middle of the view (at the top, on a circular map). */
  centre: number
}

const clamp = (n: number, low: number, high: number) => Math.min(high, Math.max(low, n))

/**
 * The map, with a guard round it: if drawing ever fails, the page stays up
 * and says so, with a button that draws the map again from the whole-plasmid
 * view, instead of the editor going blank and taking your work with it.
 */
export function PlasmidMap(props: MapProps) {
  return (
    <MapGuard>
      <MapDrawing {...props} />
    </MapGuard>
  )
}

class MapGuard extends Component<{ children: ReactNode }, { failed: boolean; round: number }> {
  state = { failed: false, round: 0 }
  static getDerivedStateFromError() {
    return { failed: true }
  }
  componentDidCatch(error: unknown) {
    console.error('Plasmid map failed to draw', error)
  }
  render() {
    if (this.state.failed)
      return (
        <div className="pmap-box pmap-failed" role="alert">
          <p>The map could not be drawn at this position. Nothing in the plasmid was changed.</p>
          <button type="button" className="btn" onClick={() => this.setState((s) => ({ failed: false, round: s.round + 1 }))}>
            Draw it again
          </button>
        </div>
      )
    return <Fragment key={this.state.round}>{this.props.children}</Fragment>
  }
}

function MapDrawing({ plasmid, features, cuts = [], primers = [], selected, onSelect, onCentre }: MapProps) {
  const length = plasmidLength(plasmid)
  const label = plasmid.name || 'Plasmid'
  const circular = plasmid.circular
  const svg = useRef<SVGSVGElement>(null)
  const [view, setView] = useState<View>({ zoom: 1, centre: Math.max(1, Math.round(length / 2)) })
  const drag = useRef<{ x: number; centre: number; moved?: boolean } | null>(null)
  /** Set when a drag has just ended, so the click that follows it does not select a feature. */
  const dragged = useRef(false)

  const maxZoom = Math.max(1, length / MIN_WINDOW)
  const zoom = clamp(view.zoom, 1, maxZoom)
  // How many bases are across the view, and how wide one of them is.
  const span = Math.max(MIN_WINDOW, length / zoom)
  const usable = W - PAD * 2
  const pxPerBase = circular ? (2 * Math.PI * R0 * zoom) / Math.max(1, length) : usable / span
  const centre = circular
    ? ((view.centre - 1) % Math.max(1, length) + Math.max(1, length)) % Math.max(1, length) + 1
    : clamp(view.centre, zoom > 1 ? span / 2 : length / 2, zoom > 1 ? length - span / 2 : length / 2)
  const showBases = !!plasmid.sequence && pxPerBase >= BASE_PX

  // The wheel is listened to by hand: React's onWheel is passive, and a
  // passive listener may not stop the page scrolling under the map.
  useEffect(() => {
    const el = svg.current
    if (!el || !length) return
    const onWheel = (e: WheelEvent) => {
      e.preventDefault()
      const box = el.getBoundingClientRect()
      const scale = W / box.width
      const x = (e.clientX - box.left) * scale
      // A trackpad pinch arrives as ctrl+wheel; a wheel is the same gesture,
      // slower. Either way one notch is a step of about 20 %.
      const step = Math.exp(-(e.deltaY * (e.ctrlKey ? 0.02 : 0.004)))
      if (!Number.isFinite(e.deltaY) || !box.width) return
      setView((v) => {
        const was = clamp(v.zoom, 1, maxZoom)
        const next = clamp(was * step, 1, maxZoom)
        if (next === was) return v
        // Keep the base under the pointer under the pointer.
        const perBase = circular ? (2 * Math.PI * R0 * was) / Math.max(1, length) : (usable / Math.max(MIN_WINDOW, length / was))
        const under = v.centre + (x - W / 2) / perBase
        const perBaseNext = circular ? (2 * Math.PI * R0 * next) / Math.max(1, length) : usable / Math.max(MIN_WINDOW, length / next)
        const centre = under - (x - W / 2) / perBaseNext
        return Number.isFinite(centre) ? { zoom: next, centre } : { ...v, zoom: next }
      })
    }
    el.addEventListener('wheel', onWheel, { passive: false })
    return () => el.removeEventListener('wheel', onWheel)
  }, [length, maxZoom, circular, usable])

  useEffect(() => {
    if (onCentre) onCentre(Math.round(centre))
  }, [centre, onCentre])

  const move = useCallback(
    (clientX: number) => {
      const el = svg.current
      if (!el || !drag.current) return
      const box = el.getBoundingClientRect()
      const scale = W / box.width
      const moved = (clientX - drag.current.x) * scale
      if (Math.abs(moved) > 4) drag.current.moved = true
      // Work the new centre out now, while the drag is still known. An updater
      // that read drag.current later could run after the pointer was let go,
      // find it empty and take the whole page down (V2.0.1).
      const next = drag.current.centre - moved / pxPerBase
      if (!Number.isFinite(next)) return
      setView((v) => ({ ...v, centre: next }))
    },
    [pxPerBase],
  )

  useEffect(() => {
    const up = () => {
      dragged.current = !!drag.current?.moved
      drag.current = null
    }
    const onMove = (e: PointerEvent) => drag.current && move(e.clientX)
    window.addEventListener('pointerup', up)
    window.addEventListener('pointermove', onMove)
    return () => {
      window.removeEventListener('pointerup', up)
      window.removeEventListener('pointermove', onMove)
    }
  }, [move])

  const reset = () => setView({ zoom: 1, centre: Math.max(1, Math.round(length / 2)) })
  const step = (by: number) =>
    setView((v) => ({ zoom: clamp(clamp(v.zoom, 1, maxZoom) * by, 1, maxZoom), centre: v.centre }))

  if (!length)
    return <p className="hint">Give the plasmid a length, paste a sequence or import a SnapGene or GenBank file, and the map draws itself.</p>

  // What is on screen, in bases. A circular map shows the arc near the top.
  const half = circular ? W / 2 / Math.max(0.0001, pxPerBase) : span / 2
  const from = centre - half
  const to = centre + half
  const inView = (a: number, b: number) => b >= from - 1 && a <= to + 1

  const drawn = features.flatMap((f) =>
    spans(f, length).flatMap((s) => {
      // A span is drawn where it is, and also one turn either side, so a
      // feature over the origin still appears when the view wraps.
      const copies = circular ? [-length, 0, length] : [0]
      return copies
        .map((shift) => ({ from: s.from + shift, to: s.to + shift }))
        .filter((s2) => inView(s2.from, s2.to))
        .map((s2, i) => ({ key: `${f.id}-${s2.from}-${i}`, f, from: s2.from, to: s2.to, site: isSiteKind(f.kind) || featureBp(f, length) / length < 0.004 }))
    }),
  )
  // A turn either side, as above. On a circular map a copy a whole turn away
  // lands at the same angle, so only the one nearest the middle is kept;
  // otherwise the tick and its name would be drawn twice over themselves.
  const nearest = <T,>(items: T[], key: (t: T) => string, at: (t: T) => number) => {
    const once = new Map<string, T>()
    for (const t of items) {
      const kept = once.get(key(t))
      if (!kept || Math.abs(at(t) - centre) < Math.abs(at(kept) - centre)) once.set(key(t), t)
    }
    return [...once.values()]
  }
  const shownCuts = nearest(
    (circular ? cuts.flatMap((c) => [-length, 0, length].map((shift) => ({ ...c, at: c.at + shift }))) : cuts).filter((c) => inView(c.at, c.at)),
    (c) => `${c.enzyme}-${c.strand ?? ''}-${(((c.at - 1) % length) + length) % length}`,
    (c) => c.at,
  )
  const shownPrimers = nearest(
    (circular ? primers.flatMap((p) => [-length, 0, length].map((shift) => ({ ...p, at: p.at + shift }))) : primers).filter((p) => inView(p.at, p.at + p.length - 1)),
    (p) => `${p.id}-${(((p.at - 1) % length) + length) % length}`,
    (p) => p.at,
  )
  const letters = showBases && plasmid.sequence ? baseLetters(plasmid.sequence, Math.floor(from), Math.ceil(to), length) : []

  const common = {
    drawn,
    cuts: shownCuts,
    primers: shownPrimers,
    letters,
    length,
    centre,
    pxPerBase,
    selected,
    onSelect: onSelect
      ? (id: string) => {
          // The end of a drag is not a click on whatever it ended over.
          if (dragged.current) {
            dragged.current = false
            return
          }
          onSelect(id)
        }
      : undefined,
    label,
    showBases,
    onPointerDown: (e: React.PointerEvent) => {
      if (e.button !== 0) return
      // No text selection, no native image drag: the gesture belongs to the map.
      e.preventDefault()
      dragged.current = false
      drag.current = { x: e.clientX, centre: Number.isFinite(view.centre) ? view.centre : centre }
    },
  }

  return (
    <div className="pmap-box">
      <svg
        ref={svg}
        className={`pmap${zoom > 1 ? ' zoomed' : ''}`}
        viewBox={`0 0 ${W} ${circular ? circularHeight((pxPerBase * length) / (2 * Math.PI)) : LINEAR_H}`}
        role="img"
        aria-label={`Map of ${label}, ${length} bases${circular ? '' : ', linear'}${zoom > 1 ? `, zoomed to bases ${Math.round(from)} to ${Math.round(to)}` : ''}`}
      >
        {circular ? <Circular {...common} /> : <Linear {...common} />}
      </svg>
      <div className="pmap-tools">
        <button className="iconbtn" aria-label="Zoom out" title="Zoom out" onClick={() => step(1 / 1.6)} disabled={zoom <= 1}>
          −
        </button>
        <button className="iconbtn" aria-label="Zoom in" title="Zoom in" onClick={() => step(1.6)} disabled={zoom >= maxZoom}>
          +
        </button>
        <button className="btn" onClick={reset} disabled={zoom === 1}>
          Whole plasmid
        </button>
        <span className="hint">
          {zoom > 1 ? `${Math.round(from)}–${Math.round(to)} · ${bpLabel(Math.max(1, Math.round(to - from)))} shown` : `${bpLabel(length)} · ${circular ? 'circular' : 'linear'}`}
          {showBases ? ' · bases' : ''}
          {' · '}
          {circular && zoom > 1 ? 'drag to turn it' : zoom > 1 ? 'drag to move along' : 'scroll or pinch to zoom in'}
        </span>
      </div>
    </div>
  )
}

interface Drawn {
  key: string
  f: Feature
  from: number
  to: number
  site: boolean
}

interface PartProps {
  drawn: Drawn[]
  cuts: Cut[]
  primers: PrimerBar[]
  letters: { base: number; letter: string }[]
  length: number
  centre: number
  pxPerBase: number
  selected?: string | null
  onSelect?: (id: string) => void
  label: string
  showBases: boolean
  onPointerDown: (e: React.PointerEvent) => void
}

/** The bases on screen, as letters with the position each one sits at. */
function baseLetters(sequence: string, from: number, to: number, length: number) {
  const out: { base: number; letter: string }[] = []
  for (let base = from; base <= to && out.length < MAX_LETTERS; base++) {
    const at = ((base - 1) % length + length) % length
    out.push({ base, letter: sequence[at] ?? '' })
  }
  return out
}

// ------------------------------------------------------------------ circular

function Circular({ drawn, cuts, primers, letters, length, centre, pxPerBase, selected, onSelect, label, showBases, onPointerDown }: PartProps) {
  const R = (pxPerBase * length) / (2 * Math.PI)
  const cx = W / 2
  // The ring grows as it is zoomed; keeping its top edge where it was means
  // the part you are looking at stays under the pointer.
  const cy = RING_TOP + R
  const angle = (base: number) => ((base - centre) / Math.max(1, length)) * 2 * Math.PI
  const point = (r: number, base: number) => {
    const a = angle(base)
    return { x: cx + r * Math.sin(a), y: cy - r * Math.cos(a) }
  }
  const band = (from: number, to: number, rIn: number, rOut: number) => {
    const sweep = angle(to) - angle(from)
    if (sweep <= 0) return ''
    const big = sweep > Math.PI ? 1 : 0
    const a = point(rOut, from)
    const b = point(rOut, to)
    const c = point(rIn, to)
    const d = point(rIn, from)
    return `M ${a.x} ${a.y} A ${rOut} ${rOut} 0 ${big} 1 ${b.x} ${b.y} L ${c.x} ${c.y} A ${rIn} ${rIn} 0 ${big} 0 ${d.x} ${d.y} Z`
  }
  const deg = (base: number) => (angle(base) * 180) / Math.PI
  const tickIn = R + RING_WIDTH / 2 + 4
  const nameCuts = cuts.length <= 30

  return (
    <g className="pmap-grab" onPointerDown={onPointerDown}>
      <rect x={0} y={0} width={W} height={H} fill="transparent" />
      <circle cx={cx} cy={cy} r={R} fill="none" stroke="var(--line)" strokeWidth={RING_WIDTH} />
      {drawn.map((d) => (
        <g key={d.key} className={`${d.site ? 'pmap-site' : 'pmap-feature'}${selected === d.f.id ? ' on' : ''}`} onClick={() => onSelect?.(d.f.id)}>
          {d.site ? (
            <>
              <line
                x1={point(R - RING_WIDTH / 2 - 14, d.from).x}
                y1={point(R - RING_WIDTH / 2 - 14, d.from).y}
                x2={point(R + RING_WIDTH / 2 + 2, d.from).x}
                y2={point(R + RING_WIDTH / 2 + 2, d.from).y}
                stroke={d.f.colour}
                strokeWidth={2.5}
              />
              <circle cx={point(R - RING_WIDTH / 2 - 17, d.from).x} cy={point(R - RING_WIDTH / 2 - 17, d.from).y} r={4} fill={d.f.colour} />
            </>
          ) : (
            <path d={band(d.from - 1, d.to, R - RING_WIDTH / 2, R + RING_WIDTH / 2)} fill={d.f.colour} />
          )}
          <title>{`${d.f.name} · ${d.f.start}–${d.f.end}${d.f.strand === -1 ? ' (reverse)' : ''}`}</title>
        </g>
      ))}
      {primers.map((p, i) => (
        <g key={`${p.id}-${p.at}-${i}`} className="pmap-primer">
          <path d={band(p.at - 1, p.at + p.length - 1, R + RING_WIDTH / 2 + 3, R + RING_WIDTH / 2 + 9)} fill="var(--k-table)" />
          <title>{`${p.name} binds at ${p.at}${p.strand === -1 ? ' on the reverse strand' : ''}`}</title>
        </g>
      ))}
      {showBases &&
        letters.map((l) => {
          const at = point(R, l.base - 0.5)
          return (
            <text key={l.base} className="pmap-base" x={at.x} y={at.y} textAnchor="middle" dominantBaseline="central" transform={`rotate(${deg(l.base - 0.5)}, ${at.x}, ${at.y})`}>
              {l.letter}
            </text>
          )
        })}
      {cuts.map((c, i) => {
        const a = point(tickIn, c.at - 0.5)
        const b = point(tickIn + 10, c.at - 0.5)
        const text = point(tickIn + 14, c.at - 0.5)
        const right = Math.sin(angle(c.at)) >= 0
        return (
          <g key={`${c.enzyme}-${c.at}-${i}`} className="pmap-cut">
            <line x1={a.x} y1={a.y} x2={b.x} y2={b.y} stroke="var(--ink)" strokeWidth={1.2} />
            {nameCuts && (
              <text x={text.x} y={text.y} textAnchor={right ? 'start' : 'end'} dominantBaseline="middle" transform={`rotate(${deg(c.at) - (right ? 90 : 270)}, ${text.x}, ${text.y})`}>
                {c.enzyme} {((c.at - 1 + length) % length) + 1}
              </text>
            )}
            <title>{`${c.enzyme} cuts at ${((c.at - 1 + length) % length) + 1}`}</title>
          </g>
        )
      })}
      {labelsFor(drawn, (base) => point(R + 46, base), (base) => point(R + RING_WIDTH / 2 + 2, base), cx, centre).map((l) => (
        <g key={l.key} className="pmap-label">
          <line x1={l.from.x} y1={l.from.y} x2={l.to.x} y2={l.to.y} stroke="var(--line)" strokeWidth={1} />
          <text x={l.text.x} y={l.text.y} textAnchor={l.anchor} dominantBaseline="middle">
            {l.name}
          </text>
        </g>
      ))}
      {R <= R0 * 1.4 && (
        <>
          <text className="pmap-name" x={cx} y={cy - 8} textAnchor="middle">
            {label}
          </text>
          <text className="pmap-size" x={cx} y={cy + 14} textAnchor="middle">
            {length} bp · {bpLabel(length)}
          </text>
        </>
      )}
    </g>
  )
}

// ------------------------------------------------------------------ linear

function Linear({ drawn, cuts, primers, letters, length, centre, pxPerBase, selected, onSelect, label, showBases, onPointerDown }: PartProps) {
  const x = (base: number) => W / 2 + (base - centre) * pxPerBase
  const y = LINEAR_Y
  const nameCuts = cuts.length <= 30
  return (
    <g className="pmap-grab" onPointerDown={onPointerDown}>
      <rect x={0} y={0} width={W} height={LINEAR_H} fill="transparent" />
      <line x1={Math.max(0, x(1))} y1={y} x2={Math.min(W, x(length))} y2={y} stroke="var(--line)" strokeWidth={RING_WIDTH} />
      {drawn.map((d) => (
        <g key={d.key} className={`pmap-feature${selected === d.f.id ? ' on' : ''}`} onClick={() => onSelect?.(d.f.id)}>
          <rect x={x(d.from - 1)} y={y - RING_WIDTH / 2} width={Math.max(2, (d.to - d.from + 1) * pxPerBase)} height={RING_WIDTH} fill={d.f.colour} />
          <title>{`${d.f.name} · ${d.f.start}–${d.f.end}${d.f.strand === -1 ? ' (reverse)' : ''}`}</title>
        </g>
      ))}
      {primers.map((p, i) => (
        <g key={`${p.id}-${p.at}-${i}`} className="pmap-primer">
          <rect x={x(p.at - 1)} y={y + RING_WIDTH / 2 + 3} width={Math.max(2, p.length * pxPerBase)} height={6} fill="var(--k-table)" />
          <title>{`${p.name} binds at ${p.at}${p.strand === -1 ? ' on the reverse strand' : ''}`}</title>
        </g>
      ))}
      {showBases &&
        letters.map((l) => (
          <text key={l.base} className="pmap-base" x={x(l.base - 0.5)} y={y} textAnchor="middle" dominantBaseline="central">
            {l.letter}
          </text>
        ))}
      {cuts.map((c, i) => (
        <g key={`${c.enzyme}-${c.at}-${i}`} className="pmap-cut">
          <line x1={x(c.at - 0.5)} y1={y - RING_WIDTH / 2 - 4} x2={x(c.at - 0.5)} y2={y - RING_WIDTH / 2 - 16} stroke="var(--ink)" strokeWidth={1.2} />
          {nameCuts && (
            <text x={x(c.at - 0.5)} y={y - RING_WIDTH / 2 - 22} textAnchor="middle">
              {c.enzyme} {c.at}
            </text>
          )}
          <title>{`${c.enzyme} cuts at ${c.at}`}</title>
        </g>
      ))}
      {drawn
        .filter((d) => !d.site)
        .slice(0, 14)
        .map((d, i) => (
          <text key={`t${d.key}`} className="pmap-label" x={clampX(x((d.from + d.to) / 2))} y={y + 34 + (i % 3) * 15} textAnchor="middle">
            {d.f.name}
          </text>
        ))}
      <text className="pmap-size" x={W / 2} y={LINEAR_H - 18} textAnchor="middle">
        {label} · {length} bp, linear
      </text>
    </g>
  )
}

const clampX = (x: number) => clamp(x, 70, W - 70)

/**
 * Feature names outside the ring, nudged apart so two neighbours do not sit
 * on top of each other. Only the largest dozen get a name; the rest are in
 * the table under the map.
 */
function labelsFor(
  drawn: Drawn[],
  out: (base: number) => { x: number; y: number },
  edge: (base: number) => { x: number; y: number },
  cx: number,
  centre: number,
) {
  // A view wide enough to take in the whole ring holds the same feature twice,
  // once per turn. Both copies are drawn, so the ring is whole wherever it is
  // turned to, but only the copy nearest the middle of the view is named.
  const once = new Map<string, Drawn>()
  for (const d of drawn) {
    const here = Math.abs((d.from + d.to) / 2 - centre)
    const kept = once.get(d.f.id)
    if (!kept || here < Math.abs((kept.from + kept.to) / 2 - centre)) once.set(d.f.id, d)
  }
  const chosen = [...once.values()]
    .sort((a, b) => b.to - b.from - (a.to - a.from))
    .slice(0, 12)
    .map((d) => ({ d, middle: (d.from + d.to) / 2 }))
    .sort((a, b) => a.middle - b.middle)
  const used: number[] = []
  return chosen.map(({ d, middle }) => {
    const hinge = out(middle)
    let y = hinge.y
    while (used.some((u) => Math.abs(u - y) < 15)) y += 15
    used.push(y)
    const right = hinge.x >= cx
    const x = right ? Math.max(hinge.x, cx + 60) : Math.min(hinge.x, cx - 60)
    return {
      key: d.key,
      name: `${d.f.name}${d.site ? '' : ` · ${bpLabel(Math.max(1, Math.round(d.to - d.from + 1)))}`}`,
      from: edge(middle),
      to: { x, y },
      text: { x: x + (right ? 6 : -6), y },
      anchor: (right ? 'start' : 'end') as 'start' | 'end',
    }
  })
}
