import { useEffect } from 'react'
import { useNavigate } from 'react-router-dom'
import { CALC_KINDS, type CalcSaved, type CalculatorModule } from '../domain/modules'
import { calcTarget, calcUrl, onCalcAnswer, openCalculator } from './link'
import type { Values } from './types'

const labelOf = (m: CalculatorModule) => CALC_KINDS.find((c) => c.id === m.calc)?.label ?? 'Calculator'

/**
 * The button that opens the calculator (its own tab on the Mac, this window
 * on the phone) and takes the answer back when you press "Use these numbers".
 */
export function OpenCalculator({ m, runId, onResult, label = 'Open calculator' }: { m: CalculatorModule; runId?: string; onResult: (r: CalcSaved) => void; label?: string }) {
  const navigate = useNavigate()
  const target = calcTarget(m.id, runId)

  useEffect(() => onCalcAnswer(target, (a) => onResult(a as CalcSaved)), [target, onResult])

  return (
    <button
      type="button"
      className="btn"
      onClick={() => openCalculator(calcUrl(m.calc, target, m.title?.trim() || labelOf(m), (m.result?.inputs ?? m.inputs) as Values), navigate)}
    >
      {label}
    </button>
  )
}

/** The result as a step shows it: the headline numbers, nothing else. */
export function CalcResultView({ result, calc }: { result: CalcSaved | undefined; calc: string }) {
  const name = CALC_KINDS.find((c) => c.id === calc)?.label ?? 'Calculator'
  if (!result) return <p className="muted">{name} · no numbers worked out yet.</p>
  return (
    <div className="calc-saved">
      <p className="calc-summary">{result.summary}</p>
      {result.rows.length > 0 && (
        <dl className="kv">
          {result.rows.map((r) => (
            <div key={r.label} className="kv-row">
              <dt>{r.label}</dt>
              <dd className="num strong big">{r.value}</dd>
            </div>
          ))}
        </dl>
      )}
      {result.table && (
        <div className="table-wrap">
          <table className="tbl">
            <thead>
              <tr>
                {result.table.columns.map((c) => (
                  <th key={c}>{c}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {result.table.rows.map((r, i) => (
                <tr key={i}>
                  {r.map((cell, j) => (
                    <td key={j} className={j ? 'num' : ''}>
                      {cell}
                    </td>
                  ))}
                </tr>
              ))}
              {result.table.total && (
                <tr className="total">
                  {result.table.total.map((cell, j) => (
                    <td key={j} className={j ? 'num' : ''}>
                      <strong>{cell}</strong>
                    </td>
                  ))}
                </tr>
              )}
            </tbody>
          </table>
        </div>
      )}
      <p className="hint">{name}</p>
    </div>
  )
}
