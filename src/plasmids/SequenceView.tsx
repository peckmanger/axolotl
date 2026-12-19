import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { bpLabel, reverseComplement, type Cut } from '../domain/enzymes'
import { plasmidLength, spans, type Feature, type Plasmid } from '../domain/plasmids'

// The bases, as a sequence editor shows them: sixty to a line, numbered, the
// other strand under them, with the features, the cut sites and the primers
// drawn over the right columns.
//
// Selecting is the point of this view: drag across the bases and the range
// becomes a feature, or a piece of sequence to copy. Positions are 1-based
// and inclusive everywhere, like every other position in the app.
//
// Long sequences are drawn a screenful of lines at a time, because a 200 kb
// BAC is 3,300 lines and nobody scrolls that far by accident.

/** How many bases a line holds when the width cannot be measured (a test). */
const FALLBACK_WRAP = 60
const CHUNK = 240
/** Lines are a round number of bases wide, so the numbers down the side read well. */
const WRAP_STEP = 10
/** The room the line numbers take, in pixels. Matches .seq-num in the stylesheet. */
const GUTTER = 72

export interface Selection {
  /** 1-based, inclusive. `from` may be greater than `to` while dragging. */
  from: number
  to: number
}

export const ordered = (s: Selection): Selection => (s.from <= s.to ? s : { from: s.to, to: s.from })
export const selectionLength = (s: Selection): number => Math.abs(s.to - s.from) + 1

export interface PrimerBar {
  id: string
  name: string
  at: number
  length: number
  strand: 1 | -1
}

export interface SequenceViewProps {
  plasmid: Plasmid
  features: Feature[]
  cuts: Cut[]
  primers: PrimerBar[]
  show: { features: boolean; cuts: boolean; primers: boolean; complement: boolean }
  selection: Selection | null
  onSelect: (s: Selection | null) => void
  onPickFeature?: (f: Feature) => void
  onPickPrimer?: (id: string) => void
}

export function SequenceView({ plasmid, features, cuts, primers, show, selection, onSelect, onPickFeature, onPickPrimer }: SequenceViewProps) {
  const sequence = plasmid.sequence ?? ''
  const length = sequence.length || plasmidLength(plasmid)
  const [limit, setLimit] = useState(CHUNK)
  const [charWidth, setCharWidth] = useState(0)
  // How many bases fit across the page, worked out from the page itself:
  // a wide window shows more of the sequence a line, which is the point.
  const [wrap, setWrap] = useState(FALLBACK_WRAP)
  const rows = Math.ceil(sequence.length / wrap)
  const ruler = useRef<HTMLSpanElement>(null)
  const box = useRef<HTMLDivElement>(null)
  const dragging = useRef(false)
  // Where the drag started. Kept in a ref, not read back from the selection:
  // a fast drag fires several moves before React has re-rendered, and those
  // moves must still extend the range rather than be dropped.
  const anchor = useRef<number | null>(null)

  // The lines are monospace, so one measured character gives every column,
  // and the width of the box gives how many columns there is room for.
  useEffect(() => {
    const measure = () => {
      const w = ruler.current?.getBoundingClientRect().width
      if (!w) return
      const per = w / 10
      setCharWidth(per)
      const room = (box.current?.getBoundingClientRect().width ?? 0) - GUTTER
      if (room > 0) setWrap(Math.max(WRAP_STEP * 3, Math.floor(room / per / WRAP_STEP) * WRAP_STEP))
    }
    measure()
    window.addEventListener('resize', measure)
    return () => window.removeEventListener('resize', measure)
  }, [])

  useEffect(() => {
    const up = () => {
      dragging.current = false
      anchor.current = null
    }
    window.addEventListener('pointerup', up)
    return () => window.removeEventListener('pointerup', up)
  }, [])

  const featureRows = useMemo(() => {
    if (!show.features || !length) return new Map<number, { f: Feature; from: number; to: number }[]>()
    const byRow = new Map<number, { f: Feature; from: number; to: number }[]>()
    for (const f of features) {
      for (const s of spans(f, length)) {
        for (let row = Math.floor((s.from - 1) / wrap); row <= Math.floor((s.to - 1) / wrap); row++) {
          const from = Math.max(s.from, row * wrap + 1)
          const to = Math.min(s.to, (row + 1) * wrap)
          const list = byRow.get(row) ?? []
          list.push({ f, from, to })
          byRow.set(row, list)
        }
      }
    }
    return byRow
  }, [features, length, show.features, wrap])

  const primerRows = useMemo(() => {
    if (!show.primers || !length) return new Map<number, { p: PrimerBar; from: number; to: number }[]>()
    const byRow = new Map<number, { p: PrimerBar; from: number; to: number }[]>()
    for (const p of primers) {
      const start = p.at
      const end = p.at + p.length - 1
      const pieces = end <= length ? [{ from: start, to: end }] : [{ from: start, to: length }, { from: 1, to: end - length }]
      for (const s of pieces) {
        for (let row = Math.floor((s.from - 1) / wrap); row <= Math.floor((s.to - 1) / wrap); row++) {
          const from = Math.max(s.from, row * wrap + 1)
          const to = Math.min(s.to, (row + 1) * wrap)
          const list = byRow.get(row) ?? []
          list.push({ p, from, to })
          byRow.set(row, list)
        }
      }
    }
    return byRow
  }, [primers, length, show.primers, wrap])

  const cutRows = useMemo(() => {
    if (!show.cuts) return new Map<number, Cut[]>()
    const byRow = new Map<number, Cut[]>()
    for (const c of cuts) {
      const row = Math.floor((c.at - 1) / wrap)
      const list = byRow.get(row) ?? []
      list.push(c)
      byRow.set(row, list)
    }
    return byRow
  }, [cuts, show.cuts, wrap])

  const baseAt = useCallback(
    (row: number, clientX: number, element: HTMLElement): number => {
      const box = element.getBoundingClientRect()
      const col = charWidth > 0 ? Math.floor((clientX - box.left) / charWidth) : 0
      const clamped = Math.min(wrap - 1, Math.max(0, col))
      return Math.min(sequence.length, row * wrap + clamped + 1)
    },
    [charWidth, sequence.length],
  )

  if (!sequence)
    return (
      <p className="hint">
        No sequence yet. Paste the bases in the Sequence panel, or import a SnapGene, GenBank, ApE or FASTA file on the plasmid list, and they appear here with the
        features, the cut sites and every primer that binds.
      </p>
    )

  const sel = selection ? ordered(selection) : null
  const shown = Math.min(rows, limit)

  return (
    <div className="seqview" ref={box}>
      <span className="seq-ruler mono" ref={ruler} aria-hidden="true">
        ATGCATGCAT
      </span>
      {Array.from({ length: shown }, (_, row) => {
        const from = row * wrap + 1
        const top = sequence.slice(from - 1, from - 1 + wrap)
        const width = (n: number) => (charWidth ? `${n * charWidth}px` : `${n}ch`)
        const left = (base: number) => width(base - from)
        return (
          <div className="seqrow" key={row}>
            <span className="seq-num num">{from}</span>
            <div className="seq-lines">
              {show.cuts && (
                <div className="seq-cuts" style={{ height: cutRows.get(row)?.length ? undefined : 0 }}>
                  {(cutRows.get(row) ?? []).map((c, i) => (
                    <span key={`${c.enzyme}-${c.at}-${i}`} className="seq-cut keepcase" style={{ left: left(c.at) }} title={`${c.enzyme} cuts after ${c.at}`}>
                      {c.enzyme}
                    </span>
                  ))}
                </div>
              )}
              <div
                className="seq-bases mono"
                style={{ width: width(wrap) }}
                onPointerDown={(e) => {
                  if (e.button !== 0) return
                  dragging.current = true
                  const at = baseAt(row, e.clientX, e.currentTarget)
                  anchor.current = at
                  onSelect({ from: at, to: at })
                }}
                onPointerMove={(e) => {
                  if (!dragging.current || anchor.current === null) return
                  onSelect({ from: anchor.current, to: baseAt(row, e.clientX, e.currentTarget) })
                }}
              >
                {sel && sel.to >= from && sel.from <= from + top.length - 1 && (
                  <span
                    className="seq-sel"
                    aria-hidden="true"
                    style={{ left: left(Math.max(sel.from, from)), width: width(Math.min(sel.to, from + top.length - 1) - Math.max(sel.from, from) + 1) }}
                  />
                )}
                {top}
              </div>
              {show.complement && (
                <div className="seq-bases mono comp" style={{ width: width(wrap) }} aria-hidden="true">
                  {reverseComplement(top).split('').reverse().join('')}
                </div>
              )}
              {(featureRows.get(row) ?? []).map((b, i) => (
                <button
                  key={`${b.f.id}-${i}`}
                  type="button"
                  className="seq-bar"
                  style={{ left: left(b.from), width: width(b.to - b.from + 1), background: b.f.colour }}
                  onClick={() => onPickFeature?.(b.f)}
                  title={`${b.f.name} · ${b.f.start}–${b.f.end}${b.f.strand === -1 ? ' (reverse)' : ''}`}
                >
                  <span className="seq-bar-name">
                    {b.f.strand === -1 ? '◂ ' : ''}
                    {b.f.name}
                    {b.f.strand === 1 ? ' ▸' : ''}
                  </span>
                </button>
              ))}
              {(primerRows.get(row) ?? []).map((b, i) => (
                <button
                  key={`${b.p.id}-${b.p.at}-${i}`}
                  type="button"
                  className="seq-bar primer"
                  style={{ left: left(b.from), width: width(b.to - b.from + 1) }}
                  onClick={() => onPickPrimer?.(b.p.id)}
                  title={`${b.p.name} binds at ${b.p.at}${b.p.strand === -1 ? ' on the reverse strand' : ''}`}
                >
                  <span className="seq-bar-name">
                    {b.p.strand === -1 ? '◂ ' : ''}
                    {b.p.name}
                    {b.p.strand === 1 ? ' ▸' : ''}
                  </span>
                </button>
              ))}
            </div>
          </div>
        )
      })}
      {shown < rows && (
        <button className="btn" onClick={() => setLimit(limit + CHUNK)}>
          Show the next {bpLabel(Math.min(CHUNK * wrap, sequence.length - shown * wrap))}
        </button>
      )}
    </div>
  )
}
