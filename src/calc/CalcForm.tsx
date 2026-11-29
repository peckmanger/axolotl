import { useMemo, useState } from 'react'
import { num } from './format'
import { defaults, type CalcDef, type CalcResult, type Field, type ListField, type NumberField, type Values } from './types'

/** The inputs and the result of one calculator. Everything recomputes as you type. */
export function CalcForm({ def, initial, onResult, children }: { def: CalcDef; initial?: Values; onResult?: (r: CalcResult, v: Values) => void; children?: (r: CalcResult, v: Values) => React.ReactNode }) {
  const [values, setValues] = useState<Values>(() => ({ ...defaults(def), ...(initial ?? {}) }))
  const result = useMemo(() => def.compute(values), [def, values])
  const set = (key: string, value: string) => setValues((v) => ({ ...v, [key]: value }))
  const shown = def.fields.filter((f) => !f.showIf || f.showIf(values))
  void onResult

  return (
    <div className="calc">
      <div className="calc-form">
        {shown.map((f) => (
          <FieldInput key={f.key} f={f} values={values} set={set} setList={(rows) => setValues((v) => ({ ...v, [f.key]: rows }))} />
        ))}
      </div>
      <div className="calc-out">
        <ResultView def={def} result={result} />
        {children?.(result, values)}
      </div>
    </div>
  )
}

export function ResultView({ def, result }: { def: CalcDef; result: CalcResult }) {
  if (result.error)
    return (
      <div className="calc-result">
        <p className="notice" role="status">{result.error}</p>
        {result.table && <ResultTable table={result.table} />}
      </div>
    )
  return (
    <div className="calc-result">
      <p className="calc-summary" role="status">{result.summary}</p>
      <dl className="kv">
        {result.rows.map((r) => (
          <div key={r.label} className="kv-row">
            <dt>{r.label}</dt>
            <dd className={r.strong ? 'num strong big' : ''}>{r.value}</dd>
          </div>
        ))}
      </dl>
      {result.table && <ResultTable table={result.table} />}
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

function ResultTable({ table }: { table: NonNullable<CalcResult['table']> }) {
  return (
    <div className="table-wrap">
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
              {r.map((cell, j) => (
                <td key={j} className={j ? 'num' : ''}>
                  {cell}
                </td>
              ))}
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
    </div>
  )
}

function FieldInput({ f, values, set, setList }: { f: Field; values: Values; set: (k: string, v: string) => void; setList: (rows: Record<string, string>[]) => void }) {
  const id = `f-${f.key}`
  if (f.kind === 'select')
    return (
      <div className="field">
        <label htmlFor={id}>{f.label}</label>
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
  if (f.kind === 'text')
    return (
      <div className="field">
        <label htmlFor={id}>{f.label}</label>
        <input id={id} className="input" value={String(values[f.key] ?? '')} onChange={(e) => set(f.key, e.target.value)} />
      </div>
    )
  if (f.kind === 'list') return <ListInput f={f} rows={Array.isArray(values[f.key]) ? (values[f.key] as Record<string, string>[]) : []} setRows={setList} />
  return <NumberInput f={f} values={values} set={set} />
}

function NumberInput({ f, values, set }: { f: NumberField; values: Values; set: (k: string, v: string) => void }) {
  const id = `f-${f.key}`
  const raw = String(values[f.key] ?? '')
  const bad = raw.trim() !== '' && Number.isNaN(num(raw))
  return (
    <div className="field">
      <label htmlFor={id}>{f.label}</label>
      <div className="with-unit">
        <input
          id={id}
          className={`input num${bad ? ' bad' : ''}`}
          inputMode="decimal"
          autoComplete="off"
          placeholder={f.placeholder}
          value={raw}
          aria-invalid={bad}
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
      <label>{f.label}</label>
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
