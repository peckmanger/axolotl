import { COMPUTER } from '../lib/platform'
import { useRef, useState } from 'react'
import { isBoxMark, MARK_LABELS, MARKS_FOR, type Attachment, type Mark, type MarkType } from '../domain/attachments'

// Marking up a picture: lanes, bands and a ladder on a blot or a gel, counts
// and regions on a plate. The marks are kept beside the image, never drawn
// into it, so the file in the folder stays exactly as it came off the scanner
// and a wrong label can be fixed a month later.
//
// Click to place a lane, a ladder height or a count; drag to draw a box round
// a band or a region.

const nudge = 0.01

export function Annotator({ attachment, url, canEdit, onChange }: { attachment: Attachment; url: string | null; canEdit: boolean; onChange: (marks: Mark[]) => void }) {
  const kinds = MARKS_FOR[attachment.kind]
  const [tool, setTool] = useState<MarkType>(kinds[0] ?? 'label')
  const [drag, setDrag] = useState<{ x: number; y: number; w: number; h: number } | null>(null)
  const [selected, setSelected] = useState<string | null>(null)
  const box = useRef<HTMLDivElement>(null)
  const marks = attachment.marks

  const at = (e: { clientX: number; clientY: number }) => {
    const r = box.current?.getBoundingClientRect()
    if (!r || !r.width || !r.height) return { x: 0, y: 0 }
    return { x: Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)), y: Math.min(1, Math.max(0, (e.clientY - r.top) / r.height)) }
  }

  const add = (m: Omit<Mark, 'id'>) => {
    const mark = { ...m, id: crypto.randomUUID() }
    onChange([...marks, mark])
    setSelected(mark.id)
  }

  const down = (e: React.PointerEvent) => {
    if (!canEdit || !kinds.length) return
    const p = at(e)
    if (!isBoxMark(tool)) {
      add({ type: tool, x: p.x, y: p.y, text: suggest(tool, marks) })
      return
    }
    setDrag({ ...p, w: 0, h: 0 })
    box.current?.setPointerCapture(e.pointerId)
  }

  const move = (e: React.PointerEvent) => {
    if (!drag) return
    const p = at(e)
    setDrag({ x: Math.min(drag.x, p.x), y: Math.min(drag.y, p.y), w: Math.abs(p.x - drag.x), h: Math.abs(p.y - drag.y) })
  }

  const up = () => {
    if (!drag) return
    if (drag.w > nudge && drag.h > nudge) add({ type: tool, x: drag.x, y: drag.y, w: drag.w, h: drag.h, text: suggest(tool, marks) })
    setDrag(null)
  }

  const change = (id: string, text: string) => onChange(marks.map((m) => (m.id === id ? { ...m, text } : m)))
  const remove = (id: string) => onChange(marks.filter((m) => m.id !== id))

  return (
    <div className="annot">
      {canEdit && kinds.length > 0 && (
        <div className="seg" style={{ gridTemplateColumns: `repeat(${kinds.length}, 1fr)` }} role="group" aria-label="What to mark">
          {kinds.map((k) => (
            <button key={k} type="button" aria-pressed={tool === k} className={tool === k ? 'on' : ''} onClick={() => setTool(k)}>
              {MARK_LABELS[k]}
            </button>
          ))}
        </div>
      )}
      <div className="annot-image" ref={box} onPointerDown={down} onPointerMove={move} onPointerUp={up} role="presentation">
        {url ? <img src={url} alt={attachment.caption ?? attachment.original_name} draggable={false} /> : <div className="annot-missing">The file is on the {COMPUTER}.</div>}
        <svg className="annot-marks" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
          {marks.map((m) => (
            <Shape key={m.id} m={m} on={m.id === selected} />
          ))}
          {drag && <rect x={drag.x * 100} y={drag.y * 100} width={drag.w * 100} height={drag.h * 100} className="m-box drawing" />}
        </svg>
        {marks.map((m) => (
          <span key={m.id} className={`annot-label m-${m.type}`} style={{ left: `${m.x * 100}%`, top: `${m.y * 100}%` }}>
            {m.text}
          </span>
        ))}
      </div>
      {marks.length > 0 && (
        <div className="rule-top">
          {marks.map((m) => (
            <div className="row" key={m.id}>
              <span className="tag idle">{MARK_LABELS[m.type]}</span>
              {canEdit ? (
                <MarkLabel mark={m} onFocus={() => setSelected(m.id)} onCommit={(text) => change(m.id, text)} />
              ) : (
                <span className="grow">{m.text}</span>
              )}
              {canEdit && (
                <button type="button" className="iconbtn" aria-label={`Remove ${MARK_LABELS[m.type]} ${m.text}`} onClick={() => remove(m.id)}>
                  ×
                </button>
              )}
            </div>
          ))}
        </div>
      )}
      {canEdit && kinds.length > 0 && (
        <p className="hint">
          {isBoxMark(tool) ? `Drag a box round a ${MARK_LABELS[tool].toLowerCase()}.` : `Click where the ${MARK_LABELS[tool].toLowerCase()} is.`} The picture itself is never changed.
        </p>
      )}
    </div>
  )
}

/**
 * A mark's label. Kept locally while it is being typed and saved when you
 * leave it, because every save round-trips through the folder and the cache.
 */
function MarkLabel({ mark, onFocus, onCommit }: { mark: Mark; onFocus: () => void; onCommit: (text: string) => void }) {
  const [draft, setDraft] = useState<string | null>(null)
  return (
    <input
      className="input sm grow"
      aria-label={`${MARK_LABELS[mark.type]} label`}
      value={draft ?? mark.text}
      onFocus={() => {
        setDraft(mark.text)
        onFocus()
      }}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={() => {
        if (draft !== null && draft !== mark.text) onCommit(draft)
        setDraft(null)
      }}
      onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
    />
  )
}

function Shape({ m, on }: { m: Mark; on: boolean }) {
  const cls = `m-${m.type}${on ? ' on' : ''}`
  if (isBoxMark(m.type)) return <rect x={m.x * 100} y={m.y * 100} width={(m.w ?? 0) * 100} height={(m.h ?? 0) * 100} className={`m-box ${cls}`} />
  if (m.type === 'lane') return <line x1={m.x * 100} y1={0} x2={m.x * 100} y2={100} className={`m-line ${cls}`} />
  if (m.type === 'marker') return <line x1={0} y1={m.y * 100} x2={100} y2={m.y * 100} className={`m-line ${cls}`} />
  return <circle cx={m.x * 100} cy={m.y * 100} r={1.2} className={`m-dot ${cls}`} />
}

/** The next label of its kind: lanes count up, a ladder starts at the usual sizes. */
function suggest(type: MarkType, marks: Mark[]): string {
  const same = marks.filter((m) => m.type === type)
  if (type === 'lane') return `Lane ${same.length + 1}`
  if (type === 'marker') return `${[250, 130, 100, 70, 55, 35, 25, 15, 10][same.length] ?? ''} kDa`
  if (type === 'count') return '0'
  return ''
}
