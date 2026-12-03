import { useEffect, useRef, useState } from 'react'
import {
  CALC_KINDS,
  PLATE_SHAPE,
  setPlateFormat,
  SWATCHES,
  wellCounts,
  type CalcKind,
  type CalloutTone,
  type Module,
  type PlateFormat,
  type PlateModule,
} from '../domain/modules'
import { PlateGrid } from './PlateGrid'
import { CalcResultView, OpenCalculator } from '../calc/CalcModule'

type Change = (m: Module) => void

/** The form for one module in the builder. Every edit calls onChange with the whole new module. */
export function ModuleEditor({ m, onChange }: { m: Module; onChange: Change }) {
  const set = <T extends Module>(patch: Partial<T>) => onChange({ ...m, ...patch } as Module)
  const fid = (k: string) => `${m.id}-${k}`

  const title = (
    <div className="field">
      <label htmlFor={fid('title')}>Heading (optional)</label>
      <input id={fid('title')} className="input sm" value={m.title ?? ''} onChange={(e) => set({ title: e.target.value || undefined })} />
    </div>
  )

  switch (m.type) {
    case 'text':
      return (
        <div className="stack-s">
          {title}
          <div className="field">
            <label htmlFor={fid('body')}>Instruction</label>
            <textarea id={fid('body')} className="input" rows={4} value={m.body} onChange={(e) => set({ body: e.target.value })} placeholder={'Spin 5 min at 500 g.\n- **bold** with two stars\n- lists start with a dash'} />
          </div>
        </div>
      )

    case 'checklist':
      return (
        <div className="stack-s">
          {title}
          <ChecklistItems items={m.items} onChange={(items) => set({ items })} />
        </div>
      )

    case 'timer': {
      const h = Math.floor(m.seconds / 3600)
      const min = Math.floor((m.seconds % 3600) / 60)
      const s = m.seconds % 60
      const setTime = (hh: number, mm: number, ss: number) => set({ seconds: Math.max(0, hh * 3600 + mm * 60 + ss) })
      const n = (v: string) => Math.max(0, Math.floor(Number(v) || 0))
      return (
        <div className="stack-s">
          <div className="grid-timer">
            <div className="field">
              <label htmlFor={fid('label')}>Name</label>
              <input id={fid('label')} className="input sm" value={m.label} onChange={(e) => set({ label: e.target.value })} />
            </div>
            <div className="field">
              <label htmlFor={fid('h')}>Hours</label>
              <input id={fid('h')} className="input sm num" type="number" min={0} value={h} onChange={(e) => setTime(n(e.target.value), min, s)} />
            </div>
            <div className="field">
              <label htmlFor={fid('m')}>Minutes</label>
              <input id={fid('m')} className="input sm num" type="number" min={0} max={59} value={min} onChange={(e) => setTime(h, n(e.target.value), s)} />
            </div>
            <div className="field">
              <label htmlFor={fid('s')}>Seconds</label>
              <input id={fid('s')} className="input sm num" type="number" min={0} max={59} value={s} onChange={(e) => setTime(h, min, n(e.target.value))} />
            </div>
          </div>
          <div className="field">
            <label htmlFor={fid('note')}>Note (optional)</label>
            <input id={fid('note')} className="input sm" value={m.note ?? ''} onChange={(e) => set({ note: e.target.value || undefined })} />
          </div>
        </div>
      )
    }

    case 'table': {
      const setCell = (r: number, c: number, v: string) => set({ rows: m.rows.map((row, i) => (i === r ? m.columns.map((_, j) => (j === c ? v : (row[j] ?? ''))) : row)) })
      return (
        <div className="stack-s">
          {title}
          <div className="table-wrap">
            <table className="tbl edit">
              <thead>
                <tr>
                  {m.columns.map((c, j) => (
                    <th key={j}>
                      <input aria-label={`Column ${j + 1} name`} value={c} onChange={(e) => set({ columns: m.columns.map((x, k) => (k === j ? e.target.value : x)) })} />
                    </th>
                  ))}
                  <th className="tight">
                    <button type="button" className="iconbtn" aria-label="Add column" onClick={() => set({ columns: [...m.columns, `Column ${m.columns.length + 1}`], rows: m.rows.map((r) => [...r, '']) })}>
                      +
                    </button>
                  </th>
                </tr>
              </thead>
              <tbody>
                {m.rows.map((row, i) => (
                  <tr key={i}>
                    {m.columns.map((_, j) => (
                      <td key={j}>
                        <input aria-label={`Row ${i + 1}, ${m.columns[j]}`} value={row[j] ?? ''} onChange={(e) => setCell(i, j, e.target.value)} />
                      </td>
                    ))}
                    <td className="tight">
                      <button type="button" className="iconbtn" aria-label={`Remove row ${i + 1}`} onClick={() => set({ rows: m.rows.filter((_, k) => k !== i) })}>
                        ×
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="actions tight">
            <button type="button" className="btn sm" onClick={() => set({ rows: [...m.rows, m.columns.map(() => '')] })}>
              Add row
            </button>
            {m.columns.length > 1 && (
              <button type="button" className="btn sm" onClick={() => set({ columns: m.columns.slice(0, -1), rows: m.rows.map((r) => r.slice(0, m.columns.length - 1)) })}>
                Remove last column
              </button>
            )}
            <label className="check">
              <input type="checkbox" checked={m.editableAtRun} onChange={(e) => set({ editableAtRun: e.target.checked })} />
              Fill in during the run
            </label>
          </div>
        </div>
      )
    }

    case 'plate':
      return <PlateEditor m={m} onChange={onChange} title={title} />

    case 'reagent':
      return (
        <div className="grid-reagent">
          <div className="field">
            <label htmlFor={fid('name')}>Reagent</label>
            <input id={fid('name')} className="input sm" value={m.name} onChange={(e) => set({ name: e.target.value })} placeholder="e.g. Q5 polymerase" />
          </div>
          <div className="field">
            <label htmlFor={fid('amount')}>Amount</label>
            <input id={fid('amount')} className="input sm num" value={m.amount} onChange={(e) => set({ amount: e.target.value })} />
          </div>
          <div className="field">
            <label htmlFor={fid('unit')}>Unit</label>
            <input id={fid('unit')} className="input sm" list="units" value={m.unit} onChange={(e) => set({ unit: e.target.value })} />
          </div>
          <div className="field span-all">
            <label htmlFor={fid('note')}>Note (optional)</label>
            <input id={fid('note')} className="input sm" value={m.note ?? ''} onChange={(e) => set({ note: e.target.value || undefined })} />
          </div>
          <datalist id="units">
            {['µl', 'ml', 'l', 'ng', 'µg', 'mg', 'g', 'µM', 'mM', 'M', 'U', '%', 'x'].map((u) => (
              <option key={u} value={u} />
            ))}
          </datalist>
        </div>
      )

    case 'calculator':
      return (
        <div className="stack-s">
          {title}
          <div className="field">
            <label htmlFor={fid('calc')}>Calculator</label>
            <select id={fid('calc')} className="input sm" value={m.calc} onChange={(e) => set({ calc: e.target.value as CalcKind })}>
              {CALC_KINDS.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.label}
                </option>
              ))}
            </select>
          </div>
          <div className="field">
            <label htmlFor={fid('note')}>Note (optional)</label>
            <input id={fid('note')} className="input sm" value={m.note ?? ''} onChange={(e) => set({ note: e.target.value || undefined })} />
          </div>
          <CalcResultView result={m.result} calc={m.calc} />
          <div className="actions tight">
            <OpenCalculator m={m} label={m.result ? 'Open calculator again' : 'Open calculator'} onResult={(result) => set({ result, inputs: result.inputs, calc: result.calc })} />
            {m.result && (
              <button type="button" className="linkbtn" onClick={() => set({ result: undefined })}>
                Clear result
              </button>
            )}
          </div>
          <p className="hint">The calculator opens in its own tab. Press “Use these numbers” there and the step shows the result.</p>
        </div>
      )

    case 'equipment':
      return (
        <div className="grid-reagent">
          <div className="field">
            <label htmlFor={fid('name')}>Equipment</label>
            <input id={fid('name')} className="input sm" value={m.name} onChange={(e) => set({ name: e.target.value })} placeholder="e.g. Confocal, BSL3 hood" />
          </div>
          <div className="field">
            <label htmlFor={fid('lead')}>Book days ahead</label>
            <input id={fid('lead')} className="input sm num" type="number" min={0} value={m.leadDays} onChange={(e) => set({ leadDays: Math.max(0, Math.floor(Number(e.target.value) || 0)) })} />
          </div>
          <div className="field span-all">
            <label htmlFor={fid('note')}>Note (optional)</label>
            <input id={fid('note')} className="input sm" value={m.note ?? ''} onChange={(e) => set({ note: e.target.value || undefined })} />
          </div>
        </div>
      )

    case 'day':
      return (
        <div className="grid-reagent">
          <div className="field">
            <label htmlFor={fid('label')}>Label</label>
            <input id={fid('label')} className="input sm" value={m.label} onChange={(e) => set({ label: e.target.value })} placeholder="Day 1, Prep the day before…" />
          </div>
          <div className="field">
            <label htmlFor={fid('day')}>Day number</label>
            <input id={fid('day')} className="input sm num" type="number" value={m.day} onChange={(e) => set({ day: Math.floor(Number(e.target.value) || 0) })} />
          </div>
          <div className="field">
            <label htmlFor={fid('start')}>Starts at</label>
            <input id={fid('start')} className="input sm num" type="time" value={m.start ?? ''} onChange={(e) => set({ start: e.target.value || undefined })} />
          </div>
          <p className="hint span-all">Day 0 or below means prep ahead of the start. With no start time the day begins at 10:00, or when the incubation before it ends if that is later.</p>
        </div>
      )

    case 'callout':
      return (
        <div className="stack-s">
          <div className="seg seg3" role="radiogroup" aria-label="Kind of callout">
            {(['warning', 'note', 'tip'] as CalloutTone[]).map((t) => (
              <button key={t} type="button" role="radio" aria-checked={m.tone === t} aria-pressed={m.tone === t} onClick={() => set({ tone: t })}>
                {t}
              </button>
            ))}
          </div>
          <div className="field">
            <label htmlFor={fid('body')}>Text</label>
            <textarea id={fid('body')} className="input" rows={3} value={m.body} onChange={(e) => set({ body: e.target.value })} />
          </div>
        </div>
      )
  }
}

function PlateEditor({ m, onChange, title }: { m: PlateModule; onChange: Change; title: React.ReactNode }) {
  const [paint, setPaint] = useState<string | null>(m.conditions[0]?.id ?? null)
  const counts = wellCounts(m)
  const set = (patch: Partial<PlateModule>) => onChange({ ...m, ...patch })

  const addCondition = () => {
    const used = new Set(m.conditions.map((c) => c.colour))
    const colour = SWATCHES.find((s) => !used.has(s)) ?? SWATCHES[m.conditions.length % SWATCHES.length]
    const c = { id: crypto.randomUUID(), name: `Condition ${m.conditions.length + 1}`, colour }
    set({ conditions: [...m.conditions, c] })
    setPaint(c.id)
  }
  const removeCondition = (id: string) => {
    set({ conditions: m.conditions.filter((c) => c.id !== id), wells: Object.fromEntries(Object.entries(m.wells).filter(([, c]) => c !== id)) })
    if (paint === id) setPaint(null)
  }

  return (
    <div className="stack-s">
      {title}
      <div className="seg seg4" role="radiogroup" aria-label="Plate format">
        {([6, 24, 96, 384] as PlateFormat[]).map((f) => (
          <button key={f} type="button" role="radio" aria-checked={m.format === f} aria-pressed={m.format === f} onClick={() => onChange(setPlateFormat(m, f))}>
            {f} well
          </button>
        ))}
      </div>
      <div className="plate-edit">
        <PlateGrid
          plate={m}
          paint={paint}
          onPaint={(wells, cond) => {
            const next = { ...m.wells }
            for (const w of wells) {
              if (cond) next[w] = cond
              else delete next[w]
            }
            set({ wells: next })
          }}
        />
        <div className="legend-edit">
          <div className="eyebrow">Paint with · drag across wells</div>
          {m.conditions.map((c) => (
            <div key={c.id} className={`cond${paint === c.id ? ' on' : ''}`}>
              <button type="button" className="cond-pick" aria-pressed={paint === c.id} aria-label={`Paint ${c.name}`} style={{ background: c.colour }} onClick={() => setPaint(c.id)} />
              <input className="input sm" aria-label="Condition name" value={c.name} onChange={(e) => set({ conditions: m.conditions.map((x) => (x.id === c.id ? { ...x, name: e.target.value } : x)) })} />
              <button
                type="button"
                className="btn sm"
                aria-label={`Change colour of ${c.name}`}
                title="Next colour"
                onClick={() => {
                  const next = SWATCHES[(SWATCHES.indexOf(c.colour) + 1) % SWATCHES.length]
                  set({ conditions: m.conditions.map((x) => (x.id === c.id ? { ...x, colour: next } : x)) })
                }}
              >
                Colour
              </button>
              <span className="num muted nowrap">{counts[c.id] ?? 0}</span>
              <button type="button" className="iconbtn" aria-label={`Remove ${c.name}`} onClick={() => removeCondition(c.id)}>
                ×
              </button>
            </div>
          ))}
          <div className={`cond${paint === null ? ' on' : ''}`}>
            <button type="button" className="cond-pick empty" aria-pressed={paint === null} aria-label="Eraser" onClick={() => setPaint(null)} />
            <span className="grow">Eraser (clear wells)</span>
          </div>
          <div className="actions tight">
            <button type="button" className="btn sm" onClick={addCondition}>
              Add condition
            </button>
            <button type="button" className="btn sm" onClick={() => set({ wells: {} })} disabled={!Object.keys(m.wells).length}>
              Clear plate
            </button>
          </div>
          <p className="hint">
            {PLATE_SHAPE[m.format].rows} × {PLATE_SHAPE[m.format].cols} · {Object.keys(m.wells).length} of {m.format} wells used
          </p>
        </div>
      </div>
    </div>
  )
}

/**
 * One text field per item. Enter adds an item below, Backspace in an empty
 * item removes it, and each item can be long text.
 */
function ChecklistItems({ items, onChange }: { items: string[]; onChange: (items: string[]) => void }) {
  const refs = useRef<(HTMLTextAreaElement | null)[]>([])
  const focusAt = useRef<number | null>(null)
  useEffect(() => {
    if (focusAt.current !== null) {
      refs.current[focusAt.current]?.focus()
      focusAt.current = null
    }
  })
  const list = items.length ? items : ['']
  const setAt = (i: number, v: string) => onChange(list.map((x, j) => (j === i ? v : x)))
  const insert = (i: number) => {
    focusAt.current = i
    onChange([...list.slice(0, i), '', ...list.slice(i)])
  }
  const removeAt = (i: number) => {
    focusAt.current = Math.max(0, i - 1)
    onChange(list.length > 1 ? list.filter((_, j) => j !== i) : [''])
  }
  return (
    <div className="field">
      <label>Items · Enter adds the next one</label>
      <ol className="items-edit">
        {list.map((it, i) => (
          <li key={i}>
            <span className="box" aria-hidden="true" />
            <textarea
              ref={(el) => {
                refs.current[i] = el
              }}
              className="input sm"
              rows={1}
              aria-label={`Item ${i + 1}`}
              value={it}
              placeholder="Describe this item"
              onChange={(e) => setAt(i, e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey) {
                  e.preventDefault()
                  insert(i + 1)
                } else if (e.key === 'Backspace' && it === '' && list.length > 1) {
                  e.preventDefault()
                  removeAt(i)
                }
              }}
            />
            <button type="button" className="iconbtn" aria-label={`Remove item ${i + 1}`} onClick={() => removeAt(i)}>
              ×
            </button>
          </li>
        ))}
      </ol>
      <div>
        <button type="button" className="btn sm" onClick={() => insert(list.length)}>
          Add item
        </button>
      </div>
      <p className="hint">Shift + Enter starts a new line inside an item.</p>
    </div>
  )
}
