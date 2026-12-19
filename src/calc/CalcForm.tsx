import { useEffect, useMemo, useRef, useState } from 'react'
import { num } from './format'
import { usePolymerases } from './polymerases'
import { searchMw, type MwHit } from '../domain/chemicals'
import { useReagents } from '../reagents/useReagents'
import { Suggest } from '../reagents/Suggest'
import { defaults, type CalcDef, type CalcResult, type Field, type ListField, type NumberField, type Values } from './types'

/** Labels are uppercased for the house style, but "µ" uppercases into a capital
 * Mu that reads as an M, so anything carrying a unit keeps its own case. */
export const caseOf = (text: string) => (/[µ×]/.test(text) ? 'keepcase' : undefined)

/** The inputs and the result of one calculator. Everything recomputes as you type. */
export function CalcForm({ def, initial, onResult, children, locked }: { def: CalcDef; initial?: Values; onResult?: (r: CalcResult, v: Values) => void; children?: (r: CalcResult, v: Values) => React.ReactNode; locked?: Record<string, string> }) {
  const [values, setValues] = useState<Values>(() => ({ ...defaults(def), ...(initial ?? {}) }))
  // Some calculators read editable settings (the polymerase list), so a change
  // there has to recompute the result as well as redraw the fields.
  const settings = usePolymerases()
  const result = useMemo(() => def.compute(values), [def, values, settings])
  const set = (key: string, value: string) => setValues((v) => ({ ...v, [key]: value }))
  const shown = def.fields.filter((f) => !f.showIf || f.showIf(values))
  const needed = useMemo(() => requiredFields(def, values), [def, values])
  void onResult

  // On the phone the result is below the inputs; a bar along the bottom
  // carries the answer until the result itself scrolls into view.
  const out = useRef<HTMLDivElement>(null)
  const [outSeen, setOutSeen] = useState(true)
  useEffect(() => {
    const el = out.current
    if (!el || typeof IntersectionObserver === 'undefined') return
    const io = new IntersectionObserver(([e]) => setOutSeen(e.isIntersecting), { threshold: 0.05 })
    io.observe(el)
    return () => io.disconnect()
  }, [])

  return (
    <div className="calc">
      <section className="calc-form" aria-label="Your inputs">
        <div className="calc-zone in" aria-hidden="true">
          <span className="calc-zone-mark">✎</span> Your inputs
        </div>
        {shown.map((f) => (
          <FieldInput key={f.key} f={f} values={values} set={set} needed={needed.has(f.key)} lockedBy={locked?.[f.key]} setList={(rows) => setValues((v) => ({ ...v, [f.key]: rows }))} />
        ))}
        {needed.size > 0 && (
          <p className="hint calc-needed">
            <span className="need-dot" aria-hidden="true" /> must be filled in
          </p>
        )}
      </section>
      <section className="calc-out" aria-label="Result" ref={out}>
        <div className="calc-zone out" aria-hidden="true">
          <span className="calc-zone-mark">=</span> Result · worked out for you
        </div>
        {/* The headline numbers stay in view beside the inputs while you
            scroll; the tables and notes follow under them. */}
        <div className="calc-sum">
          <SummaryView result={result} />
          {children?.(result, values)}
        </div>
        <ResultView def={def} result={result} details />
      </section>
      {!outSeen && (
        <button type="button" className="calc-peek" onClick={() => out.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })}>
          <span className="calc-zone-mark">=</span>
          <span className="calc-peek-text">{result.error ?? result.summary}</span>
          <span aria-hidden="true">↓</span>
        </button>
      )}
    </div>
  )
}

/**
 * The fields that have to be filled in for this calculator to give an answer,
 * found by asking the calculator itself: with every other field filled, does
 * leaving this one empty stop it? So the dots never drift from the maths.
 */
export function requiredFields(def: CalcDef, values: Values): Set<string> {
  const plain = def.fields.filter((f): f is NumberField | Extract<Field, { kind: 'text' }> => (f.kind === 'number' || f.kind === 'text') && (!f.showIf || f.showIf(values)))
  const filled: Values = { ...values }
  for (const f of plain) if (String(filled[f.key] ?? '').trim() === '') filled[f.key] = f.kind === 'number' ? '1' : 'x'
  const out = new Set<string>()
  let base: CalcResult
  try {
    base = def.compute(filled)
  } catch {
    return out
  }
  if (base.error) return out
  for (const f of plain) {
    try {
      if (def.compute({ ...filled, [f.key]: '' }).error) out.add(f.key)
    } catch {
      out.add(f.key)
    }
  }
  return out
}

/** The answer in one line and its headline numbers. */
function SummaryView({ result }: { result: CalcResult }) {
  if (result.error)
    return (
      <div className="calc-result">
        <p className="notice" role="status">{result.error}</p>
      </div>
    )
  const strong = result.rows.filter((r) => r.strong)
  return (
    <div className="calc-result">
      <p className="calc-summary" role="status">{result.summary}</p>
      {strong.length > 0 && (
        <dl className="kv">
          {strong.map((r) => (
            <div key={r.label} className="kv-row">
              <dt className={caseOf(r.label)}>{r.label}</dt>
              <dd className="num strong big">{r.value}</dd>
            </div>
          ))}
        </dl>
      )}
    </div>
  )
}

export function ResultView({ def, result, details = false }: { def: CalcDef; result: CalcResult; details?: boolean }) {
  if (result.error)
    return details ? (
      result.table ? (
        <div className="calc-detail">
          <ResultTable table={result.table} />
        </div>
      ) : null
    ) : (
      <div className="calc-result">
        <p className="notice" role="status">{result.error}</p>
        {result.table && <ResultTable table={result.table} />}
      </div>
    )
  const rows = details ? result.rows.filter((r) => !r.strong) : result.rows
  return (
    <div className={details ? 'calc-detail' : 'calc-result'}>
      {!details && <p className="calc-summary" role="status">{result.summary}</p>}
      {rows.length > 0 && <dl className="kv">
        {rows.map((r) => (
          <div key={r.label} className="kv-row">
            <dt className={caseOf(r.label)}>{r.label}</dt>
            <dd className={r.strong ? 'num strong big' : ''}>{r.value}</dd>
          </div>
        ))}
      </dl>}
      {[...(result.table ? [result.table] : []), ...(result.tables ?? [])].map((t, i) => (
        <ResultTable table={t} key={t.title ?? i} />
      ))}
      {result.warnings.map((w) => (
        <p className="notice" key={w}>
          {w}
        </p>
      ))}
      {def.notes && (
        <ul className="calc-notes">
          {def.notes.map((n) => (
            <li key={n}>{n}</li>
          ))}
        </ul>
      )}
    </div>
  )
}

/** Whether a cell sits under a cell above it that spans several rows. */
const covered = (t: NonNullable<CalcResult['table']>, row: number, col: number) =>
  !!t.spans?.some((s) => s.col === col && row > s.row && row < s.row + s.rows)

export function ResultTable({ table }: { table: NonNullable<CalcResult['table']> }) {
  return (
    <div className="table-wrap">
      {table.title && <p className="table-title">{table.title}</p>}
      <table className="tbl">
        <thead>
          <tr>
            {table.columns.map((c) => (
              <th key={c}>{c}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {table.rows.map((r, i) => (
            <tr key={i}>
              {r.map((cell, j) => {
                if (covered(table, i, j)) return null
                const span = table.spans?.find((s) => s.row === i && s.col === j)
                return (
                  <td key={j} className={`${j ? 'num' : ''}${span ? ' span' : ''}`} rowSpan={span?.rows}>
                    {cell}
                  </td>
                )
              })}
            </tr>
          ))}
          {table.total && (
            <tr className="total">
              {table.total.map((cell, j) => (
                <td key={j} className={j ? 'num' : ''}>
                  <strong>{cell}</strong>
                </td>
              ))}
            </tr>
          )}
        </tbody>
      </table>
      {table.note && <p className="hint">{table.note}</p>}
    </div>
  )
}

/** A field's name, with the small dot when it has to be filled in. */
function Name({ f, htmlFor, needed }: { f: Field; htmlFor?: string; needed?: boolean }) {
  return (
    <label htmlFor={htmlFor} className={caseOf(f.label)}>
      {f.label}
      {needed && <span className="need-dot" title="Must be filled in" aria-label="(must be filled in)" />}
    </label>
  )
}

function FieldInput({ f, values, set, setList, needed, lockedBy }: { f: Field; values: Values; set: (k: string, v: string) => void; setList: (rows: Record<string, string>[]) => void; needed?: boolean; lockedBy?: string }) {
  const id = `f-${f.key}`
  if (f.kind === 'select')
    return (
      <div className="field">
        <label htmlFor={id} className={caseOf(f.label)}>{f.label}</label>
        <select id={id} className="input" value={String(values[f.key] ?? f.default)} onChange={(e) => set(f.key, e.target.value)}>
          {f.options.map((o) => (
            <option key={o.id} value={o.id}>
              {o.label}
            </option>
          ))}
        </select>
        {f.hint && <p className="hint">{f.hint}</p>}
      </div>
    )
  if (f.kind === 'text' && f.lookup === 'mw') return <MwLookup f={f} values={values} set={set} needed={needed} />
  if (f.kind === 'text')
    return (
      <div className="field">
        <Name f={f} htmlFor={id} needed={needed} />
        <input id={id} className="input" value={String(values[f.key] ?? '')} onChange={(e) => set(f.key, e.target.value)} />
      </div>
    )
  if (f.kind === 'list') return <ListInput f={f} rows={Array.isArray(values[f.key]) ? (values[f.key] as Record<string, string>[]) : []} setRows={setList} />
  return <NumberInput f={f} values={values} set={set} needed={needed} lockedBy={lockedBy} />
}

/** A compound name that finds its molar mass: your reagents first, then the built-in library. */
function MwLookup({ f, values, set, needed }: { f: Extract<Field, { kind: 'text' }>; values: Values; set: (k: string, v: string) => void; needed?: boolean }) {
  const id = `f-${f.key}`
  const { reagents } = useReagents()
  const text = String(values[f.key] ?? '')
  const hits = searchMw(text, reagents)
  const fmt = (h: MwHit) => `${h.approx ? '≈ ' : ''}${h.mw >= 1000 ? Math.round(h.mw).toLocaleString('en-GB') : h.mw.toFixed(2)}`
  return (
    <div className="field">
      <Name f={f} htmlFor={id} needed={needed} />
      <Suggest<MwHit>
        id={id}
        value={text}
        onText={(t) => set(f.key, t)}
        options={hits}
        keyOf={(h) => `${h.source.kind}:${h.source.kind === 'shelf' ? h.source.reagentId : h.name}`}
        render={(h) => ({
          title: h.name,
          detail: [h.formula, h.source.kind === 'shelf' ? `Your reagent${h.detail && h.detail !== 'on your shelf' ? ` · ${h.detail}` : ''}` : h.detail].filter(Boolean).join(' · '),
          end: <span className="num nowrap keepcase">{fmt(h)} g/mol</span>,
        })}
        onPick={(h) => {
          set(f.key, h.name)
          if (f.fills) set(f.fills, String(h.mw))
        }}
        placeholder={f.placeholder}
      />
      {f.hint && <p className="hint">{f.hint}</p>}
    </div>
  )
}

function NumberInput({ f, values, set, needed, lockedBy }: { f: NumberField; values: Values; set: (k: string, v: string) => void; needed?: boolean; lockedBy?: string }) {
  const id = `f-${f.key}`
  const raw = String(values[f.key] ?? '')
  const bad = raw.trim() !== '' && Number.isNaN(num(raw))
  return (
    <div className="field">
      <Name f={f} htmlFor={id} needed={needed} />
      <div className="with-unit">
        <input
          id={id}
          className={`input num${bad ? ' bad' : ''}`}
          inputMode="decimal"
          autoComplete="off"
          placeholder={f.placeholder}
          value={raw}
          aria-invalid={bad}
          readOnly={!!lockedBy}
          onChange={(e) => set(f.key, e.target.value)}
        />
        {f.units ? (
          <select className="input unit" aria-label={`${f.label} unit`} value={String(values[`${f.key}__unit`] ?? f.defaultUnit ?? f.units[0].id)} onChange={(e) => set(`${f.key}__unit`, e.target.value)}>
            {f.units.map((u) => (
              <option key={u.id} value={u.id}>
                {u.label}
              </option>
            ))}
          </select>
        ) : (
          f.unit && <span className="unit-label">{f.unit}</span>
        )}
      </div>
      {lockedBy && <p className="hint locked-by">{lockedBy}. Change it there, or unlink it in the protocol.</p>}
      {f.hint && <p className="hint">{f.hint}</p>}
      {bad && <p className="hint error">Numbers only.</p>}
    </div>
  )
}

function ListInput({ f, rows, setRows }: { f: ListField; rows: Record<string, string>[]; setRows: (r: Record<string, string>[]) => void }) {
  const max = f.max ?? 20
  const blank = () => Object.fromEntries(f.item.map((i) => [i.key, i.default]))
  return (
    <div className="field list-field">
      <label className={caseOf(f.label)}>{f.label}</label>
      {rows.map((row, i) => (
        <div className="list-row" key={i}>
          <span className="num list-no">{i + 1}</span>
          {f.item.map((item) => (
            <label key={item.key} className="list-cell">
              <span>{item.label}</span>
              <input
                className={`input sm${item.kind === 'number' ? ' num' : ''}`}
                inputMode={item.kind === 'number' ? 'decimal' : undefined}
                aria-label={`${item.label} of ${f.label.replace(/s$/, '')} ${i + 1}`}
                value={row[item.key] ?? ''}
                placeholder={item.kind === 'text' ? `Item ${i + 1}` : undefined}
                onChange={(e) => setRows(rows.map((r, j) => (j === i ? { ...r, [item.key]: e.target.value } : r)))}
              />
            </label>
          ))}
          <button type="button" className="iconbtn" aria-label={`Remove ${f.label.replace(/s$/, '')} ${i + 1}`} disabled={rows.length <= 1} onClick={() => setRows(rows.filter((_, j) => j !== i))}>
            ×
          </button>
        </div>
      ))}
      <div>
        <button type="button" className="btn sm" disabled={rows.length >= max} onClick={() => setRows([...rows, blank()])}>
          {f.addLabel}
        </button>
      </div>
      {f.hint && <p className="hint">{f.hint}</p>}
    </div>
  )
}
