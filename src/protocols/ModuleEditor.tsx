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
import { ReagentEditor } from '../reagents/ReagentStep'
import { CalcResultView, OpenCalculator } from '../calc/CalcModule'
import { CalcChain, lockedFields } from './CalcChain'
import { ConditionsEditor, PerConditionView } from './Conditions'
import { conditionsFor } from '../domain/conditions'
import { HashInput } from './HashInput'
import { GelEditor } from '../gels/GelEditor'
import { instruments, rememberInstrument, type InstrumentKind } from '../domain/instruments'
import { SequenceEditor } from '../dna/SequenceStep'
import { DigestEditor, GibsonEditor, PcrEditor } from '../dna/DnaSteps'
import { InstrumentEditor } from '../instruments/InstrumentStep'
import { MiceEditor } from '../mice/MiceStep'
import { useInstruments } from '../instruments/InstrumentsPage'
import { TYPES_FOR_STEP, instrumentDetail, instrumentsOfType } from '../domain/instrumentRecords'

type Change = (m: Module) => void

/** The form for one module in the builder. Every edit calls onChange with the whole new module. */
export function ModuleEditor({ m, onChange, modules, onChangeOther, onAddModule }: { m: Module; onChange: Change; modules?: Module[]; onChangeOther?: Change; onAddModule?: (m: Module) => void }) {
  const body = <ModuleFields m={m} onChange={onChange} modules={modules} onChangeOther={onChangeOther} onAddModule={onAddModule} />
  const conds = modules ? conditionsFor(modules, m.id) : null
  const canSplit = !!conds && (m.type === 'text' || m.type === 'callout' || m.type === 'checklist' || m.type === 'calculator')
  if (!canSplit) return body
  return (
    <div className="stack-s">
      {body}
      <label className="check per-cond-toggle">
        <input type="checkbox" checked={!!m.perCondition} onChange={(e) => onChange({ ...m, perCondition: e.target.checked || undefined } as Module)} />
        Per condition: one column for each of the {conds.arms.length} conditions above
      </label>
    </div>
  )
}

function ModuleFields({ m, onChange, modules, onChangeOther, onAddModule }: { m: Module; onChange: Change; modules?: Module[]; onChangeOther?: Change; onAddModule?: (m: Module) => void }) {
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
            <HashInput id={fid('body')} rows={4} value={m.body} onChange={(body) => set({ body })} placeholder={'Spin 5 min at #Speed 500.\n- **bold** with two stars\n- # opens the command menu'} />
            <p className="hint">Type # for numbered tubes and fragments, times, temperatures and more.</p>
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
      return <ReagentEditor m={m} onChange={onChange} />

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
          <CalcChain m={m} modules={modules ?? []} onChange={onChange} onChangeOther={onChangeOther} fid={fid} />
          {(() => {
            const conds = m.perCondition && m.armResults && modules ? conditionsFor(modules, m.id) : null
            return conds ? <PerConditionView m={m} set={conds} /> : <CalcResultView result={m.result} calc={m.calc} />
          })()}
          <div className="actions tight">
            <OpenCalculator m={m} listen={false} locked={lockedFields(m, modules ?? [])} label={m.result ? 'Open calculator again' : 'Open calculator'} onResult={(result) => set({ result, inputs: result.inputs, calc: result.calc })} />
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
            <HashInput id={fid('body')} rows={3} value={m.body} onChange={(body) => set({ body })} />
          </div>
        </div>
      )

    case 'incubation':
      return (
        <div className="stack-s">
          {title}
          <div className="grid-reagent">
            <InstrumentField kind="incubator" id={fid('inc')} label="Incubator" value={m.incubator} onChange={(incubator) => set({ incubator })} />
            <div className="field">
              <label htmlFor={fid('temp')}>Temperature</label>
              <input id={fid('temp')} className="input sm" list="temps" value={m.temperature} onChange={(e) => set({ temperature: e.target.value })} placeholder="37 °C" />
              <datalist id="temps">
                {['4 °C', 'RT', '16 °C', '25 °C', '30 °C', '37 °C', '42 °C', '50 °C', '65 °C', '95 °C'].map((t) => (
                  <option key={t} value={t} />
                ))}
              </datalist>
            </div>
          </div>
          <DurationFields seconds={m.seconds} onChange={(seconds) => set({ seconds })} fid={fid} days />
          <label className="check">
            <input type="checkbox" checked={m.timer} onChange={(e) => set({ timer: e.target.checked })} />
            Start a timer for this at the bench
          </label>
          <div className="field">
            <label htmlFor={fid('note')}>Note (optional)</label>
            <input id={fid('note')} className="input sm" value={m.note ?? ''} onChange={(e) => set({ note: e.target.value || undefined })} placeholder="e.g. shaking 200 rpm, 5 % CO₂" />
          </div>
          <p className="hint">The schedule counts this time: an overnight incubation moves the next day’s start.</p>
        </div>
      )

    case 'imaging':
      return (
        <div className="stack-s">
          {title}
          <InstrumentField kind="microscope" id={fid('scope')} label="Microscope" value={m.microscope} onChange={(microscope) => set({ microscope })} />
          <div className="field">
            <label htmlFor={fid('settings')}>Settings (optional)</label>
            <input id={fid('settings')} className="input sm" value={m.settings ?? ''} onChange={(e) => set({ settings: e.target.value || undefined })} placeholder="e.g. 63× oil, DAPI + GFP, 200 ms" />
          </div>
          <div className="field">
            <label htmlFor={fid('note')}>Note (optional)</label>
            <input id={fid('note')} className="input sm" value={m.note ?? ''} onChange={(e) => set({ note: e.target.value || undefined })} />
          </div>
        </div>
      )

    case 'conditions':
      return (
        <div className="stack-s">
          {title}
          <ConditionsEditor set={m.set} fid={fid} onChange={(next) => set({ set: next })} />
        </div>
      )

    case 'gel':
      return (
        <div className="stack-s">
          {title}
          <GelEditor gel={m.gel} onChange={(gel) => set({ gel })} idPrefix={m.id} module={m} modules={modules} onChangeModule={onChange} />
        </div>
      )

    case 'sequence':
      return (
        <div className="stack-s">
          {title}
          <SequenceEditor m={m} onChange={onChange} />
        </div>
      )

    // The section holds no fields of its own: its entries are edited in it,
    // at the top of the protocol (V2.25.0).
    case 'dna_used':
      return (
        <div className="stack-s">
          {title}
          <p className="hint">Everything this protocol works on is listed in the Plasmids/DNA used section at the top of the protocol.</p>
        </div>
      )

    case 'pcr':
      return (
        <div className="stack-s">
          {title}
          <PcrEditor m={m} onChange={onChange} modules={modules} onAddModule={onAddModule} />
        </div>
      )

    case 'digest':
      return (
        <div className="stack-s">
          {title}
          <DigestEditor m={m} onChange={onChange} modules={modules} onAddModule={onAddModule} />
        </div>
      )

    case 'gibson':
      return (
        <div className="stack-s">
          {title}
          <GibsonEditor m={m} onChange={onChange} modules={modules} />
        </div>
      )

    case 'instrument':
      return (
        <div className="stack-s">
          {title}
          <InstrumentEditor m={m} onChange={onChange} />
        </div>
      )
    case 'mice':
      return (
        <div className="stack-s">
          {title}
          <MiceEditor m={m} onChange={onChange} />
        </div>
      )
  }
}

/** Days / hours / minutes / seconds for a length of time, kept as seconds. */
export function DurationFields({ seconds, onChange, fid, days = false }: { seconds: number; onChange: (s: number) => void; fid: (k: string) => string; days?: boolean }) {
  const d = days ? Math.floor(seconds / 86400) : 0
  const rest = seconds - d * 86400
  const h = Math.floor(rest / 3600)
  const min = Math.floor((rest % 3600) / 60)
  const s = rest % 60
  const n = (v: string) => Math.max(0, Math.floor(Number(v) || 0))
  const put = (dd: number, hh: number, mm: number, ss: number) => onChange(Math.max(0, dd * 86400 + hh * 3600 + mm * 60 + ss))
  const parts: [string, string, number, (v: number) => void][] = [
    ...(days ? [['d', 'Days', d, (v: number) => put(v, h, min, s)] as [string, string, number, (v: number) => void]] : []),
    ['h', 'Hours', h, (v) => put(d, v, min, s)],
    ['m', 'Minutes', min, (v) => put(d, h, v, s)],
    ['s', 'Seconds', s, (v) => put(d, h, min, v)],
  ]
  return (
    <div className={`grid-dur${days ? ' with-days' : ''}`}>
      {parts.map(([k, label, v, fn]) => (
        <div className="field" key={k}>
          <label htmlFor={fid(`dur-${k}`)}>{label}</label>
          <input id={fid(`dur-${k}`)} className="input sm num" type="number" min={0} value={v} onChange={(e) => fn(n(e.target.value))} />
        </div>
      ))}
    </div>
  )
}

/** A name field that offers the lab's incubators or microscopes, and remembers new ones. */
/**
 * Which incubator or microscope. The machines in the instrument list come
 * first (V2.20.0), with the names typed on this device under them, so an
 * older protocol that only ever had a name keeps working.
 */
function InstrumentField({ kind, id, label, value, onChange }: { kind: InstrumentKind; id: string; label: string; value: string; onChange: (v: string) => void }) {
  const list = `${id}-list`
  const records = instrumentsOfType(useInstruments(), TYPES_FOR_STEP[kind])
  const names = instruments(kind).filter((n) => !records.some((r) => r.name === n))
  const chosen = records.find((r) => r.name === value)
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      <input id={id} className="input sm" list={list} value={value} onChange={(e) => onChange(e.target.value)} onBlur={() => rememberInstrument(kind, value)} placeholder={kind === 'microscope' ? 'Which microscope?' : 'Which incubator?'} />
      <datalist id={list}>
        {records.map((r) => (
          <option key={r.id} value={r.name}>
            {instrumentDetail(r) || 'From your instruments'}
          </option>
        ))}
        {names.map((x) => (
          <option key={x} value={x} />
        ))}
      </datalist>
      {chosen && <p className="hint">{[instrumentDetail(chosen), chosen.location, chosen.out_of_action ? 'Out of action' : ''].filter(Boolean).join(' · ')}</p>}
    </div>
  )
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
            <HashInput
              inputRef={(el) => {
                refs.current[i] = el as HTMLTextAreaElement | null
              }}
              className="input sm"
              rows={1}
              aria-label={`Item ${i + 1}`}
              value={it}
              placeholder="Describe this item · # for tubes, times…"
              onChange={(v) => setAt(i, v)}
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
