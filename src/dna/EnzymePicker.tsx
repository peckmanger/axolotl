import { useMemo, useRef, useState } from 'react'
import type { Enzyme } from '../domain/enzymes'

// Choosing an enzyme inside a protocol step (V2.25.0).
//
// It used to be a native <select> with every enzyme in it. In a card that
// scrolls, a long native list fights the card for the wheel and there is no
// way to type a name, so finding BsaI among a hundred entries meant dragging
// a scrollbar. This is a plain text box with the matching enzymes under it:
// type a name or a site, pick with the arrow keys or the mouse.
//
// The list is matched on the name and on the recognition site, so "GAATTC"
// finds EcoRI and "bsa" finds BsaI. It is a list in the page, not a popup, so
// it scrolls with its own scrollbar and never with the card's.

export function EnzymePicker({
  id,
  enzymes,
  chosen,
  onPick,
  label = 'Add an enzyme',
}: {
  id: string
  enzymes: Enzyme[]
  chosen: string[]
  onPick: (name: string) => void
  label?: string
}) {
  const [find, setFind] = useState('')
  const [active, setActive] = useState(0)
  const [open, setOpen] = useState(false)
  const box = useRef<HTMLDivElement>(null)

  const q = find.trim().toLowerCase()
  const hits = useMemo(() => {
    const pool = enzymes.filter((e) => !chosen.includes(e.name))
    if (!q) return pool
    const starts = pool.filter((e) => e.name.toLowerCase().startsWith(q))
    const rest = pool.filter((e) => !e.name.toLowerCase().startsWith(q) && (e.name.toLowerCase().includes(q) || e.site.toLowerCase().includes(q)))
    return [...starts, ...rest]
  }, [enzymes, chosen, q])

  const take = (name: string) => {
    onPick(name)
    setFind('')
    setActive(0)
  }
  const move = (by: number) => {
    const next = Math.max(0, Math.min(hits.length - 1, active + by))
    setActive(next)
    const el = box.current?.querySelectorAll('button')[next]
    el?.scrollIntoView({ block: 'nearest' })
  }

  return (
    <div className="ezp">
      <input
        id={id}
        className="input sm"
        role="combobox"
        aria-expanded={open}
        aria-controls={`${id}-list`}
        aria-label={label}
        placeholder={`${label}: type a name or a site…`}
        value={find}
        onFocus={() => setOpen(true)}
        onBlur={() => window.setTimeout(() => setOpen(false), 150)}
        onChange={(e) => {
          setFind(e.target.value)
          setActive(0)
          setOpen(true)
        }}
        onKeyDown={(e) => {
          if (e.key === 'ArrowDown') (e.preventDefault(), move(1))
          else if (e.key === 'ArrowUp') (e.preventDefault(), move(-1))
          else if (e.key === 'Enter' && hits[active]) (e.preventDefault(), take(hits[active].name))
          else if (e.key === 'Escape') (setFind(''), setOpen(false))
        }}
      />
      {open && (
        <div className="ezp-list" id={`${id}-list`} role="listbox" aria-label="Enzymes" ref={box}>
          {hits.map((e, i) => (
            <button
              key={e.name}
              type="button"
              role="option"
              aria-selected={i === active}
              className={`ezp-row${i === active ? ' on' : ''}`}
              onMouseEnter={() => setActive(i)}
              onMouseDown={(ev) => ev.preventDefault()}
              onClick={() => take(e.name)}
            >
              <span className="strong">{e.name}</span>
              <span className="mono muted">{e.site}</span>
              {e.group && <span className="muted small keepcase">{e.group === 'blunt' ? 'blunt' : `${e.group} overhang`}</span>}
            </button>
          ))}
          {!hits.length && <p className="muted">No enzyme matches that. Add it in the enzyme repository first.</p>}
        </div>
      )}
    </div>
  )
}
