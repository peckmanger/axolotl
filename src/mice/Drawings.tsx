import { furColour, miceIn, showCage, type Cage, type Fur, type MarkingScheme, type Mouse } from '../domain/mice'

// The drawings in the Mouse House: a cage seen from the front at a slight
// angle, the fur colour as a filled circle, and how a mouse is marked.
//
// A marking scheme is one drawing. Tail stripes are the only one drawn;
// another can be added beside it without touching anything else.

export function FurDot({ fur }: { fur: Fur }) {
  return <i className="fur-dot" style={{ background: furColour(fur) }} aria-hidden="true" />
}

/** The tail, with one stripe per number. */
export function TailMark({ stripes, title }: { stripes: number | null; title?: string }) {
  const n = Math.max(0, Math.min(3, stripes ?? 0))
  return (
    <svg viewBox="0 0 200 64" className="mouse-mark" role="img" aria-label={title ?? `Tail with ${n} stripe${n === 1 ? '' : 's'}`}>
      <path
        d="M0 14 C30 12 44 18 54 26 C100 24 150 32 194 42 C150 42 100 40 54 40 C44 50 26 56 0 54Z"
        fill="var(--wash)"
        stroke="var(--ink)"
        strokeWidth="2"
      />
      {Array.from({ length: n }, (_, i) => (
        <path key={i} d={`M${72 + i * 16} 26 L${71 + i * 16} 41`} stroke="var(--ink)" strokeWidth="6" />
      ))}
    </svg>
  )
}

/** The marking of a mouse, whichever scheme it uses. */
export function Marking({ scheme, marking }: { scheme: MarkingScheme; marking: number | null }) {
  if (scheme === 'tail') return <TailMark stripes={marking} />
  return (
    <div className="mark-wait">
      <b>Not drawn yet</b>
      <span>This mouse is marked with a scheme Axolotl does not draw. Its number is {marking ?? 'not set'}.</span>
    </div>
  )
}

/**
 * A cage on the shelf: the front and one side, bedding, a wire lid, and the
 * card on the front with its number and a circle per mouse.
 */
export function CageBox({ cage, mice, selected, alone }: { cage: Cage; mice: Mouse[]; selected?: boolean; alone?: boolean }) {
  const inside = miceIn(mice, cage.id)
  return (
    <svg viewBox="0 0 150 142" className="cage-svg" role="img" aria-label={`${showCage(cage.number)}, ${inside.length} mice`}>
      <path d="M122 40 L142 22 L138 104 L116 126Z" fill="var(--cage-side)" stroke="var(--ink)" strokeWidth="2" strokeLinejoin="round" />
      <path d="M4 40 L122 40 L116 126 L10 126Z" fill="var(--cage-front)" stroke="var(--ink)" strokeWidth="2" strokeLinejoin="round" />
      <path d="M8.5 106 L117.4 106 L116 126 L10 126Z" fill="#e6d3ae" opacity=".9" />
      <path d="M117.4 106 L139 86 L138 104 L116 126Z" fill="#d3bd93" opacity=".9" />
      <path d="M4 40 L122 40 L116 126 L10 126Z M122 40 L142 22 L138 104 L116 126" fill="none" stroke="var(--ink)" strokeWidth="2" strokeLinejoin="round" />
      <path d="M2 40 L24 20 L146 20 L124 40Z" fill="var(--wash)" stroke="var(--ink)" strokeWidth="2" strokeLinejoin="round" />
      {[0, 1, 2, 3, 4, 5, 6, 7, 8].map((i) => (
        <path key={i} d={`M${16 + i * 12} 38 L${36 + i * 12} 22`} stroke="var(--grey)" strokeWidth="1.2" />
      ))}
      <path d="M2 40 H124 V47 H2Z" fill={selected ? 'var(--signal)' : 'var(--ink)'} stroke="var(--ink)" strokeWidth="2" />
      <path d="M124 40 L146 20 V27 L124 47Z" fill={selected ? 'var(--signal-deep)' : '#333'} stroke="var(--ink)" strokeWidth="2" />
      <rect x="24" y="56" width="72" height="58" fill="var(--paper)" stroke="var(--ink)" strokeWidth="2" />
      <text x="60" y="80" textAnchor="middle" className="cage-number">
        {showCage(cage.number)}
      </text>
      {inside.slice(0, 5).map((m, i) => (
        <circle key={m.id} cx={60 - (Math.min(inside.length, 5) - 1) * 9 + i * 18} cy="101" r="6" fill={furColour(m.fur)} stroke="var(--ink)" strokeWidth="1.5" />
      ))}
      {alone && <circle cx="128" cy="62" r="11" fill="var(--danger)" />}
      {alone && (
        <text x="128" y="67" textAnchor="middle" fill="#fff" fontSize="14" fontWeight="800">
          !
        </text>
      )}
    </svg>
  )
}
