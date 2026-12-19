import { useEffect } from 'react'
import { CALC_KINDS, type CalcSaved, type CalculatorModule } from '../domain/modules'
import { useOpenTab } from '../shell/tabs'
import { caseOf, ResultTable } from './CalcForm'
import { calcTarget, calcUrl, onCalcAnswer } from './link'
import type { Values } from './types'

const labelOf = (m: CalculatorModule) => CALC_KINDS.find((c) => c.id === m.calc)?.label ?? 'Calculator'

/**
 * The button that opens the calculator in a tab of its own, and takes the
 * answer back when you press "Use these numbers".
 */
export function OpenCalculator({
  m,
  runId,
  target: given,
  onResult,
  label = 'Open calculator',
  className = 'btn',
  listen = true,
  locked,
}: {
  m: CalculatorModule
  runId?: string
  /** Who the answer goes to, when it is neither the module itself nor a run. */
  target?: string
  onResult: (r: CalcSaved) => void
  label?: string
  className?: string
  /** False when a parent collects the answer itself (the protocol builder does). */
  listen?: boolean
  /** Fields taken from elsewhere (a chained result, the conditions), shown but not typed into. */
  locked?: Record<string, string>
}) {
  const openTab = useOpenTab()
  const target = given ?? calcTarget(m.id, runId)

  useEffect(() => (listen ? onCalcAnswer(target, (a) => onResult(a as CalcSaved)) : undefined), [listen, target, onResult])

  return (
    <button
      type="button"
      className={className}
      onClick={() => openTab(calcUrl(m.calc, target, m.title?.trim() || labelOf(m), (m.result?.inputs ?? m.inputs) as Values, locked), labelOf(m))}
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
              <dt className={caseOf(r.label)}>{r.label}</dt>
              <dd className="num strong big">{r.value}</dd>
            </div>
          ))}
        </dl>
      )}
      {[...(result.table ? [result.table] : []), ...(result.tables ?? [])].map((t, i) => (
        <ResultTable table={t} key={t.title ?? i} />
      ))}
      <p className="hint">{name}</p>
    </div>
  )
}
