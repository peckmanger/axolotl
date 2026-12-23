import { useEffect, useRef } from 'react'
import { markTypeLabel, readingOrder, type PaperMark } from '../domain/paperMarks'
import type { PaperLabel } from '../domain/papers'

// The annotations of a paper as a list: filter by label, change the label,
// write a note to a highlight, and send one on.

export function MarksPanel({
  marks,
  labels,
  only,
  onOnly,
  selected,
  canWrite,
  onPick,
  onLabel,
  onText,
  onDelete,
  onSend,
  onCopy,
  copied,
}: {
  marks: PaperMark[]
  labels: PaperLabel[]
  only: string | null
  onOnly: (label: string | null) => void
  selected: string | null
  canWrite: boolean
  onPick: (m: PaperMark) => void
  onLabel: (m: PaperMark, l: PaperLabel) => void
  onText: (id: string, text: string) => void
  onDelete: (id: string) => void
  onSend: (m: PaperMark) => void
  onCopy: (m: PaperMark) => void
  copied: string | null
}) {
  const shown = readingOrder(only ? marks.filter((m) => m.label === only) : marks)
  const row = useRef<HTMLLIElement>(null)
  useEffect(() => {
    // In braces: newer browsers answer with a promise, which React would take for a clean-up.
    void row.current?.scrollIntoView?.({ block: 'nearest' })
  }, [selected])
  const nameOf = (m: PaperMark) => labels.find((l) => l.id === m.label)?.name
  return (
    <>
      <div className="plfilter" role="group" aria-label="Show">
        <button className={only === null ? 'on' : ''} aria-pressed={only === null} onClick={() => onOnly(null)}>
          All
        </button>
        {labels.map((l) => (
          <button key={l.id} className={only === l.id ? 'on' : ''} aria-pressed={only === l.id} onClick={() => onOnly(only === l.id ? null : l.id)}>
            <span className="pdot" style={{ background: l.colour }} />
            {l.name}
          </button>
        ))}
      </div>
      {shown.length === 0 ? (
        <p className="hint">{marks.length ? 'Nothing with this label.' : canWrite ? 'Select words in the paper to highlight them, or pick a tool above.' : 'No annotations yet.'}</p>
      ) : (
        <ul className="annlist">
          {shown.map((m) => {
            const on = m.id === selected
            return (
              <li key={m.id} ref={on ? row : undefined} className={on ? 'on' : ''} onClick={(e) => !(e.target as Element).closest('button, textarea') && onPick(m)}>
                <div className="ann-head">
                  <span className="pdot" style={{ background: m.colour }} />
                  <span>{[nameOf(m), m.type === 'highlight' ? null : markTypeLabel(m.type)].filter(Boolean).join(' · ') || 'Highlight'}</span>
                  <button className="linkbtn" onClick={() => onPick(m)}>
                    Page {m.page}
                  </button>
                </div>
                {m.quote && <div className="ann-quote">“{m.quote}”</div>}
                {on && canWrite ? (
                  <>
                    <textarea className="input sm keepcase" rows={2} aria-label="Your note" placeholder="Your note" value={m.text} onChange={(e) => onText(m.id, e.target.value)} />
                    <div className="swatchrow" role="group" aria-label="Label">
                      {labels.map((l) => (
                        <button key={l.id} className={m.label === l.id ? 'on' : ''} style={{ background: l.colour }} aria-label={l.name} aria-pressed={m.label === l.id} title={l.name} onClick={() => onLabel(m, l)} />
                      ))}
                    </div>
                  </>
                ) : (
                  m.text && <div className="ann-note">{m.text}</div>
                )}
                {on && (
                  <div className="actions tight">
                    {canWrite && (
                      <button className="btn sm primary" onClick={() => onSend(m)}>
                        Send to…
                      </button>
                    )}
                    <button className="btn sm" onClick={() => onCopy(m)}>
                      {copied === m.id ? 'Copied' : 'Copy with citation'}
                    </button>
                    {canWrite && (
                      <button className="btn sm quiet-danger" onClick={() => onDelete(m.id)}>
                        Delete
                      </button>
                    )}
                  </div>
                )}
              </li>
            )
          })}
        </ul>
      )}
    </>
  )
}
